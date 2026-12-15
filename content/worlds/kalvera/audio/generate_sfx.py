#!/usr/bin/env python3
# Builds the procedural one-shot SFX of the Kalvera pack: the dice roll and the miss swish (event SFX) and the eight narration cues sfx-ring, sfx-door, sfx-gunshot, sfx-siren, sfx-drone, sfx-elevator, sfx-reload and sfx-glitch. All synthesised with numpy (no recordings, no GPU).
# Usage: python3 generate_sfx.py [only ...] (from any directory), e.g. "python3 generate_sfx.py sfx-gunshot". Needs python3 with numpy and ffmpeg (libvorbis). Output: <id>.ogg next to this script, 48 kHz stereo Vorbis q5.
# Every cue is finished like sa3_cues.py's finish() (leading and trailing silence off, a short fade at the end) and brought to its loudness with one static gain (about -18 LUFS, dice -19, miss -20) under a -1.5 dBTP true-peak ceiling. sa3_cues.py can later replace the eight cues with Stable Audio 3 takes.
# The random generator is seeded per sound, so every run gives the same files.
import sys

sys.dont_write_bytecode = True  # do not leave __pycache__ next to the assets

import numpy as np  # noqa: E402

from dsp import (SR, band_mask, cleanup, conv_lin, damped_modes, encode, finish_oneshot, grains, lfilt, normalise, normalise_limited, pan2, peak_eq, reverb_ir, secs, smoothstep, width)  # noqa: E402
import sources as src  # noqa: E402


def t_axis(m):
    return np.arange(m) / SR


def place(buf, x, at):
    # Add a stereo event into a one-shot buffer at a time in seconds, cut at the end.
    s = secs(at)
    m = min(x.shape[1], buf.shape[1] - s)
    if m > 0:
        buf[:, s:s + m] += x[:, :m]


def room(rng, x, rt60, wet, lo=150, hi=6000, predelay=0.01):
    # Linear reverb for a one-shot: the tail runs on after the dry sound instead of wrapping.
    ir = reverb_ir(rng, min(rt60 * 1.5, 6), rt60, lo, hi, predelay)
    return np.pad(x, ((0, 0), (0, ir.shape[1]))) + wet * conv_lin(x, ir)


def moving(mono, pan_curve):
    a = (np.clip(pan_curve, -1, 1) + 1) * np.pi / 4
    return np.stack([mono * np.cos(a), mono * np.sin(a)])


def varlp(x, prox, lo_hz, hi_hz, steps=6):
    # A low-pass that opens as the source comes close: a crossfade between a few fixed low-pass versions, weighted by prox in [0, 1].
    cut = np.geomspace(lo_hz, hi_hz, steps)
    bank = [lfilt(x, None, c) for c in cut]
    pos = np.clip(prox, 0, 1) * (steps - 1)
    out = np.zeros_like(x)
    for k in range(steps):
        w = np.clip(1 - np.abs(pos - k), 0, 1)
        out += bank[k] * w
    return out


# ---------- event SFX ----------

def sfx_dice():
    # Two dice tumbling on a table, each bounce a dry plastic click with a faint digital blip at a pentatonic pitch, and a soft neon ping with an echo when they settle.
    rng = np.random.default_rng(8101)
    m = secs(1.4)
    out = np.zeros((2, m))
    blips = (1046.5, 1174.7, 1396.9, 1568.0, 1760.0)
    end = 0.0
    for die, p in ((0, -0.25), (1, 0.3)):
        at = 0.02 + 0.04 * die
        gap = rng.uniform(0.13, 0.16)
        amp = 1.0
        while gap > 0.03 and at < 0.75:
            L = secs(0.05)
            click = damped_modes(rng, L, rng.uniform(1800, 5200, 3), rng.uniform(0.002, 0.006, 3), attack=0.0002)
            click = click / (np.abs(click).max() + 1e-12) + 0.5 * grains(rng, 1, L, 2000, 9000)[0] * np.exp(-t_axis(L) / 0.002)
            tt = t_axis(secs(0.04))
            blip = np.sin(2 * np.pi * blips[rng.integers(len(blips))] * tt) * np.exp(-tt / 0.012) * 0.25
            ev = np.zeros(L)
            ev[:len(blip)] += blip
            ev += click
            place(out, pan2(ev * amp * rng.uniform(0.8, 1.0), p + rng.uniform(-0.1, 0.1)), at)
            end = max(end, at)
            at += gap
            gap *= rng.uniform(0.74, 0.82)
            amp *= 0.86
    tt = t_axis(secs(0.5))
    ping = (np.sin(2 * np.pi * 1760.0 * tt) + 0.4 * np.sin(2 * np.pi * 2637.0 * tt)) * np.exp(-tt / 0.12) * smoothstep(tt / 0.003) * 0.3
    for k, (d, g) in enumerate(((0.0, 1.0), (0.16, 0.45), (0.32, 0.2))):
        place(out, pan2(ping * g, 0.4 * (-1) ** k), end + 0.07 + d)
    out = lfilt(out, 120, 12000)
    return room(rng, out, 0.35, 0.2, 300, 8000)


