#!/usr/bin/env python3
# Builds amb-sea-night.ogg: a fishing village shore at night. Slow waves rolling onto a pebble beach with the rattle of stones pulled back, low wind, water lapping against pier posts and moored boats, rare creaks of wood and rope and one distant, muffled bell buoy. No gulls, no music, no voices.
# Usage: python3 amb-sea-night.py (from any directory). Needs python3 with numpy and ffmpeg (libvorbis); no GPU, no recorded material, everything is procedural. Output: amb-sea-night.ogg next to this script, 72 s, 48 kHz stereo Vorbis q5, -24 LUFS integrated.
# It reuses the helpers of generate_ambience.py (periodic noise, periodic modulators, wrap-around events, circular reverb, loudness), so the loop is seamless by construction: every bed is periodic over the loop, every event is added modulo the loop length, reverb is a circular convolution and the wave spacing is scaled so the gap across the seam is as natural as the others.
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
LOOP = 72.0
NAME = "amb-sea-night"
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


# ---------- waves on a pebble beach ----------

def wave_envelopes(rng, n, count=8):
    # Envelopes (stereo) for each part of every wave: the low swell, the soft break, the foam washing up and the backwash dragging the pebbles. Wave gaps are random and then scaled so they fill the loop exactly; each wave breaks a little earlier on one side than on the other, so it travels across the beach.
    gaps = rng.uniform(7.0, 11.5, count)
    gaps *= (n / SR) / gaps.sum()
    starts = rng.uniform(0, 3) + np.concatenate([[0], np.cumsum(gaps)[:-1]])
    L = secs(13)
    t = np.arange(L) / SR
    env = {k: np.zeros((2, n)) for k in ("swell", "brk", "wash", "drag")}
    for s in starts:
        a = rng.uniform(0.55, 1.0)
        tb = rng.uniform(2.6, 3.6)
        lag = rng.uniform(-0.6, 0.6)
        p = rng.uniform(-0.25, 0.25)
        brk_tau = rng.uniform(0.9, 1.5)
        wash_tau = rng.uniform(1.3, 1.9)
        drag_at = tb + rng.uniform(1.7, 2.3)
        drag_tau = rng.uniform(1.4, 2.1)
        drag_a = a * rng.uniform(0.7, 1.15)

        def parts(tt):
            swell = np.where(tt < tb, np.sin(np.pi / 2 * np.clip(tt, 0, tb) / tb) ** 2, np.exp(-(tt - tb) / 4.0))
            swell = swell * (tt >= 0)
            ub = tt - (tb - 0.4)
            brk = smoothstep(ub / 0.6) * np.exp(-np.maximum(ub - 0.6, 0) / brk_tau)
            uw = tt - (tb + 0.2)
            wash = smoothstep(uw / 0.9) * np.exp(-np.maximum(uw - 0.9, 0) / wash_tau)
            ud = tt - drag_at
            drag = smoothstep(ud / 0.8) * np.exp(-np.maximum(ud - 0.8, 0) / drag_tau)
            return {"swell": swell * a, "brk": brk * a, "wash": wash * a, "drag": drag * drag_a}

        left, right = parts(t), parts(t - lag)
        gl, gr = np.cos((p + 1) * np.pi / 4), np.sin((p + 1) * np.pi / 4)
        for k in env:
            ga.add_wrap(env[k], np.stack([left[k] * gl, right[k] * gr]) * np.sqrt(2), secs(s))
    return env


def rattle(rng, density, rate, lo, hi, decay):
    # Stones knocking together as the water pulls back: a sparse random impulse train whose rate follows the backwash, band-limited and given a short decay, all circular.
    n = density.shape[1]
    hit = rng.random((2, n)) < density * rate / SR
    imp = hit * np.minimum(rng.pareto(4.0, (2, n)) + 0.5, 2.0)
    imp = ga.ffilt(imp, lo, hi, edge=0.4)
    t = np.arange(secs(decay * 6)) / SR
    k = np.exp(-t / decay)
    return ga.conv_circ(imp, np.stack([k, k]))


