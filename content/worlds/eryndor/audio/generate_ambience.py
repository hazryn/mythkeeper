#!/usr/bin/env python3
# Builds the Eryndor ambience loops and the procedural SFX for Mythkeeper.
# Usage: python3 generate_ambience.py SA3_DIR [only ...]. SA3_DIR holds the Stable Audio 3 raw takes made by sa3_generate.py (fire is not used, dog, owl, crow, creaks, murmur, river, dice and snuff are). Optional names limit the build, e.g. "amb-graveyard sfx-dice".
# Needs python3 with numpy, ffmpeg (libvorbis) and, for sfx-critical and sfx-fumble, strudel-render (a small offline renderer for Strudel code, not part of this repo). Output: <id>.ogg next to this script, 48 kHz stereo Vorbis q5.
# Seamless loops by construction: every bed is synthesised as a periodic signal (noise shaped in the frequency domain of the whole loop, modulators built only from whole-loop harmonics), every one-shot event is added modulo the loop length, reverb is a circular convolution, and the recorded SA3 beds are chained with equal-power crossfades in a circle. Nothing needs trimming at the seam.
# Loudness: one static gain per file to the target integrated loudness (-24 LUFS for ambience, -18 LUFS for SFX), measured with ffmpeg ebur128, so the loop seam is never touched by a dynamic processor.
# The random generator is seeded per asset, so every run gives the same files.
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

SR = 48000
HERE = Path(__file__).resolve().parent
SA3 = None  # set in main()


# ---------- basic helpers ----------

def secs(n):
    return int(round(n * SR))


def pan2(x, p):
    # Equal-power pan of a mono signal, p in [-1, 1].
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)])


def db(g):
    return 10 ** (g / 20)


def band_mask(n, lo=None, hi=None, edge=0.25):
    # Zero-phase band mask over rfft bins with raised-cosine edges, edge given in octaves.
    f = np.fft.rfftfreq(n, 1 / SR)
    m = np.ones_like(f)
    with np.errstate(divide="ignore"):
        lf = np.log2(np.maximum(f, 1e-3))
    if lo:
        t = np.clip((lf - np.log2(lo)) / edge + 0.5, 0, 1)
        m *= 0.5 - 0.5 * np.cos(np.pi * t)
    if hi:
        t = np.clip((np.log2(hi) - lf) / edge + 0.5, 0, 1)
        m *= 0.5 - 0.5 * np.cos(np.pi * t)
    return m


def ffilt(x, lo=None, hi=None, edge=0.25):
    # Circular zero-phase filter over the last axis: on a loop it keeps the seam intact.
    n = x.shape[-1]
    return np.fft.irfft(np.fft.rfft(x, axis=-1) * band_mask(n, lo, hi, edge), n=n, axis=-1)


def pnoise(rng, n, slope_db_oct=-3.0, lo=None, hi=None, ch=1):
    # Periodic coloured noise: slope -3 dB/oct is pink, -6 brown, 0 white. Normalised to unit RMS.
    f = np.fft.rfftfreq(n, 1 / SR)
    shape = np.where(f > 0, np.maximum(f, 20.0) ** (slope_db_oct / 6.0206), 0.0)
    shape = shape * band_mask(n, lo, hi)
    out = []
    for _ in range(ch):
        spec = (rng.standard_normal(len(f)) + 1j * rng.standard_normal(len(f))) * shape
        y = np.fft.irfft(spec, n=n)
        out.append(y / (np.sqrt(np.mean(y ** 2)) + 1e-12))
    return out[0] if ch == 1 else np.stack(out)


