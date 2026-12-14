#!/usr/bin/env python3
# Builds amb-blizzard.ogg: a mountain pass road in a blizzard at night. Strong, gusting wind that howls and whistles at its peaks, fine snow hissing and ticking against clothing and rock, a hood flapping in the hardest gusts, deep rumbles when a big gust rolls over the ridge and, far off, the inn's wooden sign creaking as it swings on its chain. No wolves, no voices, no music.
# Usage: python3 amb-blizzard.py (from any directory). Needs python3 with numpy and ffmpeg (libvorbis); no GPU, no recorded material, everything is procedural. Output: amb-blizzard.ogg next to this script, 68 s, 48 kHz stereo Vorbis q5, -24 LUFS integrated.
# It reuses the helpers of generate_ambience.py (periodic noise, periodic modulators, wrap-around events, circular reverb, loudness), so the loop is seamless by construction: every bed is periodic over the loop, the gusts are laid out like the waves of amb-sea-night.py (random gaps scaled to fill the loop, added with wrap-around), every event is added modulo the loop length, the howls, whistles and the flapping hood have their rate trajectories scaled to a whole number of cycles per loop and reverb is a circular convolution.
# The wind is a bank of overlapping noise bands whose weights follow the gust envelope (higher bands open up only in strong gusts, so gusts brighten as well as swell); the right channel hears each gust a moment after the left, so the gusts sweep across. Howls, whistles, snow, the hood and the rumbles all follow the same envelope, so everything moves together.
# Loudness: one static gain to -24 LUFS (measured with ffmpeg ebur128), the same as the other amb-* loops. After encoding the script decodes the OGG and prints a seam check: last vs first sample and the level of the last and first 50 ms.
# The random generator is seeded, so every run gives the same file.
import shutil
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # do not leave __pycache__ next to the assets
sys.path.insert(0, str(HERE))
import generate_ambience as ga  # noqa: E402

SR = ga.SR
LOOP = 68.0
NAME = "amb-blizzard"
secs = ga.secs


# ---------- small helpers ----------

def add_wrap1(buf, ev, start):
    # Add a mono event into a mono loop buffer, wrapping around the end.
    idx = (int(start) + np.arange(len(ev))) % len(buf)
    buf[idx] += ev


def smoothstep(u):
    u = np.clip(u, 0, 1)
    return u * u * (3 - 2 * u)


def damped_modes(rng, length, freqs, decays, amps=None):
    # A struck resonator: a sum of exponentially decaying sines with random phases and a 2 ms soft attack.
    t = np.arange(length) / SR
    amps = np.ones(len(freqs)) if amps is None else amps
    k = np.zeros(length)
    for f, d, a in zip(freqs, decays, amps):
        k += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi)) * np.exp(-t / d)
    return k * (1 - np.exp(-t / 0.002))


def safe(x):
    # Scale to a 0.5 peak before metering: the loudness meter reads a WAV, which clips above full scale.
    return x * (0.5 / (np.abs(x).max() + 1e-12))


def lvl(x, lufs):
    return ga.event_mix(safe(x), lufs)


def whole_cycles(f):
    # Scale a rate trajectory (Hz per sample) so it makes a whole number of cycles over the loop: the phase then meets itself at the seam.
    cycles = f.sum() / SR
    return f * (max(round(cycles), 1) / cycles)


def gust_peaks(g, min_gap, thr):
    # Times (in samples) of the local maxima of a periodic envelope that stand above thr and are at least min_gap seconds apart; the search wraps around the seam.
    step = secs(0.05)
    d = g[::step]
    w = int(min_gap / 0.05)
    is_max = np.all([d >= np.roll(d, k) for k in range(-w, w + 1) if k], axis=0)
    return np.where(is_max & (d > thr))[0] * step


# ---------- the wind ----------

