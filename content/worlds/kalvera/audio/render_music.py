#!/usr/bin/env python3
# Renders the Strudel sources of the Kalvera pack to OGG: the six music loops (music-*.strudel.js) and the five musical stingers (sfx-critical, sfx-fumble, sfx-combat, sfx-hit, sfx-victory .strudel.js).
# Usage: python3 render_music.py [only ...] (from any directory), e.g. "python3 render_music.py music-noir sfx-hit". Needs strudel-render (a small offline Strudel renderer in headless Chromium, not part of this repo; it fetches the strudel.cc samples and soundfonts on first use), ffmpeg (libvorbis), python3 with numpy.
# Loops: strudel-render folds the reverb tail onto the start, so the loop is seamless by construction; it also brings the mix to -20 LUFS with one static gain. This script re-measures it with ffmpeg ebur128 and trims the gain; when drum peaks keep a loop under -20 LUFS at a -1 dBTP ceiling, a light peak limiter computed around the loop (dsp.soft_limit with circular=True, so the seam is not touched) takes the peaks first. Then it encodes OGG Vorbis q5, 48 kHz stereo, and prints a seam check of the decoded file.
# Stingers: rendered as one-shots (--no-loop), cut to length with a cosine fade and brought to -18 LUFS under a -1.5 dBTP ceiling (a light peak limiter takes the drum transients, as in Eryndor).
# Note: gm_vibraphone notes from c6 up make strudel-render hang (the soundfont has no zone there), so every vibraphone line stays below c6.
import subprocess
import sys

sys.dont_write_bytecode = True  # do not leave __pycache__ next to the assets

import numpy as np  # noqa: E402

from dsp import (HERE, cleanup, encode, load, loudness, normalise, normalise_limited, seam_check, secs, tmpdir)  # noqa: E402

# id: (cycles, tail seconds); the loop length is cycles bars at the tempo set in the source
MUSIC = {
    "music-title": (24, 5),
    "music-combat": (32, 3),
    "music-neon": (16, 8),
    "music-noir": (20, 5),
    "music-dread": (12, 8),
    "music-bar": (24, 5),
}

# id: (tail seconds, length seconds, fade seconds)
STINGERS = {
    "sfx-critical": (1.5, 2.4, 0.7),
    "sfx-fumble": (1.0, 1.9, 0.4),
    "sfx-combat": (1.5, 2.4, 0.6),
    "sfx-hit": (0.5, 0.8, 0.3),
    "sfx-victory": (1.5, 3.8, 1.2),
}


def render(name, args):
    wav = tmpdir() / f"{name}.render.wav"
    cmd = ["strudel-render", str(HERE / f"{name}.strudel.js"), *args, "-o", str(wav)]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    if res.returncode != 0 or '"failedEvents": 0' not in res.stdout:
        sys.exit(f"{name}: strudel-render failed\n{res.stdout}\n{res.stderr}")
    return load(wav)


def music(name, cycles, tail):
    x = render(name, ["-c", str(cycles), "--tail", str(tail), "--lufs=-20"])
    i, tp = loudness(x)
    if tp + (-20 - i) > -1.0:
        x = normalise_limited(x, -20, -1.0, circular=True)
    elif abs(i + 20) > 0.2:
        x = normalise(x, -20, -1.0)
    out = encode(x, name)
    seam_check(out, x.shape[1])


def stinger(name, tail, length, fade):
    x = render(name, ["-c", "1", "--tail", str(tail), "--no-loop"])[:, :secs(length)]
    fo = secs(fade)
    x[:, -fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    encode(normalise_limited(x, -18, -1.5), name)


def main():
    only = set(sys.argv[1:])
    unknown = only - set(MUSIC) - set(STINGERS)
    if unknown:
        sys.exit(f"unknown asset(s): {', '.join(sorted(unknown))}")
    for name, (cycles, tail) in MUSIC.items():
        if not only or name in only:
            print(f"{name}:")
            music(name, cycles, tail)
    for name, (tail, length, fade) in STINGERS.items():
        if not only or name in only:
            print(f"{name}:")
            stinger(name, tail, length, fade)
    cleanup()


if __name__ == "__main__":
    main()
