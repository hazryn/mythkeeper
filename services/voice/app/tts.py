"""Text to speech: Piper in process (CPU, fast) and Chatterbox voice clones through a Chatterbox server (GPU), on this machine or on a second one in the home network."""

import hashlib
import io
import logging
import shlex
import subprocess
import threading
import time
import wave
from collections.abc import Callable
from pathlib import Path
from urllib.parse import urlparse

import httpx
from piper_tts import PiperVoice, SynthesisConfig

log = logging.getLogger("voice.tts")


class TtsError(Exception):
    pass


class PiperEngine:
    def __init__(self, voices_dir: Path):
        self.voices_dir = voices_dir
        self._cache: dict[str, PiperVoice] = {}
        self._lock = threading.Lock()

    def _voice(self, model: str) -> PiperVoice:
        with self._lock:
            if model not in self._cache:
                path = self.voices_dir / f"{model}.onnx"
                if not path.exists():
                    raise TtsError(f"unknown Piper voice {model}")
                self._cache[model] = PiperVoice.load(str(path))
            return self._cache[model]

    def synthesize(self, text: str, model: str, speed: float = 1.0) -> bytes:
        voice = self._voice(model)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav:
            voice.synthesize_wav(text, wav, syn_config=SynthesisConfig(length_scale=1.0 / max(0.5, min(speed, 2.0)), sentence_silence=0.15))
        return buf.getvalue()


# How long a remote Chatterbox that did not answer is taken as off before it is asked again.
REMOTE_RETRY_S = 30.0
# A remote server that answered its health check this recently is not asked again before each line: the check costs half a second, and while the server speaks the previous line it waits behind it.
REMOTE_UP_S = 15.0


class FifoLock:
    """A lock taken in the order it was asked for. The Chatterbox server reads one line at a time behind a plain lock, which lets any waiting request in next: with a few lines waiting, the first sentence of an answer could be read last, and the table sat in silence. Lines go to it one by one from here, first come, first read."""

    def __init__(self):
        self._cv = threading.Condition()
        self._next = 0
        self._serving = 0

    def __enter__(self):
        with self._cv:
            ticket = self._next
            self._next += 1
            while self._serving != ticket:
                self._cv.wait()

    def __exit__(self, *exc):
        with self._cv:
            self._serving += 1
            self._cv.notify_all()