def plfo(rng, n, max_hz, lo=0.0, hi=1.0, sharp=1.0):
    # Smooth periodic random modulator in [lo, hi] made only of whole-loop harmonics up to max_hz.
    k = max(1, int(max_hz * n / SR))
    spec = np.zeros(n // 2 + 1, complex)
    spec[1:k + 1] = (rng.standard_normal(k) + 1j * rng.standard_normal(k)) / np.sqrt(np.arange(1, k + 1))
    y = np.fft.irfft(spec, n=n)
    y = (y - y.min()) / (y.max() - y.min() + 1e-12)
    return lo + (hi - lo) * y ** sharp


def add_wrap(buf, ev, start):
    # Add a stereo event into a stereo loop buffer, wrapping around the end.
    n = buf.shape[1]
    start %= n
    m = ev.shape[1]
    while m > 0:
        take = min(m, n - start)
        buf[:, start:start + take] += ev[:, ev.shape[1] - m:ev.shape[1] - m + take]
        m -= take
        start = 0


def reverb_ir(rng, seconds, rt60, lo=150, hi=6000, predelay=0.01):
    n = secs(seconds)
    t = np.arange(n) / SR
    env = 10 ** (-3 * t / rt60)
    ir = np.stack([rng.standard_normal(n), rng.standard_normal(n)]) * env
    ir = ffilt(np.pad(ir, ((0, 0), (0, n))), lo, hi)[:, :n]
    ir[:, :secs(predelay)] = 0
    return ir / np.sqrt(np.sum(ir ** 2) / 2)


def conv_circ(x, ir):
    # Circular convolution of a stereo loop with a stereo impulse response (ir shorter than the loop).
    n = x.shape[1]
    h = np.zeros_like(x)
    h[:, :ir.shape[1]] = ir
    return np.fft.irfft(np.fft.rfft(x, axis=1) * np.fft.rfft(h, axis=1), n=n, axis=1)


def conv_lin(x, ir):
    n = x.shape[1] + ir.shape[1]
    return np.fft.irfft(np.fft.rfft(x, n, axis=1) * np.fft.rfft(ir, n, axis=1), n=n, axis=1)


# ---------- I/O and loudness ----------

TMP = Path(tempfile.mkdtemp(prefix="mk-amb-"))


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.astype(np.float64)


def write_wav(x, path):
    pcm = np.clip(x.T, -1, 1).astype(np.float32).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_f32le", str(path)], input=pcm, check=True)


def loudness(x):
    p = TMP / "meas.wav"
    write_wav(x, p)
    err = subprocess.run(["ffmpeg", "-nostats", "-i", str(p), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    summary = err[err.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", summary).group(1))
    tp = float(re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", summary).group(1))
    return i, tp


def normalise(x, target, tp_ceiling=-1.5):
    i, tp = loudness(x)
    g = target - i
    if tp + g > tp_ceiling:
        print(f"    peak limited: wanted {g:+.1f} dB, true peak would be {tp + g:.1f} dBTP")
        g = tp_ceiling - tp
    return x * db(g)


def encode(x, name):
    wav = TMP / f"{name}.wav"
    write_wav(x, wav)
    out = HERE / f"{name}.ogg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "5", str(out)], check=True)
    i, tp = loudness(x)
    print(f"  {out.name}: {x.shape[1] / SR:.2f} s, {i:.1f} LUFS, {tp:.1f} dBTP, {out.stat().st_size / 1e6:.2f} MB")


# ---------- recorded material (Stable Audio 3) ----------

def sa3(name, lo=None, hi=11000):
    # SA3 small decodes with faint steady whines at 14.8, 16.0, 16.9 and 20.7 kHz, so everything taken from it is low-passed at 11 kHz or lower.
    x = load(SA3 / f"{name}.flac")
    return ffilt(np.pad(x, ((0, 0), (0, 2048))), lo, hi, edge=0.15)[:, :x.shape[1]]


def trim_event(x, thresh_db=-45, pre=0.03, fade=0.05):
    # Cut silence around an event and fade its edges.
    env = np.max(np.abs(x), axis=0)
    idx = np.where(env > env.max() * db(thresh_db))[0]
    a = max(0, idx[0] - secs(pre))
    b = min(x.shape[1], idx[-1] + secs(0.2))
    y = x[:, a:b].copy()
    fi, fo = secs(0.005), secs(fade)
    y[:, :fi] *= np.linspace(0, 1, fi)
    y[:, -fo:] *= np.linspace(1, 0, fo)
    return y


def event_at(x, level_lufs, width=1.0, p=0.0):
    # Level an event to a loudness, narrow its stereo image and pan it.
    i, _ = loudness(x)
    x = x * db(level_lufs - i)
    mid = (x[0] + x[1]) / 2
    side = (x[0] - x[1]) / 2 * width
    m = pan2(mid, p)
    return m + np.stack([side, -side])


def chain_loop(parts, xfade):
    # Join takes into a circle: each overlaps the next by xfade seconds with equal-power fades, the last one wraps into the first.
    x = secs(xfade)
    total = sum(p.shape[1] for p in parts) - x * len(parts)
    buf = np.zeros((2, total))
    t = np.linspace(0, np.pi / 2, x)
    pos = 0
    for p in parts:
        p = p.copy()
        p[:, :x] *= np.sin(t)
        p[:, -x:] *= np.cos(t)
        add_wrap(buf, p, pos)
        pos += p.shape[1] - x
    return buf


def level_parts(parts, target=-30):
    out = []
    for p in parts:
        i, _ = loudness(p)
        out.append(p * db(target - i))
    return out


# ---------- procedural layers ----------

def wind(rng, n, strength=1.0, whistle=0.0):
    # Gusty wind: a low body, a mid band that opens up in gusts, and optional hollow whistles that drift between three pitches.
    gust = plfo(rng, n, 0.12, 0.15, 1.0, sharp=1.6)
    flutter = plfo(rng, n, 1.5, 0.7, 1.0)
    body = pnoise(rng, n, -6, 60, 700, ch=2) * (0.5 + 0.5 * gust) * flutter
    mid = pnoise(rng, n, -4, 250, 2200, ch=2) * gust ** 2 * 0.6
    out = body + mid
    if whistle:
        w = np.zeros((2, n))
        for f0 in (520, 610, 730):
            band = pnoise(rng, n, 0, f0 * 0.97, f0 * 1.03, ch=2)
            w += band * plfo(rng, n, 0.08, 0, 1, sharp=3) * gust
        out += w * whistle
    return out * strength


def leaves(rng, n, gust_hz=0.1):
    # Rustling leaves: bright noise with a fast ragged envelope that follows the gusts.
    gust = plfo(rng, n, gust_hz, 0.1, 1.0, sharp=1.5)
    rag = plfo(rng, n, 9.0, 0, 1, sharp=2.0)
    return pnoise(rng, n, -2, 900, 7000, ch=2) * gust * (0.3 + 0.7 * rag)


def grains(rng, count, length, lo, hi):
    # A bank of short band-limited noise grains used as raindrops and crackles.
    g = ffilt(rng.standard_normal((count, length * 4)), lo, hi)[:, length:2 * length]
    return g / (np.abs(g).max(axis=1, keepdims=True) + 1e-12)


def rain(rng, n, rate, hiss, lo=1200, hi=9000, drop_lo=1500, drop_hi=7000, inside=False):
    # Rain: a continuous hiss bed plus individual drops scattered over the loop (wrapping at the seam).
    out = pnoise(rng, n, -2, lo, hi, ch=2) * hiss * plfo(rng, n, 0.05, 0.75, 1.0)
    bank = grains(rng, 64, secs(0.012), drop_lo, drop_hi)
    t = np.arange(bank.shape[1]) / SR
    count = int(rate * n / SR)
    starts = rng.integers(0, n, count)
    amps = np.minimum(rng.pareto(3.0, count) + 0.2, 4.0)
    for s, a in zip(starts, amps):
        g = bank[rng.integers(64)] * np.exp(-t / rng.uniform(0.0015, 0.005))
        if inside and rng.random() < 0.35:
            # a glass tap: a short ring on the window pane
            g = g * 0.4 + np.sin(2 * np.pi * rng.uniform(1800, 3200) * t) * np.exp(-t / 0.004)
        add_wrap(out, pan2(g * a * 0.05, rng.uniform(-0.8, 0.8)), s)
    return out


def fire(rng, n):
    # Hearth fire: low flickering roar, soft hiss, clustered crackles and occasional pops.
    flick = plfo(rng, n, 2.5, 0.5, 1.0) * plfo(rng, n, 0.2, 0.6, 1.0)
    roar = pnoise(rng, n, -6, 40, 300, ch=2) * flick * 0.5
    hiss = pnoise(rng, n, -1, 2500, 9000, ch=2) * plfo(rng, n, 0.7, 0.2, 1.0) * 0.03
    out = roar + hiss
    density = plfo(rng, n, 0.15, 0.2, 1.0, sharp=2.0)
    bank = grains(rng, 64, secs(0.006), 1200, 9000)
    t = np.arange(bank.shape[1]) / SR
    base_rate = 7.0
    count = int(base_rate * n / SR * 1.6)
    cand = rng.integers(0, n, count)
    keep = rng.random(count) < density[cand] / 1.0 * 0.6
    for s in cand[keep]:
        a = min(rng.pareto(2.2) + 0.15, 5.0) * 0.12
        p = rng.uniform(-0.35, 0.25)
        for k in range(rng.integers(1, 4)):
            g = bank[rng.integers(64)] * np.exp(-t / rng.uniform(0.0006, 0.002))
            add_wrap(out, pan2(g * a * rng.uniform(0.4, 1.0), p), s + secs(rng.uniform(0, 0.012)) * k)
    pop_bank = grains(rng, 16, secs(0.04), 300, 2500)
    tp = np.arange(pop_bank.shape[1]) / SR
    for s in rng.integers(0, n, int(0.25 * n / SR)):
        g = pop_bank[rng.integers(16)] * np.exp(-tp / rng.uniform(0.006, 0.015))
        add_wrap(out, pan2(g * rng.uniform(0.3, 0.6), rng.uniform(-0.3, 0.2)), s)
    return out


def crickets(rng, n, count=4, level=1.0):
    # Field crickets: each one chirps 3 or 4 syllables on its own carrier and tempo, with pauses; farther ones are quieter and duller.
    out = np.zeros((2, n))
    for c in range(count):
        f0 = rng.uniform(4100, 5000)
        period = rng.uniform(0.55, 0.9)
        syll = rng.integers(3, 5)
        dist = rng.uniform(0.3, 1.0)
        p = rng.uniform(-0.9, 0.9)
        gate = plfo(rng, n, 0.04, 0, 1, sharp=0.6)
        t = np.arange(secs(0.016)) / SR
        sy = np.sin(2 * np.pi * f0 * t) * np.sin(np.pi * t / t[-1]) ** 2
        sy += 0.15 * np.sin(2 * np.pi * 2 * f0 * t) * np.sin(np.pi * t / t[-1]) ** 2
        chirp = np.zeros(secs(0.04) * syll)
        for k in range(syll):
            chirp[secs(0.04) * k:secs(0.04) * k + len(sy)] += sy
        pos = rng.uniform(0, period)
        while pos < n / SR:
            s = secs(pos)
            if gate[s] > 0.35:
                add_wrap(out, pan2(chirp * dist * gate[s], p), s)
            pos += period * rng.uniform(0.97, 1.03)
    return ffilt(out, 2500, 9000) * 0.05 * level


def tree_cricket(rng, n, level=1.0):
    # A distant continuous trill (tree cricket), pulsing at about 40 Hz.
    t = np.arange(n) / SR
    rate = round(40 * n / SR) / (n / SR)
    f0 = round(2900 * n / SR) / (n / SR)
    tr = np.sin(2 * np.pi * f0 * t) * (0.5 + 0.5 * np.sin(2 * np.pi * rate * t)) ** 3
    tr = tr * plfo(rng, n, 0.05, 0.2, 1.0)
    return pan2(tr, 0.5) * 0.01 * level


def reverb_bus(rng, x, rt60, wet, lo=150, hi=5000):
    return x + wet * conv_circ(x, reverb_ir(rng, min(rt60 * 1.5, 6), rt60, lo, hi))


# ---------- ambience assets ----------

def amb_tavern():
    rng = np.random.default_rng(101)
    murmur = [trim_bed(sa3(m, 120, 1100)) for m in ("murmur", "murmur3")]
    bed = chain_loop(level_parts(murmur), 3.0)
    n = bed.shape[1]
    bed = event_mix(bed, -32)
    f = fire(rng, n)
    f = reverb_bus(rng, f, 0.5, 0.25, 200, 6000)
    f = event_mix(f, -28) * np.array([[1.1], [0.85]])
    r = rain(rng, n, rate=22, hiss=0.15, lo=300, hi=2500, drop_lo=1500, drop_hi=5000, inside=True)
    r = ffilt(r, 150, 5500)
    r = event_mix(r, -33) * np.array([[0.8], [1.15]])
    return ffilt(bed + f + r, 35, 12000)


def trim_bed(x):
    # Drop the model's fade at the start and end of a recorded bed.
    return x[:, secs(0.3):-secs(0.5)]


def event_mix(x, lufs):
    i, _ = loudness(x)
    return x * db(lufs - i)


def amb_night_village():
    rng = np.random.default_rng(202)
    n = secs(64)
    w = event_mix(wind(rng, n, whistle=0.0), -30)
    r = event_mix(rain(rng, n, rate=70, hiss=0.5, lo=900, hi=9000), -30)
    out = w + r
    dogs = np.zeros((2, n))
    for name, t, p, lv in (("dog", 13.0, -0.6, -33), ("dog2", 44.5, 0.55, -35)):
        e = sa3(name, 300, 2600)
        add_wrap(dogs, event_at(trim_event(e), lv, width=0.3, p=p), secs(t))
    out += reverb_bus(rng, dogs, 2.2, 0.5, 300, 2500)
    return ffilt(out, 35, 12000)


def amb_forest_night():
    rng = np.random.default_rng(303)
    n = secs(64)
    w = event_mix(wind(rng, n, strength=1.0), -32)
    lv = event_mix(leaves(rng, n), -33)
    cr = event_mix(crickets(rng, n, count=5) + tree_cricket(rng, n), -35)
    out = w + lv + cr
    ev = np.zeros((2, n))
    for name, t, p, lvl, lo, hi in (
        ("owl", 18.0, -0.5, -33, 200, 3000),
        ("owl2", 49.0, 0.6, -35, 200, 3000),
        ("treecreak", 33.0, 0.3, -37, 80, 4000),
        ("treecreak2", 4.0, -0.4, -39, 80, 4000),
    ):
        e = sa3(name, lo, hi)
        add_wrap(ev, event_at(trim_event(e), lvl, width=0.4, p=p), secs(t))
    out += reverb_bus(rng, ev, 2.5, 0.45, 200, 4000)
    return ffilt(out, 35, 12000)


def amb_river_night():
    rng = np.random.default_rng(404)
    parts = [trim_bed(sa3(m, 50, 10000)) for m in ("river", "river2", "river3")]
    bed = chain_loop(level_parts(parts), 3.0)
    n = bed.shape[1]
    bed = event_mix(bed, -26)
    w = event_mix(wind(rng, n, strength=1.0), -36)
    cr = event_mix(crickets(rng, n, count=2, level=1.0), -44)
    return ffilt(bed + w + cr, 35, 11000)


def amb_graveyard():
    rng = np.random.default_rng(505)
    n = secs(64)
    w = event_mix(wind(rng, n, strength=1.0, whistle=0.35), -28)
    r = event_mix(rain(rng, n, rate=110, hiss=0.7, lo=700, hi=9000), -31)
    out = w + r
    ev = np.zeros((2, n))
    for name, t, p, lvl, lo, hi in (
        ("crow", 8.0, -0.55, -32, 400, 6000),
        ("crow2", 39.0, 0.6, -33, 400, 6000),
        ("sign", 24.0, 0.25, -34, 300, 8000),
        ("sign2", 54.0, -0.2, -35, 300, 8000),
    ):
        e = sa3(name, lo, hi)
        add_wrap(ev, event_at(trim_event(e), lvl, width=0.4, p=p), secs(t))
    out += reverb_bus(rng, ev, 1.8, 0.35, 250, 5000)
    return ffilt(out, 35, 12000)


# ---------- SFX ----------

def sfx_dice():
    x = sa3("dice2", 90, 12000)
    x = trim_event(x, thresh_db=-40, pre=0.01, fade=0.12)
    return x[:, :secs(1.3)] if x.shape[1] > secs(1.3) else x


def sfx_light_out():
    rng = np.random.default_rng(606)
    puff = trim_event(sa3("snuff", 60, 9000), thresh_db=-35, pre=0.01, fade=0.2)
    n = secs(2.2)
    out = np.zeros((2, n))
    out[:, :min(n, puff.shape[1])] += puff[:, :n]
    # eerie whoosh: noise swept from bright to dark, overlap-added frame by frame
    noise = rng.standard_normal((2, n))
    frame, hop = 2048, 512
    win = np.hanning(frame)
    sweep = np.zeros((2, n + frame))
    for i, s in enumerate(range(0, n - frame, hop)):
        t = s / n
        fc = 3200 * (180 / 3200) ** t
        m = band_mask(frame, fc / 1.6, fc * 1.6, edge=0.5)
        seg = np.fft.irfft(np.fft.rfft(noise[:, s:s + frame] * win, axis=1) * m, n=frame, axis=1)
        sweep[:, s:s + frame] += seg
    sweep = sweep[:, :n]
    t = np.arange(n) / SR
    env = np.clip(t / 0.25, 0, 1) * np.exp(-np.maximum(t - 0.25, 0) / 0.5)
    sweep *= env
    # a faint low tone sinking away underneath
    tone = np.sin(2 * np.pi * np.cumsum(110 * (70 / 110) ** (t / 2.2)) / SR) * np.exp(-t / 0.7) * np.clip(t / 0.15, 0, 1)
    whoosh = sweep / (np.abs(sweep).max() + 1e-12) * 0.6 + pan2(tone, 0) * 0.25
    whoosh = conv_lin(whoosh, reverb_ir(rng, 1.5, 1.2, 150, 4000))[:, :n] * 0.6 + whoosh
    out += whoosh * db(-6)
    fo = secs(0.4)
    out[:, -fo:] *= np.linspace(1, 0, fo)
    return out


def strudel_oneshot(name, tail, length, fade):
    # Musical stingers are written in Strudel (<name>.strudel.js) and rendered here as one-shots, then cut to length with a fade.
    wav = TMP / f"{name}.render.wav"
    subprocess.run(["strudel-render", str(HERE / f"{name}.strudel.js"), "-c", "1", "--tail", str(tail), "--no-loop", "--lufs=-18", "-o", str(wav)], check=True, capture_output=True)
    x = load(wav)[:, :secs(length)]
    fo = secs(fade)
    x[:, -fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return x


def sfx_critical():
    return strudel_oneshot("sfx-critical", 1.5, 2.3, 0.7)


def sfx_fumble():
    return strudel_oneshot("sfx-fumble", 1.0, 1.8, 0.35)


ASSETS = {
    "amb-tavern": (amb_tavern, -24),
    "amb-night-village": (amb_night_village, -24),
    "amb-forest-night": (amb_forest_night, -24),
    "amb-river-night": (amb_river_night, -24),
    "amb-graveyard": (amb_graveyard, -24),
    "sfx-dice": (sfx_dice, -18),
    "sfx-light-out": (sfx_light_out, -20),
    "sfx-critical": (sfx_critical, -18),
    "sfx-fumble": (sfx_fumble, -18),
}


def main():
    global SA3
    if len(sys.argv) < 2:
        sys.exit("usage: generate_ambience.py SA3_DIR [asset ...]")
    SA3 = Path(sys.argv[1])
    only = set(sys.argv[2:])
    for name, (fn, target) in ASSETS.items():
        if only and name not in only:
            continue
        print(f"{name}:")
        x = fn()
        encode(normalise(x, target), name)
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == "__main__":
    main()
