#!/usr/bin/env python3
# Builds amb-blizzard-inn.ogg: the common room of a mountain inn during a snowstorm at night. A crackling hearth fire close by, a howling, gusting wind outside heard through log walls (muffled, with low buffeting when gusts hit the building and moaning whistles through cracks), wooden shutters rattling at the strongest gusts, rare creaks of roof beams under the snow and one faint door bang somewhere upstairs. No voices, no music, no rain. Cozy but uneasy.
# Usage: python3 amb-blizzard-inn.py (from any directory). Needs python3 with numpy and ffmpeg (libvorbis); no GPU, no recorded material, everything is procedural. Output: amb-blizzard-inn.ogg next to this script, 76 s, 48 kHz stereo Vorbis q5, -24 LUFS integrated.
# It reuses the helpers of generate_ambience.py (periodic noise, periodic modulators, wrap-around events, circular reverb, fire, loudness), so the loop is seamless by construction: every bed is periodic over the loop, the gusts are laid out like the waves of amb-sea-night.py (random gaps scaled to fill the loop, added with wrap-around), every event is added modulo the loop length, the gliding whistles have their pitch trajectory scaled to a whole number of cycles per loop and reverb is a circular convolution.
# The wind is a bank of overlapping noise bands whose weights follow one gust envelope (higher bands open up only in strong gusts, so gusts brighten as well as swell); the walls are a soft, wide low-pass on top of that. Whistles, buffeting and shutter rattles all follow the same envelope (the rattles sit on the strongest gust peaks), so the building reacts to the wind.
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
LOOP = 76.0
NAME = "amb-blizzard-inn"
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


def width(x, w):
    # Narrow (w < 1) or keep the stereo image of a stereo signal.
    mid = (x[0] + x[1]) / 2
    side = (x[0] - x[1]) / 2 * w
    return np.stack([mid + side, mid - side])


def gust_peaks(g, min_gap, thr):
    # Times (in samples) of the local maxima of a periodic envelope that stand above thr and are at least min_gap seconds apart; the search wraps around the seam.
    step = secs(0.05)
    d = g[::step]
    w = int(min_gap / 0.05)
    is_max = np.all([d >= np.roll(d, k) for k in range(-w, w + 1) if k], axis=0)
    return np.where(is_max & (d > thr))[0] * step


# ---------- the storm outside ----------

def gust_envelope(rng, n, count=9, gap=(5.5, 11.0)):
    # One mono gust envelope in [0, 1]. Individual gusts are smooth asymmetric bumps (a quick rise, a long tail) with random strength, laid out like the waves of amb-sea-night.py: random gaps scaled to fill the loop exactly and added with wrap-around, so the gap across the seam is as natural as the others. Under them a slow storm surge keeps the wind from ever going fully calm, and a little turbulence rides on top.
    gaps = rng.uniform(*gap, count)
    gaps *= (n / SR) / gaps.sum()
    starts = rng.uniform(0, 3) + np.concatenate([[0], np.cumsum(gaps)[:-1]])
    env = np.zeros(n)
    big = rng.integers(count)
    for i, s in enumerate(starts):
        a = 1.25 if i == big else rng.uniform(0.35, 0.95)
        tp = rng.uniform(1.4, 3.2)
        k = rng.uniform(2.0, 3.0)
        t = np.arange(secs(tp * 6)) / SR
        add_wrap1(env, a * (t / tp) ** k * np.exp(k * (1 - t / tp)), secs(s))
    g = (ga.plfo(rng, n, 0.03, 0.1, 0.45) + env) * ga.plfo(rng, n, 0.8, 0.8, 1.0)
    return (g - g.min()) / (g.max() - g.min())


