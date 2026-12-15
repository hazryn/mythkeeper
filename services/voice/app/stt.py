"""Speech to text: NVIDIA Canary 1B v2 (onnx-asr) by default, faster-whisper as the fallback. Models load lazily on first use (or on warmup) and stay in memory.

Measured on this machine's CPU (2026-12-15, docs/12-kandydaci-hugging-face.md): Canary about 0.6 s for a short line and 1.7 s for ten seconds of speech, Whisper about 5 s for either, at similar accuracy in Polish.
"""

import logging
import threading
import time
from typing import Protocol

import numpy as np

log = logging.getLogger("voice.stt")


class Engine(Protocol):
    model_name: str

    @property
    def loaded(self) -> bool: ...

    def warmup(self) -> None: ...

    def transcribe(self, pcm: np.ndarray, hint: str = "") -> dict: ...


def _result(text: str, pcm: np.ndarray, started: float, model: str) -> dict:
    return {"text": text, "audioSeconds": round(len(pcm) / 16000, 2), "ms": int((time.monotonic() - started) * 1000), "model": model}


class WhisperTranscriber:
    def __init__(self, model: str, device: str, compute_type: str, threads: int):
        self.model_name = model
        self.device = device
        self.compute_type = compute_type
        self.threads = threads
        self._model = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def _get(self):
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel

                t = time.monotonic()
                self._model = WhisperModel(self.model_name, device=self.device, compute_type=self.compute_type, cpu_threads=self.threads)
                log.info("whisper %s loaded in %.1fs", self.model_name, time.monotonic() - t)
            return self._model

    def warmup(self) -> None:
        self.transcribe(np.zeros(16000, dtype=np.float32))

    def transcribe(self, pcm: np.ndarray, hint: str = "") -> dict:
        model = self._get()
        t = time.monotonic()
        segments, _info = model.transcribe(
            pcm,
            language="pl",
            beam_size=3,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            initial_prompt=hint or None,
            condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments).strip()
        return _result(text, pcm, t, self.model_name)


class CanaryTranscriber:
    """Canary 1B v2 at full precision (the int8 export returns nothing or loops on Polish). It takes no hint: proper names are put back afterwards (names.py). When the model cannot load, every recording goes to the fallback; when one recording fails, only that one does."""

    def __init__(self, model: str, threads: int, fallback: Engine):
        self.model_name = model
        self.threads = threads
        self.fallback = fallback
        self._model = None
        self._broken = False
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def _get(self):
        with self._lock:
            if self._model is None and not self._broken:
                t = time.monotonic()
                try:
                    import onnx_asr
                    import onnxruntime as ort

                    options = ort.SessionOptions()
                    options.intra_op_num_threads = self.threads
                    self._model = onnx_asr.load_model(self.model_name, sess_options=options)
                    log.info("canary %s loaded in %.1fs", self.model_name, time.monotonic() - t)
                except Exception:
                    self._broken = True
                    log.exception("canary %s did not load, using %s", self.model_name, self.fallback.model_name)
            return self._model

    def warmup(self) -> None:
        self.transcribe(np.zeros(16000, dtype=np.float32))

    def transcribe(self, pcm: np.ndarray, hint: str = "") -> dict:
        model = self._get()
        if model is None:
            return self.fallback.transcribe(pcm, hint)
        t = time.monotonic()
        try:
            text = model.recognize(pcm, sample_rate=16000, language="pl").strip()
        except Exception:
            log.exception("canary failed on %.1fs of audio, using %s", len(pcm) / 16000, self.fallback.model_name)
            return self.fallback.transcribe(pcm, hint)
        return _result(text, pcm, t, self.model_name)


def make_engine(engine: str, canary_model: str, whisper_model: str, whisper_device: str, whisper_compute: str, threads: int) -> Engine:
    whisper = WhisperTranscriber(whisper_model, whisper_device, whisper_compute, threads)
    if engine == "whisper":
        return whisper
    if engine != "canary":
        log.warning("unknown STT_ENGINE %r, using canary", engine)
    return CanaryTranscriber(canary_model, threads, whisper)
