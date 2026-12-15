"""Proper names put back into a transcript: a recogniser without a prompt hears „Filon” where the table has a hero called Kilon.

The hint is the list of names the API sends with each recording (people, places, the world). Only names that are not Polish words are targets: „Izba” or „Stajnia” the recogniser spells right anyway, while „Kilon” or „Varrow” it cannot know. A word close to such a name, and not already one of its inflected forms, becomes the name, keeping its own case ending („Filona” -> „Kilona”). Ordinary lowercase Polish words are never touched. Needs the hunspell Polish dictionary (Debian/Ubuntu: hunspell-pl); without it names are left as heard.
"""

import ctypes
import ctypes.util
import logging
import re
import threading
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

log = logging.getLogger("voice.names")

# Polish case endings a name can take, the longest first so „-owie” is not read as „-e”.
ENDINGS = sorted(
    {"a", "e", "i", "o", "u", "y", "ą", "ę", "em", "om", "ie", "owi", "ów", "ach", "ami", "owie", "iem", "ego", "emu", "ej"}, key=len, reverse=True
)
VOWELS = set("aeiouy")
MIN_LEN = 4
# How close a heard word must be to a name to be taken for it (difflib ratio on lowercase letters without diacritics); a lowercase word closer still, the recogniser writes names capitalised.
CLOSE = 0.78
CLOSE_LOWER = 0.85
WORD = re.compile(r"\w+", re.UNICODE)


class Dictionary:
    """Polish spelling check through libhunspell; `known` is None for every word when the library or the dictionary is missing."""

    def __init__(self, base: Path):
        self._lock = threading.Lock()
        self._handle = None
        try:
            lib = ctypes.CDLL(ctypes.util.find_library("hunspell") or ctypes.util.find_library("hunspell-1.7") or "libhunspell-1.7.so.0")
            aff, dic = base.with_suffix(".aff"), base.with_suffix(".dic")
            if not aff.exists() or not dic.exists():
                raise OSError(f"no dictionary at {base}")
            lib.Hunspell_create.restype = ctypes.c_void_p
            lib.Hunspell_create.argtypes = [ctypes.c_char_p, ctypes.c_char_p]
            lib.Hunspell_spell.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
            lib.Hunspell_get_dic_encoding.restype = ctypes.c_char_p
            lib.Hunspell_get_dic_encoding.argtypes = [ctypes.c_void_p]
            self._handle = lib.Hunspell_create(str(aff).encode(), str(dic).encode())
            self._encoding = lib.Hunspell_get_dic_encoding(self._handle).decode()
            self._lib = lib
        except OSError as e:
            log.warning("no Polish dictionary (%s): proper names stay as heard", e)

    @property
    def available(self) -> bool:
        return self._handle is not None

    def known(self, word: str) -> bool | None:
        if not self._handle:
            return None
        try:
            raw = word.encode(self._encoding)
        except UnicodeEncodeError:
            return False
        with self._lock:
            return bool(self._lib.Hunspell_spell(self._handle, raw))


def fold(text: str) -> str:
    text = text.lower().replace("ł", "l")
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))


def stem(name: str) -> str:
    """The name without a final vowel: „Himara” -> „himar”, so „Himary” and „Himarze” count as its forms."""
    f = fold(name)
    return f[:-1] if len(f) > MIN_LEN and f[-1] in VOWELS else f


class NameFixer:
    def __init__(self, dictionary: Dictionary):
        self.dictionary = dictionary

    def targets(self, hint: str) -> list[str]:
        """Single words of the hinted names that the recogniser cannot know: capitalised, long enough, not Polish words, each once."""
        seen: dict[str, str] = {}
        for word in WORD.findall(hint):
            if len(word) >= MIN_LEN and word[0].isupper() and fold(word) not in seen and self.dictionary.known(word) is False:
                seen[fold(word)] = word
        return list(seen.values())

    def _replacement(self, word: str, names: list[str]) -> str | None:
        fw = fold(word)
        if len(word) < MIN_LEN or any(fw.startswith(stem(n)) and len(fw) - len(stem(n)) <= 4 for n in names):
            return None
        if not word[0].isupper() and self.dictionary.known(word):
            return None
        best, best_ratio = None, CLOSE if word[0].isupper() else CLOSE_LOWER
        for name in names:
            candidates = [(word, "", fold(name))]
            for end in ENDINGS:
                if fw.endswith(fold(end)) and len(word) - len(end) >= MIN_LEN - 1:
                    candidates.append((word[: -len(end)], word[-len(end) :], stem(name)))
            for core, ending, target in candidates:
                ratio = SequenceMatcher(None, fold(core), target).ratio()
                if ratio >= best_ratio:
                    best, best_ratio = (name[: len(target)] if ending else name) + ending, ratio
        return best

    def fix(self, text: str, hint: str) -> str:
        if not text or not hint or not self.dictionary.available:
            return text
        names = self.targets(hint)
        if not names:
            return text
        return WORD.sub(lambda m: self._replacement(m.group(0), names) or m.group(0), text)