def sfx_miss():
    # A blow or a round cutting empty air: noise swept up and down through a band-pass, panned from left to right, with a faint falling electric zip under it.
    rng = np.random.default_rng(8102)
    m = secs(0.7)
    noise = rng.standard_normal((2, m))
    frame, hop = 1024, 256
    win = np.hanning(frame)
    sweep = np.zeros((2, m + frame))
    for s in range(0, m - frame, hop):
        tc = s / SR
        fc = 400 + 2200 * np.exp(-((tc - 0.2) / 0.12) ** 2)
        mask = band_mask(frame, fc / 1.7, fc * 1.7, edge=0.6)
        sweep[:, s:s + frame] += np.fft.irfft(np.fft.rfft(noise[:, s:s + frame] * win, axis=1) * mask, n=frame, axis=1)
    sweep = sweep[:, :m]
    t = t_axis(m)
    env = np.where(t < 0.2, (t / 0.2) ** 2, np.exp(-(t - 0.2) / 0.09))
    pan = -0.6 + 1.2 * t / t[-1]
    mono = (sweep[0] + sweep[1]) / 2 * env
    mono /= np.abs(mono).max() + 1e-12
    zip_ = np.sin(2 * np.pi * np.cumsum(1400 * (300 / 1400) ** (t / 0.35)) / SR) * smoothstep(t / 0.05) * np.exp(-t / 0.12) * 0.12
    return moving(mono + zip_, pan) + width(np.stack([sweep[0], sweep[1]]) * env / (np.abs(sweep).max() + 1e-12), 0.3) * 0.3


# ---------- narration cues ----------

def sfx_ring():
    # An intercom buzzing in a capsule tower: a cheap two-tone electronic trill, three bursts, through a small tinny speaker in a narrow corridor.
    rng = np.random.default_rng(8201)
    burst, pause = 0.9, 0.45
    m = secs(3 * burst + 2 * pause + 0.2)
    t = t_axis(m)
    trill = (np.sin(2 * np.pi * 17.0 * t) > 0).astype(float)
    trill = np.convolve(trill, np.ones(secs(0.002)) / secs(0.002), mode="same")
    f = 1040 + 260 * trill
    ph = 2 * np.pi * np.cumsum(f) / SR
    tone = np.sign(np.sin(ph)) * 0.6 + np.sin(ph) * 0.4
    gate = np.zeros(m)
    for k in range(3):
        a = secs(k * (burst + pause))
        u = t_axis(secs(burst))
        gate[a:a + len(u)] = smoothstep(u / 0.008) * smoothstep((burst - u) / 0.015)
    x = np.tanh(2.0 * tone * gate) * 0.7
    x = lfilt(x, 450, 4200, edge=0.5)
    x = peak_eq(x, 2400, 5, 0.4)
    stereo = pan2(x, -0.15)
    return room(rng, stereo, 0.6, 0.25, 300, 6000)


def sfx_door():
    # A pneumatic sliding door opening: a hiss of released air, the panel rumbling along its rail and a soft thump at the end stop, in a hard corridor.
    rng = np.random.default_rng(8202)
    x = src.door_hiss(rng, 1.3)
    stereo = width(np.stack([x, np.roll(x, secs(0.0007))]), 0.8)
    t = t_axis(stereo.shape[1])
    stereo = stereo * np.stack([0.9 + 0.2 * smoothstep(t / 1.3), 1.1 - 0.2 * smoothstep(t / 1.3)])
    return room(rng, stereo, 0.7, 0.25, 200, 8000)


