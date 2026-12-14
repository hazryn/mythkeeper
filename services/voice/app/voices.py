"""Voice registry. A voice id is "piper:<model>" (local Piper ONNX model) or "clone:<name>" (reference sample for Chatterbox): a sample recorded here, or "clone:lib-<id>" from the voice library (open Polish speech corpora, described by gender and register, built by scripts/build_voice_library.py)."""

import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path

CLONE_PREFIX = "mk-"
LIBRARY_PREFIX = "lib-"
_REGISTER = {"low": "niski", "mid": "średni", "high": "wysoki"}
_SLUG = re.compile(r"[^a-z0-9]+")
_PL = str.maketrans("ąćęłńóśźż", "acelnoszz")


@dataclass(frozen=True)
class Voice:
    id: str
    kind: str
    name: str
    deletable: bool
    gender: str | None = None
    register: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def slugify(name: str) -> str:
    slug = _SLUG.sub("-", name.lower().translate(_PL)).strip("-")
    if not slug:
        raise ValueError("voice name must contain letters or digits")
    return slug[:40]


def _piper_label(stem: str) -> str:
    # pl_PL-darkman-medium -> Darkman (Piper)
    parts = stem.split("-")
    return f"{parts[1].replace('_', ' ').title() if len(parts) > 1 else stem} (Piper)"


def library(library_dir: Path | None) -> list[Voice]:
    """Library voices whose sample is on disk, in the order of library.json (women, then men, each from the lowest voice up)."""
    index = library_dir / "library.json" if library_dir else None
    if not index or not index.exists():
        return []
    out = []
    for e in json.loads(index.read_text()):
        if not (library_dir / e["file"]).exists() or e.get("gender") not in ("female", "male") or e.get("register") not in _REGISTER:
            continue
        who = "Kobieta" if e["gender"] == "female" else "Mężczyzna"
        number = int(re.sub(r"\D", "", e["id"].split("-")[0]) or 0)
        out.append(Voice(f"clone:{LIBRARY_PREFIX}{e['id']}", "library", f"{who}, głos {_REGISTER[e['register']]} {number}", False, e["gender"], e["register"]))
    return out


def list_voices(piper_dir: Path, clone_dir: Path, library_dir: Path | None = None) -> list[Voice]:
    voices = [Voice(f"piper:{p.stem}", "piper", _piper_label(p.stem), False) for p in sorted(piper_dir.glob("*.onnx")) if p.with_suffix(".onnx.json").exists()]
    for p in sorted(clone_dir.glob("*.wav")):
        # Library samples a local Chatterbox server was sent are copies, listed once below as library voices.
        if p.stem.startswith(LIBRARY_PREFIX):
            continue
        own = p.stem.startswith(CLONE_PREFIX)
        label = p.stem[len(CLONE_PREFIX) :] if own else p.stem
        voices.append(Voice(f"clone:{p.stem}", "clone", label.replace("-", " ").title(), own))
    return voices + library(library_dir)


def sample_path(clone_dir: Path, library_dir: Path | None, name: str) -> Path:
    """The reference sample of a clone voice (the name already checked by parse_voice_id)."""
    if name.startswith(LIBRARY_PREFIX) and library_dir:
        return library_dir / f"{name[len(LIBRARY_PREFIX) :]}.wav"
    return clone_dir / f"{name}.wav"


def parse_voice_id(voice_id: str) -> tuple[str, str]:
    kind, _, name = voice_id.partition(":")
    if kind not in ("piper", "clone") or not name or "/" in name or ".." in name:
        raise ValueError(f"invalid voice id: {voice_id}")
    return kind, name


def clone_path(clone_dir: Path, display_name: str) -> Path:
    return clone_dir / f"{CLONE_PREFIX}{slugify(display_name)}.wav"
