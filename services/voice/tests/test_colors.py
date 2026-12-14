"""People's voice colourings: every one must run through ffmpeg and keep the line whole."""

import io
import math
import struct
import wave

import pytest

from app.audio import COLORS, apply_color, pcm_to_wav


def _tone(seconds: float = 1.0, rate: int = 22050) -> bytes:
    samples = (int(8000 * math.sin(2 * math.pi * 220 * i / rate)) for i in range(int(seconds * rate)))
    return pcm_to_wav(b"".join(struct.pack("<h", s) for s in samples), rate)


def _frames(wav: bytes) -> tuple[int, int]:
    with wave.open(io.BytesIO(wav)) as w:
        return w.getnframes(), w.getframerate()


@pytest.mark.parametrize("color", sorted(COLORS))
def test_each_colour_keeps_the_line_whole(color: str) -> None:
    src = _tone()
    out = apply_color(src, color)
    assert out != src
    frames, rate = _frames(out)
    assert rate == 22050
    # Echoes and the twin's delay may add a tail; nothing may be cut.
    assert frames >= _frames(src)[0] * 0.98


def test_no_colour_or_an_unknown_one_leaves_the_line_as_it_is() -> None:
    src = _tone(0.2)
    assert apply_color(src, None) is src
    assert apply_color(src, "dragon") is src