def wind_bank(rng, n, g, floor=0.08, tilt=(0.8, 2.2)):
    # Wind as nine overlapping bands of one periodic noise, 60 Hz to 3.8 kHz, 3/4 octave apart. The band masks are raised-cosine and sum to one, so with equal weights they rebuild the plain noise with no dips at the crossovers. Each band is weighted by the gust envelope to a power that grows with frequency (tilt), so the low body is always there and the upper bands open up only in strong gusts; each band also gets its own slow flutter so the texture never sits still.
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
    # Narrow-band noise around a moving centre frequency f (array): complex periodic noise of bandwidth bw shifted up by a carrier. The trajectory is scaled to a whole number of cycles per loop, so the carrier phase meets itself at the seam.
    k = max(1, int(bw / 2 * n / SR))
    spec = np.zeros(n, complex)
    idx = np.r_[1:k + 1, n - k:n]
    spec[idx] = rng.standard_normal(2 * k) + 1j * rng.standard_normal(2 * k)
    z = np.fft.ifft(spec)
    z /= np.sqrt(np.mean(np.abs(z) ** 2)) + 1e-12
    cycles = f.sum() / SR
    f = f * (round(cycles) / cycles)
    return np.real(z * np.exp(2j * np.pi * np.cumsum(f) / SR))


def crack_whistles(rng, n, g):
    # Moaning whistles through gaps in the walls and the shutters: three narrow tones between 500 and 900 Hz (just above the muffled wind body) whose pitch rises a little with the gust and that only sound when the gust is strong, each with its own slow gate so they do not all come in together.
    out = np.zeros((2, n))
    for f0, depth, thr, p in ((520.0, 0.16, 0.45, -0.5), (690.0, 0.12, 0.55, -0.2), (870.0, 0.10, 0.62, 0.35)):
        f = f0 * (1 + depth * (g - 0.5)) * (1 + 0.006 * ga.plfo(rng, n, 4, -1, 1))
        x = glide_tone(rng, n, f, rng.uniform(9, 16))
        x *= smoothstep((g - thr) / (1 - thr)) ** 1.3 * ga.plfo(rng, n, 0.06, 0.15, 1.0, sharp=1.5)
        out += ga.pan2(x, p)
    return out


def storm_outside(rng, n, g):
    # The wind as heard indoors: the bank through a soft, wide low-pass (log walls), a little of the mids leaking through the cracks, and low pressure buffeting when a strong gust hits the building.
    w = wind_bank(rng, n, g)
    muffled = ga.ffilt(w, 45, 450, edge=2.0) + 0.2 * ga.ffilt(w, 450, 2500, edge=1.0)
    hit = smoothstep((g - 0.55) / 0.45) ** 2 * ga.plfo(rng, n, 2.5, 0.2, 1.0, sharp=2.0)
    buffet = ga.pnoise(rng, n, -6, 25, 110, ch=2) * hit
    walls = width(muffled, 0.55) + 0.5 * width(buffet, 0.3)
    return ga.reverb_bus(rng, walls, 0.6, 0.08, 80, 1500)


# ---------- the shutters ----------

def knock_bank(rng, count, low):
    # Wooden knocks of a loose shutter against its frame: a few board resonances and a short click.
    klen = secs(0.09)
    t = np.arange(klen) / SR
    bank = []
    for _ in range(count):
        base = np.array([120.0, 260.0, 560.0, 1150.0]) if low else np.array([190.0, 420.0, 880.0, 1800.0])
        k = damped_modes(rng, klen, base * rng.uniform(0.85, 1.2, 4), rng.uniform(0.006, 0.022, 4), np.array([1.0, 0.8, 0.5, 0.3]))
        click = ga.ffilt(rng.standard_normal(klen), 900, 5000) * np.exp(-t / 0.0012)
        k += 0.5 * click / (np.abs(click).max() + 1e-12)
        bank.append(k / np.abs(k).max())
    return bank


def shutter_rattle(rng, dur, bank, slam):
    # A burst of irregular knocks that swells and fades with the gust; a slam adds one heavier knock near the top of the gust.
    n = secs(dur + 0.3)
    out = np.zeros(n)
    t = rng.uniform(0, 0.05)
    while t < dur:
        u = t / dur
        env = np.sin(np.pi * u) ** 0.8
        a = env * min(rng.pareto(3.0) + 0.4, 1.4)
        add_wrap1(out, bank[rng.integers(len(bank))] * a, secs(t))
        if rng.random() < 0.3:
            add_wrap1(out, bank[rng.integers(len(bank))] * a * rng.uniform(0.3, 0.6), secs(t + rng.uniform(0.012, 0.03)))
        t += rng.uniform(0.05, 0.17) * (1.6 - 0.8 * env)
    if slam:
        s = secs(dur * rng.uniform(0.4, 0.6))
        add_wrap1(out, bank[rng.integers(len(bank))] * 2.2, s)
    return out


