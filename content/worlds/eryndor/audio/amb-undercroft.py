#!/usr/bin/env python3
# Builds amb-undercroft.ogg: the ancient stone corridors under the village well, older than the village itself. Close, airless silence, a slow organic pulse far away (the Heart of the Weave), something breathing behind the wall, sparse water drips in the stone, a faint glassy hum that swells and fades, rare breathy whispers that never become words, a little grit trickling from the walls and one far creak of the well chain above. Dread without jump scares; it sits quietly under narration. No music, no voices.
# Usage: python3 amb-undercroft.py (from any directory). Needs python3 with numpy and ffmpeg (libvorbis); no GPU, no recorded material, everything is procedural. Output: amb-undercroft.ogg next to this script, 74 s, 48 kHz stereo Vorbis q5, -24 LUFS integrated, true peak kept below -6 dBTP.
# It reuses the helpers of generate_ambience.py (periodic noise, periodic modulators, wrap-around events, circular reverb, loudness), so the loop is seamless by construction: every bed is periodic over the loop, the heartbeats and breaths are laid out like the waves of amb-sea-night.py (random gaps scaled to fill the loop, added with wrap-around), every event is added modulo the loop length, the hum partials sit on whole-loop harmonics and reverb is a circular convolution.
# Loudness: one static gain to -24 LUFS (measured with ffmpeg ebur128), the same as the other amb-* loops. After encoding the script decodes the OGG and prints a seam check: last vs first sample, the level of the last and first 50 ms, the DC offset and a self-concatenated check (high-band level around the junction of two copies played back to back vs the rest of the file).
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
LOOP = 74.0
NAME = "amb-undercroft"
TP_CEILING = -6.5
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


def spaced_starts(rng, n, count, gap):
    # Start times (s) of count events with random gaps scaled to fill the loop exactly, so the gap across the seam is as natural as the others.
    gaps = rng.uniform(*gap, count)
    gaps *= (n / SR) / gaps.sum()
    return rng.uniform(0, 2) + np.concatenate([[0], np.cumsum(gaps)[:-1]])


def loop_freq(f):
    # Round a frequency to the nearest whole-loop harmonic, so a steady sine meets itself at the seam.
    return round(f * LOOP) / LOOP


def cave_ir(rng, rt60=3.2, lo=220, hi=4500):
    # The stone corridors: a long, dark, fairly dense reverb.
    return ga.reverb_ir(rng, min(rt60 * 1.4, 6), rt60, lo, hi, predelay=0.02)


# ---------- the room itself ----------

def room_tone(rng, n):
    # Very low, close room tone: a brown rumble that slowly breathes in level, two faint room modes of the narrow stone corridor and a thin, almost inaudible layer of air.
    rumble = ga.pnoise(rng, n, -6, 30, 140, ch=2) * ga.plfo(rng, n, 0.04, 0.7, 1.0)
    modes = sum(ga.pnoise(rng, n, 0, f * 0.97, f * 1.03, ch=2) * ga.plfo(rng, n, 0.05, 0.3, 1.0) for f in (73.0, 118.0))
    air = ga.pnoise(rng, n, -4.5, 160, 6000, ch=2) * ga.plfo(rng, n, 0.06, 0.6, 1.0)
    return lvl(width(rumble, 0.6), -35) + lvl(width(modes, 0.5), -41) + lvl(air, -46)


# ---------- the Heart of the Weave ----------

def beat(rng, length, f_start, f_end):
    # One soft organic thump: a sub-bass sine that sags in pitch, with a slow 15 ms attack, plus a muffled low noise thud.
    t = np.arange(length) / SR
    f = f_end + (f_start - f_end) * np.exp(-t / 0.07)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * (1 - np.exp(-t / 0.015)) * np.exp(-t / rng.uniform(0.18, 0.26))
    thud = ga.ffilt(rng.standard_normal(length), 45, 220, edge=0.8) * (1 - np.exp(-t / 0.006)) * np.exp(-t / rng.uniform(0.045, 0.07))
    thud /= np.abs(thud).max() + 1e-12
    return sub + 0.9 * thud