class ChatterboxClient:
    """Talks to chatterbox/server.py.

    Local (127.0.0.1): starts the server on demand; the model loads lazily and unloads itself after 5 idle minutes. Remote (a second GPU, e.g. a laptop in the home network): never starts anything here, where the GM model owns the card; a server that is off is a TtsError, and the caller speaks with Piper instead.

    A server that lacks a sample (a library voice, or anything on a remote machine) is sent it on first use. A remote server keeps its copies under names with a content hash, so a voice recorded again under the same name is never played from a stale copy.
    """

    def __init__(
        self, url: str, start_cmd: str, log_file: Path, sample_path: Callable[[str], Path] | None = None, transport: httpx.BaseTransport | None = None
    ):
        self.url = url.rstrip("/")
        self.start_cmd = start_cmd
        self.log_file = log_file
        self.sample_path = sample_path
        self.remote = urlparse(self.url).hostname not in ("127.0.0.1", "localhost", "::1")
        self._http = httpx.Client(transport=transport)
        self._proc: subprocess.Popen | None = None
        self._lock = threading.Lock()
        self._hashes: dict[str, tuple[tuple[int, int], str]] = {}
        self._down_until = 0.0
        self._up_until = 0.0
        self._turn = FifoLock()

    def healthy(self) -> dict | None:
        try:
            r = self._http.get(f"{self.url}/health", timeout=2)
            return r.json() if r.status_code == 200 else None
        except httpx.HTTPError:
            return None

    def ensure_running(self, wait_s: float = 40) -> None:
        if self.remote:
            # A laptop that is off would cost every line the health timeout; once is enough, then the stand-in voice speaks at once for a while.
            if time.monotonic() < self._down_until:
                raise TtsError(f"chatterbox server at {self.url} is not reachable")
            if time.monotonic() < self._up_until:
                return
            if self.healthy():
                self._up_until = time.monotonic() + REMOTE_UP_S
                return
            self._down_until = time.monotonic() + REMOTE_RETRY_S
            raise TtsError(f"chatterbox server at {self.url} is not reachable")
        if self.healthy():
            return
        with self._lock:
            if self.healthy():
                return
            if self._proc is None or self._proc.poll() is not None:
                args = [str(Path(a).expanduser()) if a.startswith("~") else a for a in shlex.split(self.start_cmd)]
                log.info("starting chatterbox server: %s", args)
                self.log_file.parent.mkdir(parents=True, exist_ok=True)
                self._proc = subprocess.Popen(args, stdout=self.log_file.open("ab"), stderr=subprocess.STDOUT, start_new_session=True)
            deadline = time.monotonic() + wait_s
            while time.monotonic() < deadline:
                if self.healthy():
                    return
                if self._proc.poll() is not None:
                    raise TtsError(f"chatterbox server exited with code {self._proc.returncode}, see {self.log_file}")
                time.sleep(0.5)
            raise TtsError("chatterbox server did not start in time")

    def _sample(self, sample: str) -> Path:
        path = self.sample_path(sample) if self.sample_path else None
        if path is None or not path.exists():
            raise TtsError(f"no local sample for voice {sample}")
        return path

    def _remote_name(self, sample: str) -> str:
        path = self._sample(sample)
        st = path.stat()
        key = (st.st_mtime_ns, st.st_size)
        known = self._hashes.get(sample)
        if not known or known[0] != key:
            known = (key, hashlib.sha256(path.read_bytes()).hexdigest()[:10])
            self._hashes[sample] = known
        return f"{sample.lower()}-{known[1]}"

    def _speak(self, text: str, voice: str, exaggeration: float) -> httpx.Response:
        try:
            return self._http.post(f"{self.url}/speak", json={"text": text, "language": "pl", "voice": voice, "exaggeration": exaggeration}, timeout=240)
        except httpx.HTTPError as e:
            # The server went away since its last health check: the next line asks again.
            self._up_until = 0.0
            raise TtsError(f"chatterbox request failed: {e}") from e

    def synthesize(self, text: str, sample: str, exaggeration: float = 0.5) -> bytes:
        with self._turn:
            return self._synthesize(text, sample, exaggeration)

    def _synthesize(self, text: str, sample: str, exaggeration: float) -> bytes:
        self.ensure_running()
        voice = self._remote_name(sample) if self.remote else sample
        r = self._speak(text, voice, exaggeration)
        if r.status_code == 404 and self.sample_path:
            # First use of this sample (or of this version of it) on that server: send it, then ask again.
            try:
                up = self._http.put(f"{self.url}/voices/{voice}", content=self._sample(sample).read_bytes(), headers={"content-type": "audio/wav"}, timeout=30)
            except httpx.HTTPError as e:
                raise TtsError(f"sending voice sample {sample} failed: {e}") from e
            if up.status_code != 200:
                raise TtsError(f"chatterbox refused voice sample {sample}: {up.status_code} {up.text[:200]}")
            r = self._speak(text, voice, exaggeration)
        if r.status_code != 200:
            raise TtsError(f"chatterbox error {r.status_code}: {r.text[:200]}")
        return r.content

    def unload(self) -> bool:
        """Frees the clone model's VRAM right away, so the GM model can load again. False when the server is not running, and on a remote server: its card is not the GM's, and reloading would only cost the next line half a minute."""
        if self.remote or not self.healthy():
            return False
        try:
            self._http.post(f"{self.url}/unload", timeout=30)
        except httpx.HTTPError as e:
            log.warning("chatterbox unload failed: %s", e)
            return False
        return True

    def stop(self) -> None:
        if self._proc and self._proc.poll() is None:
            self._proc.terminate()