def waves(rng, n):
    env = wave_envelopes(rng, n)
    swell = ga.pnoise(rng, n, -4.5, 60, 320, ch=2) * env["swell"]
    brk = ga.pnoise(rng, n, -3.5, 150, 3200, ch=2) * env["brk"]
    surge = ga.reverb_bus(rng, swell + 0.5 * brk, 1.2, 0.2, 100, 3500)
    wash = ga.pnoise(rng, n, -2.5, 700, 6500, ch=2) * env["wash"]
    hiss = ga.pnoise(rng, n, -1, 2000, 8500, ch=2) * env["drag"]
    stones = rattle(rng, env["drag"], 2200, 2500, 7500, 0.0015) + 1.4 * rattle(rng, env["drag"], 260, 900, 3500, 0.0035)
    return env, {"surge": ga.event_mix(surge, -30), "wash": ga.event_mix(wash, -31.5), "hiss": ga.event_mix(hiss, -38), "stones": ga.event_mix(stones, -34)}


# ---------- water lapping at the pier and the boats ----------

def lapping(rng, n, swell_env):
    # Water slapping wooden posts (left, small hollow "blup" with a rising bubble) and boat hulls (right, lower and longer "thunk"). Slaps come alone or in quick pairs and get denser a moment after each wave swell.
    follow = np.roll(swell_env.mean(axis=0), secs(1.5))
    follow = follow / (follow.max() + 1e-12)
    density = ga.plfo(rng, n, 0.15, 0.25, 1.0) * (0.35 + 0.65 * follow)
    klen = secs(0.25)
    t = np.arange(klen) / SR
    posts = []
    for _ in range(6):
        k = damped_modes(rng, klen, rng.uniform(330, 820, 3), rng.uniform(0.012, 0.03, 3))
        f0 = rng.uniform(380, 650)
        glide = f0 * (1 + 0.9 * np.minimum(t / 0.05, 1))
        k += 0.8 * np.sin(2 * np.pi * np.cumsum(glide) / SR) * np.exp(-t / 0.022) * (1 - np.exp(-t / 0.003))
        posts.append(k / np.abs(k).max())
    hulls = []
    for _ in range(5):
        k = damped_modes(rng, klen, rng.uniform(130, 320, 3), rng.uniform(0.035, 0.075, 3))
        slap = ga.ffilt(rng.standard_normal(klen), 500, 3000) * np.exp(-t / 0.004)
        k += 0.6 * slap / (np.abs(slap).max() + 1e-12)
        hulls.append(k / np.abs(k).max())
    out = np.zeros((2, n))
    for bank, rate, p, spread in ((posts, 1.1, -0.45, 0.25), (hulls, 0.7, 0.5, 0.2)):
        mono = np.zeros(n)
        # candidates thinned by the density, so the average rate stays at rate slaps per second
        for s in rng.integers(0, n, int(rate / density.mean() * n / SR)):
            if rng.random() > density[s]:
                continue
            a = min(rng.pareto(3.0) + 0.35, 1.5)
            add_wrap1(mono, bank[rng.integers(len(bank))] * a, s)
            if rng.random() < 0.45:
                add_wrap1(mono, bank[rng.integers(len(bank))] * a * rng.uniform(0.3, 0.6), s + secs(rng.uniform(0.07, 0.18)))
        # split into two slightly different positions so it is not one point source
        side = ga.ffilt(np.roll(mono, secs(0.011)), 150, 3000)
        out += ga.pan2(mono, p - spread / 2) * 0.7 + ga.pan2(side, p + spread / 2) * 0.5
    out = ga.ffilt(out, 110, 3500)
    return ga.reverb_bus(rng, out, 0.7, 0.35, 150, 3000)


# ---------- creaks of wood and rope ----------

def creak(rng, dur, rate_from, rate_mid, rate_to, freqs, decay, rough):
    # Stick-slip friction: a pulse train whose rate glides (from, mid, to), each pulse ringing a few resonances; rough adds jitter for wood, low rough is a smoother rope squeak.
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