def shutters(rng, n, g):
    # Rattles start a moment before the strongest gust peaks; the window wall is on the left, a second, farther shutter on the right.
    out = np.zeros((2, n))
    near, far = knock_bank(rng, 6, False), knock_bank(rng, 5, True)
    peaks = gust_peaks(g, 6.0, 0.58)
    if len(peaks) > 5:
        peaks = np.sort(rng.choice(peaks, 5, replace=False))
    for i, pk in enumerate(peaks):
        dur = rng.uniform(1.0, 2.2)
        farther = i % 3 == 2
        x = shutter_rattle(rng, dur, far if farther else near, slam=g[pk] > 0.85)
        x = ga.ffilt(np.pad(x, (0, secs(0.3))), 100, 4500)
        lv = -38.5 if farther else -35.5
        lv += 2.0 * (g[pk] - 0.8)
        ev = ga.event_at(safe(np.stack([x, x])), lv, width=0.0, p=0.45 if farther else -0.55)
        ga.add_wrap(out, ev, pk - secs(dur * 0.45))
    return lvl(ga.reverb_bus(rng, out, 0.6, 0.25, 150, 4000), -35)


# ---------- roof beams and the house ----------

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


def beams(rng, n):
    # Slow, low groans of heavy roof beams settling under the snow, overhead and slightly off centre.
    out = np.zeros((2, n))
    for at, p, lv in ((13.5, 0.2, -40), (39.0, -0.25, -42.5), (62.5, 0.1, -41)):
        x = creak(rng, rng.uniform(1.6, 2.6), rng.uniform(9, 14), rng.uniform(24, 34), rng.uniform(12, 18), np.array([150.0, 290.0, 510.0, 880.0]) * rng.uniform(0.85, 1.15), 0.007, 0.35)
        x = ga.ffilt(np.pad(x, (0, secs(0.5))), 90, 2500)
        ga.add_wrap(out, ga.event_at(safe(np.stack([x, x])), lv, width=0.0, p=p), secs(at))
    return lvl(ga.reverb_bus(rng, out, 0.9, 0.3, 120, 2500), -40.5)


def door_bang(rng, n):
    # One door slammed by the draught somewhere upstairs: a dull thud and its latch, heard through the floor, mostly reverb.
    length = secs(1.0)
    t = np.arange(length) / SR
    thud = damped_modes(rng, length, np.array([62.0, 96.0, 150.0, 235.0]), np.array([0.13, 0.09, 0.06, 0.04]), np.array([1.0, 0.9, 0.6, 0.35]))
    thud += 0.6 * ga.ffilt(rng.standard_normal(length), 80, 700) * np.exp(-t / 0.015)
    latch = np.zeros(length)
    latch[secs(0.09):] = damped_modes(rng, length - secs(0.09), np.array([950.0, 1600.0, 2500.0]), np.array([0.012, 0.009, 0.006]))[:length - secs(0.09)] * 0.25
    x = ga.ffilt(np.pad(thud / np.abs(thud).max() + latch, (0, secs(0.5))), 50, 900, edge=0.6)
    out = np.zeros((2, n))
    ga.add_wrap(out, ga.event_at(safe(np.stack([x, x])), -48, width=0.0, p=-0.3), secs(50.5))
    return lvl(out * 0.5 + ga.conv_circ(out, ga.reverb_ir(rng, 3, 1.4, 80, 900)) * 0.4, -47)


# ---------- the hearth ----------

def log_settle(rng, n):
    # A burnt log slumping in the grate once per loop: a soft wooden thud followed by a short flurry of crackles.
    length = secs(1.2)
    t = np.arange(length) / SR
    x = damped_modes(rng, length, np.array([85.0, 140.0, 230.0, 410.0]), np.array([0.05, 0.04, 0.03, 0.02]))
    x += 0.4 * ga.ffilt(rng.standard_normal(length), 150, 1200) * np.exp(-t / 0.03)
    x /= np.abs(x).max()
    grains = ga.grains(rng, 24, secs(0.006), 1200, 8000)
    tg = np.arange(grains.shape[1]) / SR
    for s in np.sort(rng.uniform(0.03, 0.6, 22)):
        g = grains[rng.integers(24)] * np.exp(-tg / rng.uniform(0.0006, 0.002))
        add_wrap1(x, g * rng.uniform(0.2, 0.9) * np.exp(-s / 0.25), secs(s))
    out = np.zeros((2, n))
    ga.add_wrap(out, ga.event_at(safe(np.stack([x, x])), -36, width=0.0, p=0.25), secs(27.0))
    return out


