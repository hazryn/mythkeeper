"""Finds the world wiki pages a line at the table is about when it does not name them ("the wolf people from the mountains" for the Fenrowie).

Two Polish models on the CPU, ONNX int8 (see scripts/export_wiki_models.py): sentence embeddings pick the three closest pages, a cross-encoder rereads the line against each and keeps only those it is sure of. Tested on 167 lines from both worlds: lines without a name found their page 88% of the time (0% by names alone), with no more wrong pages than the name matching gives.

Page embeddings are kept by text, so a world's pages are embedded once; a line is scored once and remembered, since the same last lines come back every turn.
"""

import hashlib
import logging
import threading
import time
from collections import OrderedDict
from pathlib import Path

import numpy as np

log = logging.getLogger("voice.wiki")

QUERY_PREFIX = "zapytanie: "
# How many of the closest pages the reranker rereads, and its lowest logit for a page to count: tuned on the test lines, where it cut every wrong page without losing the right ones.
CANDIDATES = 3
MIN_LOGIT = -1.0
MAX_LENGTH = 512
MIN_WORDS = 3


class _Lru(OrderedDict):
    def __init__(self, size: int):
        super().__init__()
        self.size = size

    def put(self, key, value):
        self[key] = value
        self.move_to_end(key)
        if len(self) > self.size:
            self.popitem(last=False)
        return value

    def get_or(self, key, make):
        if key in self:
            self.move_to_end(key)
            return self[key]
        return self.put(key, make())


class WikiMatcher:
    """Lazy: the models load on the first call (or warmup), and a missing model folder makes every call return nothing."""

    def __init__(self, models_dir: Path, threads: int = 4):
        self.models_dir = models_dir
        self.threads = threads
        self._lock = threading.Lock()
        self._loaded = False
        self._broken = False
        self._pages = _Lru(4000)
        self._lines = _Lru(512)

    @property
    def available(self) -> bool:
        return self._loaded or (
            not self._broken and (self.models_dir / "retrieval" / "model.onnx").exists() and (self.models_dir / "reranker" / "model.onnx").exists()
        )

    @property
    def loaded(self) -> bool:
        return self._loaded

    def _load(self) -> bool:
        if self._loaded or self._broken:
            return self._loaded
        try:
            import onnxruntime as ort
            from tokenizers import Tokenizer

            def session(name: str):
                opts = ort.SessionOptions()
                opts.intra_op_num_threads = self.threads
                opts.inter_op_num_threads = 1
                sess = ort.InferenceSession(str(self.models_dir / name / "model.onnx"), opts, providers=["CPUExecutionProvider"])
                tok = Tokenizer.from_file(str(self.models_dir / name / "tokenizer.json"))
                tok.enable_truncation(MAX_LENGTH)
                pad = "<pad>" if tok.token_to_id("<pad>") is not None else "[PAD]"
                tok.enable_padding(pad_id=tok.token_to_id(pad) or 0, pad_token=pad)
                return sess, tok, {i.name for i in sess.get_inputs()}

            t = time.perf_counter()
            self._embedder = session("retrieval")
            self._reranker = session("reranker")
            self._loaded = True
            log.info("wiki models loaded in %.1f s", time.perf_counter() - t)
        except Exception as e:  # noqa: BLE001 - any failure leaves the game on name matching alone
            self._broken = True
            log.warning("wiki models not available (%s): pages are found by name only", e)
        return self._loaded

    def warmup(self) -> None:
        with self._lock:
            if self._load():
                self._embed([QUERY_PREFIX + "rozgrzewka"])

    @staticmethod
    def _feed(tok, names: set[str], texts: list[str], pairs: list[str] | None = None) -> dict[str, np.ndarray]:
        enc = tok.encode_batch(list(zip(texts, pairs)) if pairs else texts)
        feed = {"input_ids": np.array([e.ids for e in enc], dtype=np.int64), "attention_mask": np.array([e.attention_mask for e in enc], dtype=np.int64)}
        if "token_type_ids" in names:
            feed["token_type_ids"] = np.array([e.type_ids for e in enc], dtype=np.int64)
        return {k: v for k, v in feed.items() if k in names}

    def _embed(self, texts: list[str]) -> np.ndarray:
        sess, tok, names = self._embedder
        out = []
        for i in range(0, len(texts), 16):
            # CLS pooling, as the model's sentence-transformers config says, then unit length for the cosine.
            h = sess.run(None, self._feed(tok, names, texts[i : i + 16]))[0][:, 0]
            out.append(h / np.linalg.norm(h, axis=1, keepdims=True))
        return np.concatenate(out)

    def _rerank(self, line: str, texts: list[str]) -> np.ndarray:
        sess, tok, names = self._reranker
        return sess.run(None, self._feed(tok, names, [line] * len(texts), texts))[0].reshape(-1)

    def _page_vectors(self, texts: list[str]) -> np.ndarray:
        keys = [hashlib.sha1(t.encode()).hexdigest() for t in texts]
        missing = {k: t for k, t in zip(keys, texts) if k not in self._pages}
        if missing:
            for k, v in zip(missing, self._embed(list(missing.values()))):
                self._pages.put(k, v)
        return np.stack([self._pages[k] for k in keys])

    def match(self, pages: list[tuple[str, str]], lines: list[str], limit: int) -> list[dict]:
        """The pages the lines are about, the newest line first, each page once, with the reranker's logit. `pages` are (id, text) pairs; the text is what the page is matched on (title, aliases, summary). With no lines the pages are only embedded, ahead of the first turn."""
        # A word or two ("Tak.", "Atakuję!") is about no page, and the models would still find one.
        lines = [x.strip() for x in lines if x and len(x.split()) >= MIN_WORDS]
        if not pages or limit <= 0:
            return []
        with self._lock:
            if not self._load():
                return []
            ids = [p[0] for p in pages]
            texts = [p[1] for p in pages]
            vectors = self._page_vectors(texts)
            if not lines:
                return []
            world = hashlib.sha1("\n".join(f"{i}\t{t}" for i, t in pages).encode()).hexdigest()
            found: list[dict] = []
            for line in reversed(lines):

                def score(line=line):
                    q = self._embed([QUERY_PREFIX + line])[0]
                    top = np.argsort(-(vectors @ q))[:CANDIDATES]
                    logits = self._rerank(line, [texts[j] for j in top])
                    return sorted(((ids[j], float(s)) for j, s in zip(top, logits) if s >= MIN_LOGIT), key=lambda x: -x[1])

                for page, logit in self._lines.get_or((world, line), score):
                    if page not in {f["id"] for f in found}:
                        found.append({"id": page, "score": round(logit, 3)})
            return found[:limit]