def heartbeat(rng, n):
    # A slow pulse far away and deep inside the stone: one beat every 4 to 6 s (irregular), sometimes doubled like a heart, its strength drifting over the loop. Heard through rock, so only the lows survive; a short low-only reverb gives it a body.
    out = np.zeros(n)
    length = secs(1.4)
    drift = ga.plfo(rng, n, 0.03, 0.55, 1.0)
    for s in spaced_starts(rng, n, 15, (4.0, 6.0)):
        s0 = secs(s)
        a = drift[s0 % n] * rng.uniform(0.7, 1.0)
        f0, f1 = rng.uniform(52, 60), rng.uniform(33, 38)
        add_wrap1(out, a * beat(rng, length, f0, f1), s0)
        if rng.random() < 0.4:
            add_wrap1(out, a * rng.uniform(0.45, 0.7) * beat(rng, length, f0 * 0.95, f1 * 0.97), s0 + secs(rng.uniform(0.3, 0.42)))
    out = ga.ffilt(out, 28, 260, edge=1.0)
    x = width(ga.pan2(out, 0.1), 0.2)
    return ga.reverb_bus(rng, x, 1.3, 0.35, 30, 400)


def breathing(rng, n):
    # Something breathing behind the left wall: a slow inhale (higher noise band) and a longer exhale (lower band), heard through stone as a soft low swell. It comes and goes over the loop, never steady enough to become a rhythm you notice.
    inhale, exhale = np.zeros(n), np.zeros(n)
    for s in spaced_starts(rng, n, 9, (6.5, 9.5)):
        a = rng.uniform(0.6, 1.0)
        ti, pause, te = rng.uniform(1.8, 2.6), rng.uniform(0.3, 0.8), rng.uniform(2.6, 3.6)
        u = np.arange(secs(ti)) / secs(ti)
        add_wrap1(inhale, a * np.sin(np.pi * u) ** 2, secs(s))
        t = np.arange(secs(te)) / SR
        ex = smoothstep(t / 0.5) * np.exp(-t / (te / 3.5))
        add_wrap1(exhale, a * rng.uniform(0.8, 1.1) * ex, secs(s + ti + pause))
    x = ga.pnoise(rng, n, -2, 300, 1100, ch=2) * inhale + ga.pnoise(rng, n, -3, 150, 700, ch=2) * exhale * 1.2
    x *= ga.plfo(rng, n, 0.03, 0.0, 1.0, sharp=1.5) * ga.plfo(rng, n, 2.0, 0.8, 1.0)
    x = ga.ffilt(x, 90, 550, edge=1.2)
    x = width(x, 0.3) * np.array([[1.25], [0.7]])
    return ga.reverb_bus(rng, x, 0.8, 0.3, 90, 700)


def hum(rng, n):
    # The machine: a faint, high, glassy hum like a rubbed glass bowl, four partials each split into a slowly beating pair (all on whole-loop harmonics). It swells and fades a couple of times per loop, each partial with its own slight lag and shimmer, spread across the stereo field.
    f0 = 1174.0
    swell = ga.plfo(rng, n, 0.025, 0.0, 1.0, sharp=2.5)
    out = np.zeros((2, n))
    t = np.arange(n) / SR
    for r, a, p in ((1.0, 1.0, -0.3), (1.5, 0.45, 0.4), (2.004, 0.35, -0.5), (2.753, 0.18, 0.55)):
        x = np.zeros(n)
        for beat_hz in (-rng.uniform(0.15, 0.4), rng.uniform(0.15, 0.4)):
            x += np.sin(2 * np.pi * loop_freq(f0 * r + beat_hz) * t + rng.uniform(0, 2 * np.pi))
        own = np.roll(swell, secs(rng.uniform(-2.5, 2.5))) * ga.plfo(rng, n, 0.4, 0.6, 1.0)
        out += ga.pan2(x * a * own, p)
    return ga.reverb_bus(rng, out, 2.5, 0.6, 400, 6000)


# ---------- water ----------

def drip(rng, f0, length):
    # A water drop into a shallow pool: the bubble ringing with a quick upward pitch glide, plus a tiny impact click.
    t = np.arange(length) / SR
    f = f0 * (1 + rng.uniform(0.35, 0.8) * (1 - np.exp(-t / rng.uniform(0.006, 0.014))))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / rng.uniform(0.01, 0.028)) * (1 - np.exp(-t / 0.0008))
    click = ga.ffilt(rng.standard_normal(length), 2500, 9000) * np.exp(-t / 0.0005)
    x += 0.25 * click / (np.abs(click).max() + 1e-12)
    return x / np.abs(x).max()