def gust_envelope(rng, n, count=11, gap=(4.5, 8.5)):
    # One mono gust envelope in [0, 1]. Individual gusts are smooth asymmetric bumps (a quick rise, a long tail) with random strength, laid out like the waves of amb-sea-night.py: random gaps scaled to fill the loop exactly and added with wrap-around, so the gap across the seam is as natural as the others. Under them a slow storm surge keeps the wind from ever going calm (the envelope stays above about 0.2), and a little turbulence rides on top.
    gaps = rng.uniform(*gap, count)
    gaps *= (n / SR) / gaps.sum()
    starts = rng.uniform(0, 3) + np.concatenate([[0], np.cumsum(gaps)[:-1]])
    env = np.zeros(n)
    big = rng.integers(count)
    for i, s in enumerate(starts):
        a = 1.25 if i == big else rng.uniform(0.35, 0.95)
        tp = rng.uniform(1.2, 2.8)
        k = rng.uniform(2.0, 3.0)
        t = np.arange(secs(tp * 6)) / SR
        add_wrap1(env, a * (t / tp) ** k * np.exp(k * (1 - t / tp)), secs(s))
    g = (ga.plfo(rng, n, 0.03, 0.6, 1.0) + env) * ga.plfo(rng, n, 1.0, 0.75, 1.0)
    return g / g.max()


def stereo_gusts(rng, n, g):
    # The same gusts on both sides, the right one 0.35 s later and each side with its own slow sway, so a gust sweeps across instead of sitting in the middle.
    gs = np.stack([g, np.roll(g, secs(0.35))]) * np.stack([ga.plfo(rng, n, 0.2, 0.8, 1.0) for _ in range(2)])
    return gs / gs.max()


def wind_bank(rng, n, g, floor=0.1, tilt=(0.7, 2.4)):
    # Wind as nine overlapping bands of one periodic noise, 60 Hz to 3.8 kHz, 3/4 octave apart. The band masks are raised-cosine and sum to one, so with equal weights they rebuild the plain noise with no dips at the crossovers. Each band is weighted by the gust envelope to a power that grows with frequency (tilt), so the low body is always there and the upper bands open up only in strong gusts; each band also gets its own flutter so the texture never sits still.
    centres = np.log2(60) + np.arange(0, 6.5, 0.75)
    f = np.fft.rfftfreq(n, 1 / SR)
    lf = np.log2(np.maximum(f, 1e-3))
    shape = np.where(f > 0, np.maximum(f, 20.0) ** (-4 / 6.0206), 0.0) * ga.band_mask(n, 30, 6000)
    spec = (rng.standard_normal((2, len(f))) + 1j * rng.standard_normal((2, len(f)))) * shape
    out = np.zeros((2, n))
    for i, c in enumerate(centres):
        u = np.clip((lf - c) / 0.75, -1, 1)
        if i == 0:
            u = np.minimum(u, 0)  # the lowest band keeps everything below it
        if i == len(centres) - 1:
            u = np.maximum(u, 0)  # the highest band keeps everything above it
        mask = np.cos(np.pi / 2 * u) ** 2
        band = np.fft.irfft(spec * mask, n=n, axis=1)
        x = i / (len(centres) - 1)
        flutter = np.stack([ga.plfo(rng, n, 1.5 + 3 * x, 0.65, 1.0) for _ in range(2)])
        out += band * (floor + g) ** (tilt[0] + tilt[1] * x) * flutter
    return out / (np.sqrt(np.mean(out ** 2)) + 1e-12)


def glide_tone(rng, n, f, bw):
    # Narrow-band noise around a moving centre frequency f (array): complex periodic noise of bandwidth bw shifted up by a carrier whose trajectory makes a whole number of cycles per loop.
    k = max(1, int(bw / 2 * n / SR))
    spec = np.zeros(n, complex)
    idx = np.r_[1:k + 1, n - k:n]
    spec[idx] = rng.standard_normal(2 * k) + 1j * rng.standard_normal(2 * k)
    z = np.fft.ifft(spec)
    z /= np.sqrt(np.mean(np.abs(z) ** 2)) + 1e-12
    return np.real(z * np.exp(2j * np.pi * np.cumsum(whole_cycles(f)) / SR))


def howl(rng, n, g):
    # The low moan of the wind over the rocks: two broad resonances that rise in pitch as a gust builds and are always faintly there.
    out = np.zeros((2, n))
    for f0, depth, bw, p in ((260.0, 0.35, 70.0, -0.35), (375.0, 0.3, 55.0, 0.4)):
        f = f0 * (1 + depth * (g - 0.5)) * (1 + 0.01 * ga.plfo(rng, n, 2, -1, 1))
        x = glide_tone(rng, n, f, bw) * (0.15 + smoothstep(g / 0.9)) * ga.plfo(rng, n, 0.08, 0.4, 1.0)
        out += ga.pan2(x, p)
    return out