def snaps(rng, n, rate):
    # Wood snapping in the heat: rarer, fuller crackles than the fire() ones (500 Hz to 4.5 kHz, a few ms long), alone or in short bursts, denser in some stretches than others. The layer is levelled by its peak, not by loudness, because it is sparse and spiky.
    out = np.zeros((2, n))
    density = ga.plfo(rng, n, 0.12, 0.1, 1.0, sharp=2.0)
    bank = ga.grains(rng, 48, secs(0.03), 500, 4500)
    t = np.arange(bank.shape[1]) / SR
    count = int(rate * n / SR / density.mean())
    cand = rng.integers(0, n, count)
    for s in cand[rng.random(count) < density[cand]]:
        a = min(rng.pareto(3.0) + 0.3, 1.2)
        p = rng.uniform(0.0, 0.45)
        for k in range(rng.integers(1, 4)):
            g = bank[rng.integers(48)] * np.exp(-t / rng.uniform(0.0015, 0.005))
            ga.add_wrap(out, ga.pan2(g * a * rng.uniform(0.4, 1.0), p), s + secs(rng.uniform(0.006, 0.03)) * k)
    return out


def sizzle(rng, n):
    # Sap boiling out of a damp log: a thin, wavering hiss around 2.5 kHz that swells for a few seconds, twice per loop.
    out = np.zeros((2, n))
    for at in (8.0, 45.0):
        dur = rng.uniform(2.5, 4.0)
        length = secs(dur)
        u = np.arange(length) / length
        f0 = rng.uniform(2200, 3000)
        x = ga.ffilt(rng.standard_normal(length), f0 * 0.93, f0 * 1.07, edge=0.1)
        x *= np.sin(np.pi * u) ** 2 * ga.plfo(rng, length, 12, 0.3, 1.0)
        ga.add_wrap(out, ga.pan2(x, 0.3), secs(at))
    return out


def hearth(rng, n):
    # The fire() of generate_ambience.py with its low roar tamed and its top softened, plus the soft breathing of the flames, wood snaps, sap sizzle and one log settling: close, slightly right of centre.
    base = ga.fire(rng, n)
    base = ga.ffilt(base, 250, 6500, edge=1.0) + 0.2 * ga.ffilt(base, None, 250, edge=1.0)
    licks = ga.ffilt(ga.pnoise(rng, n, -3, ch=2), 200, 3500, edge=1.5) * ga.plfo(rng, n, 4.0, 0.0, 1.0, sharp=2.0) * ga.plfo(rng, n, 0.15, 0.3, 1.0)
    f = lvl(base, -29.5) + lvl(width(licks, 0.4), -33) + safe(snaps(rng, n, 1.6)) * 2 * ga.db(-15) + lvl(sizzle(rng, n), -46) + log_settle(rng, n)
    f = ga.reverb_bus(rng, f, 0.5, 0.15, 200, 6000)
    return lvl(f, -27.5) * np.array([[0.85], [1.1]])


# ---------- the loop ----------

def layers():
    # Every layer at its mix level, before the final filter and loudness gain.
    rng = np.random.default_rng(808)
    n = secs(LOOP)
    g = gust_envelope(rng, n)
    mix = {}
    mix["fire"] = hearth(rng, n)
    mix["storm"] = lvl(storm_outside(rng, n, g), -30)
    mix["whistles"] = lvl(ga.reverb_bus(rng, crack_whistles(rng, n, g), 0.6, 0.15, 300, 2500), -36)
    mix["shutters"] = shutters(rng, n, g)
    mix["beams"] = beams(rng, n)
    mix["door"] = door_bang(rng, n)
    return mix


def build():
    return ga.ffilt(sum(layers().values()), 45, 10000, edge=0.8)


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
