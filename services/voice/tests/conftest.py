import io
import json
import shutil
import wave

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, settings
from app.main import create_app

REAL_PIPER = settings.piper_dir


class FakeTranscriber:
    model_name = "fake"
    loaded = True

    def __init__(self):
        self.calls = []

    def transcribe(self, pcm, hint=""):
        self.calls.append((len(pcm), hint))
        return {"text": "Podchodzę do Miry.", "audioSeconds": round(len(pcm) / 16000, 2), "ms": 1, "model": "fake"}


class FakeChatterbox:
    def __init__(self):
        self.calls = []
        self.fail: str | None = None
        self.unloads = 0

    def healthy(self):
        return {"ok": True}

    def synthesize(self, text, sample, exaggeration=0.5):
        self.calls.append((text, sample, exaggeration))
        if self.fail:
            from app.tts import TtsError

            raise TtsError(self.fail)
        return tone_wav(0.5, 24000)

    def unload(self):
        self.unloads += 1
        return True

    def stop(self):
        pass


def tone_wav(seconds: float, rate: int = 24000, freq: float = 220.0, voiced: bool = True) -> bytes:
    t = np.arange(int(seconds * rate)) / rate
    signal = (0.3 * np.sin(2 * np.pi * freq * t) * (1 + 0.5 * np.sin(2 * np.pi * 3 * t))) if voiced else np.zeros_like(t)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((signal * 32767).astype(np.int16).tobytes())
    return buf.getvalue()


@pytest.fixture
def dirs(tmp_path):
    piper = tmp_path / "piper"
    piper.mkdir()
    if REAL_PIPER.exists():
        for f in REAL_PIPER.glob("pl_PL-gosia-medium.onnx*"):
            (piper / f.name).symlink_to(f)
    clones = tmp_path / "clones"
    clones.mkdir()
    (clones / "przemek.wav").write_bytes(tone_wav(6))
    # A copy a local Chatterbox server was sent: listed once, as the library voice.
    (clones / "lib-k01-vox.wav").write_bytes(tone_wav(6))
    library = tmp_path / "library"
    library.mkdir()
    entries = [
        {"id": "k01-vox", "file": "k01-vox.wav", "gender": "female", "register": "low", "f0": 180},
        {"id": "m02-mls", "file": "m02-mls.wav", "gender": "male", "register": "high", "f0": 160},
        {"id": "m03-vox", "file": "m03-vox.wav", "gender": "male", "register": "mid", "f0": 140},
    ]
    for e in entries[:2]:
        (library / e["file"]).write_bytes(tone_wav(10))
    (library / "library.json").write_text(json.dumps(entries))
    return piper, clones, library


@pytest.fixture
def client(dirs):
    piper, clones, library = dirs
    # No wiki models: the matcher stays off unless a test brings its own.
    cfg = Settings(piper_dir=piper, clone_dir=clones, library_dir=library, wiki_models_dir=piper / "no-wiki-models")
    app = create_app(cfg, transcriber=FakeTranscriber(), chatterbox=FakeChatterbox())
    with TestClient(app) as c:
        c.app_state = app.state
        yield c


needs_piper = pytest.mark.skipif(not (REAL_PIPER / "pl_PL-gosia-medium.onnx").exists(), reason="Piper voices not installed")
needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg missing")