def whistles(rng, n, g):
    # Thin whistles across edges and crevices: narrow tones with a faint octave that only sound near the gust peaks, pitch riding the gust, each with its own slow gate so they come and go independently.
    out = np.zeros((2, n))
    for f0, depth, thr, p in ((880.0, 0.22, 0.6, -0.6), (1170.0, 0.2, 0.68, 0.5), (1560.0, 0.18, 0.76, -0.1)):
        f = f0 * (1 + depth * (g - 0.5)) * (1 + 0.005 * ga.plfo(rng, n, 5, -1, 1))
        bw = rng.uniform(10, 18)
        x = glide_tone(rng, n, f, bw) + 0.2 * glide_tone(rng, n, 2 * f, bw * 1.5)
        x *= smoothstep((g - thr) / (1 - thr)) ** 1.2 * ga.plfo(rng, n, 0.07, 0.1, 1.0, sharp=1.5)
        out += ga.pan2(x, p)
    return out


def rumble(rng, n, g):
    # Deep rumble of the biggest gusts rolling over the ridge: very low noise that only rises above the strongest part of a gust.
    hit = smoothstep((g - 0.62) / 0.38) ** 1.5
    return ga.pnoise(rng, n, -6, 25, 140, ch=2) * hit * ga.plfo(rng, n, 1.5, 0.6, 1.0)


# ---------- snow and the traveller ----------

def snow_hiss(rng, n, gs):
    # Fine snow driven against clothing and rock: a soft, top-rolled hiss that thickens with the gusts and flickers with the turbulence.
    x = ga.ffilt(ga.pnoise(rng, n, -3, ch=2), 1500, 7000, edge=1.0)
    flick = np.stack([ga.plfo(rng, n, 6, 0.5, 1.0) for _ in range(2)])
    return x * (0.1 + gs) ** 1.8 * flick


def snow_ticks(rng, n, gs, rate):
    # Single grains of snow ticking on the hood and the rocks nearby: a sparse random impulse train whose rate follows the gusts, band-limited and given a very short decay, all circular.
    density = (0.1 + gs) ** 2
    density = density / density.mean()
    hit = rng.random((2, n)) < density * rate / SR
    imp = hit * np.minimum(rng.pareto(3.0, (2, n)) + 0.3, 2.0)
    imp = ga.ffilt(imp, 1800, 7000, edge=0.6)
    t = np.arange(secs(0.003)) / SR
    k = np.exp(-t / 0.0004)
    return ga.conv_circ(imp, np.stack([k, k]))


def hood_flap(rng, n, g):
    # The edge of a hood or cloak flapping in the hardest gusts: a ragged flutter of 7 to 13 beats per second over soft cloth noise, close and nearly centred.
    rate = whole_cycles(7 + 6 * ga.plfo(rng, n, 1.2, 0.0, 1.0))
    flap = (0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(rate) / SR)) ** 2 * ga.plfo(rng, n, 15, 0.3, 1.0)
    cloth = ga.ffilt(ga.pnoise(rng, n, -3), 150, 2500, edge=1.0)
    x = cloth * flap * smoothstep((g - 0.6) / 0.4) ** 2
    return ga.pan2(x, 0.05)


# ---------- the inn's sign, far off ----------

def creak(rng, dur, rate_from, rate_mid, rate_to, freqs, decay, rough):
    # Stick-slip friction: a pulse train whose rate glides (from, mid, to), each pulse ringing a few resonances; rough adds jitter.
    n = secs(dur)
    u = np.arange(n) / n
    rate = np.interp(u, [0, 0.5, 1], [rate_from, rate_mid, rate_to]) * (1 + rough * ga.plfo(rng, n, 30, -1, 1))
    phase = np.cumsum(rate) / SR
    pulses = np.where(np.diff(np.floor(phase)) > 0)[0]
    env = np.sin(np.pi * u) ** 1.5
    klen = secs(decay * 6)
    out = np.zeros(n + klen)
    for s in pulses:
        k = damped_modes(rng, klen, freqs * rng.uniform(0.97, 1.03, len(freqs)), np.full(len(freqs), decay))
        out[s:s + klen] += k * env[s] * rng.uniform(0.6, 1.0)
    return out[:n]