def sfx_gunshot():
    # A single pistol shot in a street between tall buildings: a sharp crack, a short boom, discrete slapback echoes off the facades and a long dull tail rolling down the street.
    rng = np.random.default_rng(8203)
    m = secs(3.5)
    out = np.zeros((2, m))
    L = secs(0.25)
    t = t_axis(L)
    crack = lfilt(rng.standard_normal(L), 1200, 12000, edge=0.5) * np.exp(-t / 0.004) * smoothstep(t / 0.0003)
    boom = lfilt(rng.standard_normal(L), 60, 900, edge=0.6) * np.exp(-t / 0.045) * smoothstep(t / 0.001)
    body = np.sin(2 * np.pi * np.cumsum(95 * (1 + 0.6 * np.exp(-t / 0.01))) / SR) * np.exp(-t / 0.06) * smoothstep(t / 0.001)
    shot = crack / np.abs(crack).max() + 0.8 * boom / np.abs(boom).max() + 0.6 * body
    shot = np.tanh(1.6 * shot) / np.tanh(1.6)
    place(out, pan2(shot, -0.1), 0.0)
    for d, g, p, hi in ((0.045, 0.45, 0.6, 7000), (0.11, 0.35, -0.7, 5000), (0.19, 0.25, 0.5, 4000), (0.31, 0.18, -0.4, 3000), (0.47, 0.12, 0.3, 2500), (0.68, 0.08, -0.2, 2000)):
        place(out, pan2(lfilt(shot, 80, hi) * g, p), d)
    tail = conv_lin(out[:, :secs(0.6)], reverb_ir(rng, 3.0, 2.0, 100, 2500, predelay=0.05))
    place(out, tail * 0.25, 0.0)
    return lfilt(out, 60, None)


def sfx_siren():
    # A police siren passing along the street: a fast wail that bends down in pitch as it goes by, louder and brighter in the middle, panned from left to right, with the street's reflections.
    rng = np.random.default_rng(8204)
    dur = 5.0
    x = src.siren_tone(rng, dur, "wail", base=720, span=560, rate=0.85, doppler=0.06)
    t = t_axis(len(x))
    prox = 1 / (1 + ((t - dur / 2) / 0.9) ** 2)
    x = varlp(x, prox, 1500, 9000) * (0.15 + 0.85 * prox) * smoothstep(t / 0.6) * smoothstep((dur - t) / 0.8)
    engine = lfilt(rng.standard_normal(len(x)), 50, 500, edge=0.8) * prox ** 2 * 0.25
    stereo = moving(x + engine, np.tanh((t - dur / 2) / 0.9) * 0.85)
    return room(rng, stereo, 1.4, 0.35, 200, 4000)


def sfx_drone():
    # A small quadcopter drone buzzing past: four rotors a few hertz apart (a beating buzz with saw-like harmonics), a thin motor whine and a breath of rotor wash, coming in from the left, bending down in pitch as it passes and fading to the right.
    rng = np.random.default_rng(8205)
    dur = 4.5
    m = secs(dur)
    t = t_axis(m)
    tc = dur * 0.48
    prox = 1 / (1 + ((t - tc) / 0.7) ** 2)
    bend = 1 + 0.04 - 0.08 * smoothstep((t - tc) / 1.2 + 0.5)
    buzz = np.zeros(m)
    for f0 in (262.0, 268.0, 275.0, 283.0):
        ph = 2 * np.pi * np.cumsum(f0 * bend * (1 + 0.01 * np.sin(2 * np.pi * rng.uniform(0.5, 1.5) * t))) / SR
        buzz += sum(np.sin(k * ph + rng.uniform(0, 6.28)) / k for k in range(1, 12))
    whine = sum(np.sin(2 * np.pi * np.cumsum(f * bend) / SR) for f in (3150.0, 4720.0)) * 0.08
    wash = lfilt(rng.standard_normal(m), 300, 4000, edge=0.8) * 0.35
    x = buzz / np.abs(buzz).max() + whine + wash / np.abs(wash).max() * 0.35
    x = varlp(x, prox, 1200, 10000) * (0.08 + 0.92 * prox) * smoothstep(t / 0.5) * smoothstep((dur - t) / 0.6)
    stereo = moving(x, np.tanh((t - tc) / 0.8) * 0.9)
    return room(rng, stereo, 0.9, 0.2, 200, 6000)


