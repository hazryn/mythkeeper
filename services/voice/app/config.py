"""Settings read from the environment (see the repo .env.example)."""

from dataclasses import dataclass, field
from os import environ
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SERVICE = Path(__file__).resolve().parents[1]


def _path(name: str, default: Path) -> Path:
    return Path(environ.get(name) or default).expanduser()


@dataclass(frozen=True)
class Settings:
    piper_dir: Path = field(default_factory=lambda: _path("PIPER_VOICES_DIR", ROOT / "models" / "piper"))
    clone_dir: Path = field(default_factory=lambda: _path("CLONE_VOICES_DIR", ROOT / "data" / "voices" / "clones"))
    library_dir: Path = field(default_factory=lambda: _path("LIBRARY_VOICES_DIR", ROOT / "data" / "voices" / "library"))
    chatterbox_url: str = field(default_factory=lambda: environ.get("CHATTERBOX_URL") or "http://127.0.0.1:8890")
    chatterbox_cmd: str = field(
        default_factory=lambda: environ.get("CHATTERBOX_CMD") or f"{SERVICE / 'chatterbox' / '.venv' / 'bin' / 'python'} {SERVICE / 'chatterbox' / 'server.py'}"
    )
    # canary: NVIDIA Canary 1B v2 through onnx-asr (several times faster on the CPU, Polish forced); whisper: faster-whisper. Canary falls back to Whisper when it cannot load or fails on a recording.
    stt_engine: str = field(default_factory=lambda: environ.get("STT_ENGINE", "canary"))
    canary_model: str = field(default_factory=lambda: environ.get("CANARY_MODEL", "nemo-canary-1b-v2"))
    stt_threads: int = field(default_factory=lambda: int(environ.get("STT_THREADS") or environ.get("WHISPER_THREADS") or "12"))
    # Polish hunspell dictionary (without the extension) that tells hinted proper names from ordinary words.
    hunspell_dict: Path = field(default_factory=lambda: _path("HUNSPELL_DICT", Path("/usr/share/hunspell/pl_PL")))
    # ONNX models that find the wiki pages a line is about without naming them (scripts/export_wiki_models.py); a missing folder leaves the game on name matching.
    wiki_models_dir: Path = field(default_factory=lambda: _path("WIKI_MODELS_DIR", ROOT / "models" / "wiki"))
    wiki_threads: int = field(default_factory=lambda: int(environ.get("WIKI_THREADS") or "4"))
    whisper_model: str = field(default_factory=lambda: environ.get("WHISPER_MODEL", "large-v3-turbo"))
    whisper_device: str = field(default_factory=lambda: environ.get("WHISPER_DEVICE", "cpu"))
    whisper_compute: str = field(default_factory=lambda: environ.get("WHISPER_COMPUTE", "int8"))
    whisper_threads: int = field(default_factory=lambda: int(environ.get("WHISPER_THREADS", "12")))
    max_clone_seconds: float = 20.0
    min_clone_seconds: float = 5.0


settings = Settings()