def sign_swing(rng):
    # A wooden sign on a chain pushed by one gust: three or four creaks, one per half swing and alternating slightly in pitch with the direction, each followed by a small clink of the chain links, dying away.
    period = rng.uniform(1.3, 1.7)
    swings = rng.integers(3, 5) * 2
    freqs = np.array([420.0, 760.0, 1300.0]) * rng.uniform(0.9, 1.1)
    length = secs(period / 2 * swings + 1.5)
    out = np.zeros(length)
    for k in range(swings):
        a = 0.8 ** k
        at = secs(k * period / 2 + rng.uniform(-0.04, 0.04) + 0.05)
        back = k % 2
        dur = rng.uniform(0.35, 0.55)
        x = creak(rng, dur, 30 if back else 45, 60 if back else 75, 40 if back else 50, freqs * (1.1 if back else 1.0), 0.004, 0.3)
        out[at:at + len(x)] += x * a
        for c in range(rng.integers(1, 3)):
            klen = secs(0.15)
            clink = damped_modes(rng, klen, rng.uniform(1800, 4800, 4), rng.uniform(0.015, 0.05, 4), np.array([1.0, 0.6, 0.4, 0.3]))
            s = at + len(x) + secs(rng.uniform(0.0, 0.08) + 0.05 * c)
            out[s:s + klen] += clink * a * rng.uniform(0.15, 0.3)
    return out


def sign(rng, n, g):
    # Two swings per loop, each starting as a gust builds, far away on the left: thin, low-passed and mostly the echo of the pass.
    out = np.zeros((2, n))
    peaks = gust_peaks(g, 10.0, 0.6)
    times = np.sort(rng.choice(peaks, 2, replace=False)) if len(peaks) >= 2 else np.array([secs(17.0), secs(49.0)])
    for i, pk in enumerate(times):
        x = ga.ffilt(np.pad(sign_swing(rng), (0, secs(0.5))), 250, 3000, edge=0.5)
        ga.add_wrap(out, ga.event_at(safe(np.stack([x, x])), -45 - 2 * i, width=0.0, p=-0.45), pk - secs(0.6))
    return out * 0.4 + ga.conv_circ(out, ga.reverb_ir(rng, 4, 2.4, 200, 2500)) * 0.35


# ---------- the loop ----------

def layers():
    # Every layer at its mix level, before the final filter and loudness gain.
    rng = np.random.default_rng(909)
    n = secs(LOOP)
    g = gust_envelope(rng, n)
    gs = stereo_gusts(rng, n, g)
    mix = {}
    mix["wind"] = lvl(wind_bank(rng, n, gs), -26)
    mix["howl"] = lvl(howl(rng, n, g), -33)
    mix["whistles"] = lvl(whistles(rng, n, g), -35)
    mix["rumble"] = lvl(rumble(rng, n, g), -33)
    mix["snow"] = lvl(snow_hiss(rng, n, gs), -34)
    mix["ticks"] = lvl(snow_ticks(rng, n, gs, 700), -38)
    mix["hood"] = lvl(hood_flap(rng, n, g), -43)
    mix["sign"] = lvl(sign(rng, n, g), -44)
    return mix


def build():
    return ga.ffilt(sum(layers().values()), 40, 10000, edge=0.8)


def seam_check(path):
    x = ga.load(path)
    n = x.shape[1]
    step = np.abs(np.diff(x, axis=1))
    seam = np.abs(x[:, -1] - x[:, 0])
    w = secs(0.05)

    def rms_db(y):
        return 20 * np.log10(np.sqrt(np.mean(y ** 2)) + 1e-12)

    print(f"  decoded: {n} samples ({n / SR:.3f} s), expected {secs(LOOP)}")
    for c, name in enumerate(("L", "R")):
        print(f"  {name}: last {x[c, -1]:+.5f}, first {x[c, 0]:+.5f}, jump {seam[c]:.5f} (sample-to-sample median {np.median(step[c]):.5f}, p99 {np.percentile(step[c], 99):.5f}, max {step[c].max():.5f})")
    print(f"  RMS last 50 ms {rms_db(x[:, -w:]):.1f} dBFS, first 50 ms {rms_db(x[:, :w]):.1f} dBFS, whole file {rms_db(x):.1f} dBFS")


def main():
    print(f"{NAME}:")
    x = ga.normalise(build(), -24)
    ga.encode(x, NAME)
    seam_check(HERE / f"{NAME}.ogg")
    shutil.rmtree(ga.TMP, ignore_errors=True)


if __name__ == "__main__":
    main()