def sfx_elevator():
    # An old elevator arriving: the hoist hum winding down with a creak of the cables, a heavy clunk as the car stops, a two-note chime, then the doors rumbling open.
    rng = np.random.default_rng(8206)
    m = secs(5.8)
    out = np.zeros((2, m))
    run = secs(2.4)
    u = t_axis(run)
    curve = smoothstep(u / 0.3) * (1 - smoothstep((u - 1.4) / 1.0))
    hum = src.motor(rng, run, np.maximum(curve, 0.0), base=26.0, whine=(9, 19, 31), whine_gain=0.3)
    hum = lfilt(hum, 40, 2500) / (np.abs(hum).max() + 1e-12)
    place(out, pan2(hum * 0.6, 0.0), 0.0)
    creak_len = secs(0.7)
    tc = t_axis(creak_len)
    fric = 2 * np.pi * np.cumsum(420 + 80 * np.sin(2 * np.pi * 3 * tc)) / SR
    creak = (np.sin(fric) + 0.5 * np.sin(2.01 * fric)) * np.sin(np.pi * tc / tc[-1]) ** 2 * (0.5 + 0.5 * np.abs(np.sin(2 * np.pi * 23 * tc)))
    place(out, pan2(lfilt(creak, 200, 3000) * 0.15, 0.4), 1.2)
    clunk = src.thud(rng, secs(0.5), f0=70, decay=0.1, noise_band=(60, 1500))
    clunk[secs(0.015):secs(0.015) + secs(0.06)] += src.relay_click(rng) * 0.4
    place(out, pan2(clunk * 0.9, -0.05), 2.35)
    L = secs(2.0)
    for at, f0 in ((2.75, 1318.5), (3.15, 1046.5)):
        bell = damped_modes(rng, L, np.array([f0, f0 * 2.0, f0 * 2.76, f0 * 4.07]), np.array([0.9, 0.45, 0.25, 0.12]), np.array([1.0, 0.35, 0.2, 0.08]), attack=0.0015)
        place(out, pan2(bell / np.abs(bell).max() * 0.45, 0.15), at)
    doors = src.door_hiss(rng, 1.4)
    doors = lfilt(doors, 60, 1800) * 0.7
    rumble = lfilt(rng.standard_normal(secs(1.6)), 50, 400) * np.sin(np.pi * t_axis(secs(1.6)) / 1.6) ** 1.5
    place(out, width(np.stack([doors, np.roll(doors, secs(0.001))]), 0.9) * 0.5, 3.7)
    place(out, pan2(rumble / np.abs(rumble).max() * 0.35, 0.0), 3.75)
    return room(rng, out, 0.8, 0.3, 150, 6000)


def metal_slide(rng, dur, lo=1500, hi=7000):
    # Steel sliding on steel: a short bright scrape with a ragged envelope.
    m = secs(dur)
    t = t_axis(m)
    x = lfilt(rng.standard_normal(m), lo, hi, edge=0.6) * np.sin(np.pi * t / t[-1]) ** 0.7
    x *= 0.6 + 0.4 * np.abs(np.sin(2 * np.pi * rng.uniform(80, 140) * t))
    return x / (np.abs(x).max() + 1e-12)


def gun_click(rng, freqs=(2600, 4100, 5900, 7600), decay=0.012, length=0.08):
    L = secs(length)
    k = damped_modes(rng, L, np.array(freqs) * rng.uniform(0.95, 1.05, len(freqs)), np.array([decay, decay * 0.7, decay * 0.5, decay * 0.35][:len(freqs)]), attack=0.0002)
    n = grains(rng, 1, L, 1500, 10000)[0] * np.exp(-t_axis(L) / 0.0015)
    x = k / (np.abs(k).max() + 1e-12) + 0.7 * n
    return x / np.abs(x).max()