def creaks(rng, n):
    out = np.zeros((2, n))
    events = (
        # time, wood?, pan, LUFS
        (9.5, True, -0.5, -39),
        (27.0, False, 0.45, -41),
        (41.5, True, 0.35, -40),
        (58.0, True, -0.35, -39.5),
        (66.5, False, -0.55, -42),
    )
    for at, wood, p, lv in events:
        if wood:
            x = creak(rng, rng.uniform(0.9, 1.4), rng.uniform(22, 30), rng.uniform(45, 65), rng.uniform(28, 38), np.array([470.0, 880.0, 1450.0]) * rng.uniform(0.85, 1.15), 0.004, 0.25)
        else:
            x = creak(rng, rng.uniform(0.7, 1.0), rng.uniform(110, 140), rng.uniform(170, 210), rng.uniform(120, 150), np.array([950.0, 1800.0, 2700.0]) * rng.uniform(0.9, 1.1), 0.003, 0.08)
        x = ga.ffilt(np.pad(x, (0, secs(0.4))), 200, 4000)
        ga.add_wrap(out, ga.event_at(np.stack([x, x]), lv, width=0.0, p=p), secs(at))
    return ga.reverb_bus(rng, out, 1.0, 0.3, 200, 3500)


# ---------- distant bell buoy ----------

def bell_strike(rng, prime, length):
    # A small bronze bell: hum, prime, tierce, quint, nominal and upper partials, each split into a slowly beating pair.
    t = np.arange(length) / SR
    ratios = np.array([0.5, 1.0, 1.19, 1.5, 2.0, 2.5, 2.66, 3.0, 4.0])
    amps = np.array([0.5, 1.0, 0.75, 0.35, 0.8, 0.35, 0.3, 0.2, 0.12])
    decays = np.array([6.0, 4.5, 3.5, 2.8, 2.4, 1.6, 1.4, 1.1, 0.8])
    x = np.zeros(length)
    for r, a, d in zip(ratios, amps, decays):
        for beat in (-0.35, 0.35):
            x += a * np.sin(2 * np.pi * (prime * r + beat) * t + rng.uniform(0, 2 * np.pi)) * np.exp(-t / d)
    x += 0.4 * ga.ffilt(rng.standard_normal(length), 800, 4000) * np.exp(-t / 0.006)
    return x * (1 - np.exp(-t / 0.001))


def bell_buoy(rng, n):
    # One rocking of the buoy per loop, two clangs a moment apart, far off across the water: dull, low-passed, mostly reverb.
    prime = 410.0
    length = secs(9)
    x = np.zeros(length + secs(2))
    x[:length] += bell_strike(rng, prime, length)
    x[secs(1.8):secs(1.8) + length] += 0.55 * bell_strike(rng, prime, length)
    x = ga.ffilt(x, 250, 1400, edge=0.6)
    out = np.zeros((2, n))
    ga.add_wrap(out, ga.event_at(np.stack([x, x]), -51, width=0.0, p=0.3), secs(47.0))
    return out * 0.45 + ga.conv_circ(out, ga.reverb_ir(rng, 6, 3.2, 200, 1500)) * 0.9


# ---------- the loop ----------

def layers():
    # Every layer at its mix level, before the final filter and loudness gain.
    rng = np.random.default_rng(707)
    n = secs(LOOP)
    env, mix = waves(rng, n)
    surf = ga.pnoise(rng, n, -5, 80, 1100, ch=2) * ga.plfo(rng, n, 0.06, 0.6, 1.0)  # the rest of the coast, far away
    foam = ga.pnoise(rng, n, -2, 900, 7000, ch=2) * ga.plfo(rng, n, 0.08, 0.5, 1.0)  # faint steady hiss of foam along the shore, so the highs never drop out between waves
    wind = ga.wind(rng, n, strength=1.0)
    mix["surf"] = ga.event_mix(surf, -31)
    mix["foam"] = ga.event_mix(foam, -40)
    mix["wind"] = ga.event_mix(ga.ffilt(wind, 70, 1500), -32.5)
    mix["lapping"] = ga.event_mix(lapping(rng, n, env["swell"]), -34)
    mix["creaks"] = creaks(rng, n)
    mix["bell"] = bell_buoy(rng, n)
    return mix


def build():
    return ga.ffilt(sum(layers().values()), 45, 10000)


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
