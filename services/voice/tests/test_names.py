from pathlib import Path

import numpy as np
import pytest

from app.names import Dictionary, NameFixer
from app.stt import CanaryTranscriber

POLISH = Dictionary(Path("/usr/share/hunspell/pl_PL"))
needs_dictionary = pytest.mark.skipif(not POLISH.available, reason="hunspell-pl missing")
HINT = "Kestrin Varrow, Izba w Dun Morvah, Stajnia, Trakt na przełęczy, Kilon, Gwidon, Eryndor"


@needs_dictionary
def test_names_the_recogniser_misheard_come_back_with_their_endings():
    fix = NameFixer(POLISH).fix
    # Heard in real play: three recognisers, three wrong heroes.
    assert fix("Filon jest czystym chłopakiem.", HINT) == "Kilon jest czystym chłopakiem."
    assert fix("Pytam Pilona o drogę do Varowa.", HINT) == "Pytam Kilona o drogę do Varrowa."
    assert fix("Rozmawiam z Kestrynem.", HINT) == "Rozmawiam z Kestrinem."


@needs_dictionary
def test_ordinary_words_and_places_named_with_them_stay():
    fix = NameFixer(POLISH).fix
    # „Izba”, „Stajnia” and „Trakt” are Polish words: the recogniser spells them right, so they are never targets.
    for line in ["Liczba strażników rośnie.", "Jest w dobrym stanie.", "Utrata konia boli.", "Wchodzę do stajni i do izby."]:
        assert fix(line, HINT) == line
    # Names already heard right, in any case.
    assert fix("Kilonem, Kilonowi, Gwidona i Eryndoru.", HINT) == "Kilonem, Kilonowi, Gwidona i Eryndoru."


def test_without_dictionary_nothing_changes(tmp_path):
    assert NameFixer(Dictionary(tmp_path / "none")).fix("Filon jest czystym chłopakiem.", HINT) == "Filon jest czystym chłopakiem."


class Recorder:
    model_name = "whisper-fake"
    loaded = True

    def __init__(self):
        self.calls = []

    def warmup(self):
        pass

    def transcribe(self, pcm, hint=""):
        self.calls.append(hint)
        return {"text": "z Whispera", "audioSeconds": 1.0, "ms": 1, "model": self.model_name}


def test_canary_falls_back_to_whisper_when_it_cannot_load():
    whisper = Recorder()
    canary = CanaryTranscriber("no-such-model-anywhere", 2, whisper)
    assert canary.transcribe(np.zeros(16000, dtype=np.float32), "Kilon")["model"] == "whisper-fake"
    assert whisper.calls == ["Kilon"]


def test_canary_falls_back_on_a_failed_recording(monkeypatch):
    whisper = Recorder()
    canary = CanaryTranscriber("nemo-canary-1b-v2", 2, whisper)

    class Broken:
        def recognize(self, *a, **kw):
            raise RuntimeError("input too long")

    monkeypatch.setattr(canary, "_get", lambda: Broken())
    assert canary.transcribe(np.zeros(16000, dtype=np.float32))["text"] == "z Whispera"