def sfx_reload():
    # A pistol being reloaded and cocked: a magazine slid in and seated with a click, a beat, then the slide racked back (a scrape and a catch) and slammed forward with a sharp snap.
    rng = np.random.default_rng(8207)
    m = secs(1.5)
    out = np.zeros(m)

    def put(x, at, g):
        s = secs(at)
        k = min(len(x), m - s)
        out[s:s + k] += x[:k] * g

    put(metal_slide(rng, 0.12, 800, 5000), 0.02, 0.35)
    put(gun_click(rng, (1900, 3100, 4700, 6200), 0.015), 0.14, 0.9)
    put(src.thud(rng, secs(0.1), f0=260, decay=0.015, noise_band=(250, 3000)), 0.14, 0.2)
    put(metal_slide(rng, 0.09, 2000, 8000), 0.62, 0.45)
    put(gun_click(rng, (3000, 4600, 6400, 8200), 0.01), 0.71, 0.7)
    put(metal_slide(rng, 0.05, 2000, 9000), 0.86, 0.35)
    put(gun_click(rng, (2400, 3900, 5600, 7900), 0.02, 0.12), 0.91, 1.0)
    put(src.thud(rng, secs(0.12), f0=300, decay=0.015, noise_band=(300, 3500)), 0.91, 0.25)
    out = lfilt(out, 180, None)
    stereo = width(np.stack([out, np.roll(out, secs(0.0004))]), 0.7)
    return room(rng, stereo, 0.35, 0.15, 300, 9000)


def sfx_glitch():
    # Electronic interference crackling in a speaker: bursts of sample-and-hold digital noise, a mains buzz that cuts in and out, chirps of data tones and a squelch, all through a small cheap loudspeaker.
    rng = np.random.default_rng(8208)
    dur = 2.4
    m = secs(dur)
    t = t_axis(m)
    out = np.zeros(m)
    pos = 0.05
    while pos < dur - 0.15:
        seg = rng.uniform(0.03, 0.22)
        s, L = secs(pos), secs(seg)
        kind = rng.integers(4)
        u = t_axis(L)
        if kind == 0:
            hold = int(rng.integers(6, 60))
            x = np.repeat(rng.uniform(-1, 1, L // hold + 1), hold)[:L]
        elif kind == 1:
            x = np.sign(np.sin(2 * np.pi * 100 * u)) * 0.7 + 0.3 * rng.standard_normal(L)
        elif kind == 2:
            x = np.sign(np.sin(2 * np.pi * np.cumsum(rng.uniform(600, 2400) * (1 + 3 * u / seg)) / SR))
        else:
            x = rng.standard_normal(L) * (rng.random(L) < 0.08)
        x = x * smoothstep(u / 0.002) * smoothstep((seg - u) / 0.002) * rng.uniform(0.4, 1.0)
        out[s:s + L] += x
        pos += seg + (rng.uniform(0.0, 0.18) if rng.random() < 0.6 else 0)
    crackle = np.zeros(m)
    for s in rng.integers(0, m - secs(0.01), 160):
        crackle[s:s + secs(0.003)] += rng.uniform(-1, 1) * np.exp(-t_axis(secs(0.003)) / 0.0008)
    x = out + 0.8 * crackle + 0.06 * rng.standard_normal(m)
    x *= smoothstep(t / 0.01) * smoothstep((dur - t) / 0.2)
    x = np.tanh(1.8 * x)
    x = lfilt(x, 350, 6000, edge=0.5)
    return room(rng, pan2(x, 0.1), 0.4, 0.15, 300, 6000)


# name: (builder, target LUFS, limit transients, trailing silence threshold in dB below the peak)
ASSETS = {
    "sfx-dice": (sfx_dice, -19, True, -50),
    "sfx-miss": (sfx_miss, -20, False, -50),
    "sfx-ring": (sfx_ring, -18, False, -50),
    "sfx-door": (sfx_door, -18, False, -50),
    "sfx-gunshot": (sfx_gunshot, -18, True, -62),
    "sfx-siren": (sfx_siren, -18, False, -50),
    "sfx-drone": (sfx_drone, -18, False, -50),
    "sfx-elevator": (sfx_elevator, -18, False, -50),
    "sfx-reload": (sfx_reload, -18, True, -50),
    "sfx-glitch": (sfx_glitch, -18, False, -50),
}


def main():
    only = set(sys.argv[1:])
    unknown = only - set(ASSETS)
    if unknown:
        sys.exit(f"unknown asset(s): {', '.join(sorted(unknown))}")
    for name, (fn, target, limit, tail_db) in ASSETS.items():
        if only and name not in only:
            continue
        print(f"{name}:")
        x = finish_oneshot(fn(), tail_db=tail_db)
        encode((normalise_limited if limit else normalise)(x, target, -1.5), name)
    cleanup()


if __name__ == "__main__":
    main()
