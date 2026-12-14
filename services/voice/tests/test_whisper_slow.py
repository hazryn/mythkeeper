"""Real round trip: Piper says a sentence, Whisper writes it back. Run with `-m slow`."""

import os

import pytest

from app.audio import decode_pcm16k
from app.stt import Transcriber
from app.tts import PiperEngine

from .conftest import REAL_PIPER, needs_piper


@pytest.mark.slow
@needs_piper
def test_round_trip():
    wav = PiperEngine(REAL_PIPER).synthesize("Podchodzę do karczmarki i pytam o pusty kubek.", "pl_PL-darkman-medium")
    stt = Transcriber(os.environ.get("WHISPER_MODEL", "large-v3-turbo"), "cpu", "int8", 12)
    out = stt.transcribe(decode_pcm16k(wav), "Mira, Brzeziny, karczmarka")
    print(out)
    text = out["text"].lower()
    assert "kubek" in text and "karczmark" in text