def drips(rng, n):
    # Three dripping spots that each fall silent for long stretches (one near on the right, one farther left, one deep in the corridor) and a handful of lone drops anywhere. Near drops are fairly dry, far ones are dull and mostly cave reverb.
    near, far = np.zeros((2, n)), np.zeros((2, n))
    length = secs(0.15)
    spots = (
        # base pitch, mean interval s, pan, far?, amplitude
        (1900.0, 3.7, 0.45, False, 0.8),
        (1250.0, 5.3, -0.55, True, 1.0),
        (2650.0, 8.2, 0.1, True, 0.7),
    )
    for f0, every, p, is_far, amp in spots:
        gate = ga.plfo(rng, n, 0.03, 0.0, 1.0, sharp=1.3)
        count = int(round(LOOP / every))
        for k in range(count):
            s = secs((k + rng.uniform(-0.15, 0.15)) * LOOP / count) % n
            if rng.random() > gate[s]:
                continue
            x = drip(rng, f0 * rng.uniform(0.94, 1.06), length) * amp * rng.uniform(0.6, 1.0)
            ga.add_wrap(far if is_far else near, ga.pan2(x, p + rng.uniform(-0.05, 0.05)), s)
    for _ in range(7):
        is_far = rng.random() < 0.6
        x = drip(rng, rng.uniform(900, 3400), length) * rng.uniform(0.5, 0.9)
        ga.add_wrap(far if is_far else near, ga.pan2(x, rng.uniform(-0.8, 0.8)), rng.integers(n))
    ir = cave_ir(rng)
    far = ga.ffilt(far, 300, 2200, edge=0.6)
    return near + 0.3 * ga.conv_circ(near, ir) + 0.25 * far + 0.9 * ga.conv_circ(far, ir)


# ---------- whispers ----------

VOWELS = np.array([(800, 1200, 2500), (450, 1900, 2550), (300, 2300, 3000), (500, 850, 2500), (330, 800, 2300), (650, 1700, 2600)], float)


def whisper(rng, dur):
    # A breathy murmur that never becomes words: overlapping noise syllables, each through random vowel formants (or a soft hiss), with no pitch at all and a random rhythm, under one swelling envelope.
    out = np.zeros(secs(dur + 0.6))
    t0 = rng.uniform(0, 0.05)
    while t0 < dur:
        sl = rng.uniform(0.12, 0.32)
        L = secs(sl)
        noise = rng.standard_normal(L * 3)
        if rng.random() < 0.2:
            x = ga.ffilt(noise, 2800, 7000)
        else:
            F = VOWELS[rng.integers(len(VOWELS))] * rng.uniform(0.92, 1.1)
            x = sum(w * ga.ffilt(noise, f * 0.9, f * 1.1, edge=0.2) for f, w in zip(F, (1.0, 0.7, 0.4)))
            x += 0.3 * ga.ffilt(noise, 2500, 6500)
        x = x[L:2 * L] * np.hanning(L)
        x /= np.sqrt(np.mean(x ** 2)) + 1e-12
        add_wrap1(out, x * rng.uniform(0.4, 1.0), secs(t0))
        t0 += sl * rng.uniform(0.55, 0.8) + (rng.uniform(0.05, 0.25) if rng.random() < 0.25 else 0)
    u = np.arange(len(out)) / secs(dur)
    return out * np.sin(np.pi * np.clip(u, 0, 1)) ** 0.8


def whispers(rng, n):
    # Three rare bursts far down the corridors, very quiet and mostly reverb; the second has a fainter voice answering from the other side.
    out = np.zeros((2, n))
    for at, p, dur in ((17.0, -0.7, 2.2), (44.5, 0.6, 1.8), (62.0, -0.25, 2.6)):
        x = whisper(rng, dur)
        ga.add_wrap(out, ga.pan2(x, p), secs(at))
        if at == 44.5:
            y = whisper(rng, 1.4) * 0.55
            ga.add_wrap(out, ga.pan2(y, -0.65), secs(at + 1.1))
    out = ga.ffilt(out, 300, 5000)
    return 0.4 * out + 1.1 * ga.conv_circ(out, cave_ir(rng, 3.5, 300, 4000))


# ---------- stone, grit and the well chain ----------

def trickle(rng, dur):
    # Grit trickling from a crack: a quick spray of tiny grains that thins out, then two or three small pebbles landing.
    out = np.zeros(secs(dur + 0.5))
    bank = ga.grains(rng, 32, secs(0.004), 1500, 7000)
    tg = np.arange(bank.shape[1]) / SR
    count = int(55 * dur)
    for tt in np.sort(rng.random(count) ** 1.8 * dur):
        a = min(rng.pareto(3.0) + 0.3, 1.2) * (1 - 0.7 * tt / dur)
        g = bank[rng.integers(32)] * np.exp(-tg / rng.uniform(0.0006, 0.002))
        add_wrap1(out, g * a * 0.5, secs(tt))
    klen = secs(0.06)
    for k in range(rng.integers(2, 4)):
        peb = damped_modes(rng, klen, rng.uniform(1200, 3500, 3), rng.uniform(0.003, 0.008, 3))
        add_wrap1(out, peb / np.abs(peb).max() * rng.uniform(0.4, 0.8), secs(dur * rng.uniform(0.6, 1.0) + 0.08 * k))
    return out


def grit(rng, n):
    out = np.zeros((2, n))
    for at, p, dur, gain in ((30.5, 0.5, 1.4, 1.0), (57.0, -0.6, 0.9, 0.6)):
        ga.add_wrap(out, ga.pan2(trickle(rng, dur) * gain, p), secs(at))
    out = ga.ffilt(out, 500, 7000)
    return out + 0.6 * ga.conv_circ(out, cave_ir(rng))


def well_chain(rng, n):
    # Far above, the well chain shifts once: a slow metallic grinding of links (stick-slip pulses ringing inharmonic partials) and two faint clinks, coming down the shaft dull and mostly reverb.
    dur = 2.2
    m = secs(dur)
    u = np.arange(m) / m
    rate = np.interp(u, [0, 0.5, 1], [5.0, 11.0, 7.0]) * (1 + 0.15 * ga.plfo(rng, m, 30, -1, 1))
    pulses = np.where(np.diff(np.floor(np.cumsum(rate) / SR)) > 0)[0]
    env = np.sin(np.pi * u) ** 1.5
    metal = np.array([740.0, 1630.0, 2480.0, 3610.0]) * rng.uniform(0.9, 1.1)
    klen = secs(0.2)
    x = np.zeros(m + secs(1.5))
    for s in pulses:
        k = damped_modes(rng, klen, metal * rng.uniform(0.98, 1.02, 4), np.array([0.04, 0.03, 0.02, 0.015]))
        x[s:s + klen] += k * env[s] * rng.uniform(0.5, 1.0)
    clen = secs(0.6)
    for at, a in ((dur + 0.15, 0.7), (dur + 0.55, 0.4)):
        c = damped_modes(rng, clen, np.array([2100.0, 3350.0, 4900.0]) * rng.uniform(0.95, 1.05), np.array([0.09, 0.06, 0.04]))
        x[secs(at):secs(at) + clen] += c * a * np.abs(x).max() / np.abs(c).max()
    x = ga.ffilt(x, 350, 2800, edge=0.6)
    out = np.zeros((2, n))
    ga.add_wrap(out, width(ga.pan2(x, 0.05), 0.3), secs(38.5))
    return 0.15 * out + 0.9 * ga.conv_circ(out, ga.reverb_ir(rng, 5.5, 4.0, 300, 2500, predelay=0.05))


# ---------- the loop ----------

def layers():
    # Every layer at its mix level, before the final filter and loudness gain.
    rng = np.random.default_rng(1212)
    n = secs(LOOP)
    mix = {}
    mix["room"] = room_tone(rng, n)
    mix["heart"] = lvl(heartbeat(rng, n), -35)
    mix["breath"] = lvl(breathing(rng, n), -41)
    mix["hum"] = lvl(hum(rng, n), -39)
    mix["drips"] = lvl(drips(rng, n), -36)
    mix["whispers"] = lvl(whispers(rng, n), -45)
    mix["grit"] = lvl(grit(rng, n), -46)
    mix["chain"] = lvl(well_chain(rng, n), -49)
    return mix


def build():
    return ga.ffilt(sum(layers().values()), 28, 9500, edge=0.5)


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
    print(f"  DC offset L {x[0].mean():+.6f}, R {x[1].mean():+.6f}")
    # Self-concatenated: two copies back to back, taken through a plain first-order difference (a gentle high-pass that makes clicks stand out; not circular, so the junction is judged as a listener would hear it), RMS in 10 ms windows; a click would make the junction window stand out from the rest.
    xx = np.concatenate([x, x], axis=1)
    hp = np.diff(xx, axis=1).mean(axis=0)
    win = secs(0.01)
    rms = 20 * np.log10(np.sqrt(np.mean(hp[:len(hp) // win * win].reshape(-1, win) ** 2, axis=1)) + 1e-12)
    j = n // win
    around = rms[j - 1:j + 2].max()
    print(f"  self-concatenated: high band around the junction {around:.1f} dB, file median {np.median(rms):.1f} dB, p99 {np.percentile(rms, 99):.1f} dB, max {rms.max():.1f} dB")


def main():
    print(f"{NAME}:")
    x = ga.normalise(build(), -24, tp_ceiling=TP_CEILING)
    ga.encode(x, NAME)
    seam_check(HERE / f"{NAME}.ogg")
    shutil.rmtree(ga.TMP, ignore_errors=True)


if __name__ == "__main__":
    main()
