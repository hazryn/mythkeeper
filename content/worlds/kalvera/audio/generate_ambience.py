#!/usr/bin/env python3
# Builds the Kalvera ambience loops for Mythkeeper, all procedural (no recordings, no GPU): amb-rain-street, amb-bar-night, amb-capsule-hum, amb-stairwell, amb-machine-room, amb-cold-room and amb-canal-night.
# Usage: python3 generate_ambience.py [only ...] (from any directory), e.g. "python3 generate_ambience.py amb-stairwell". Needs python3 with numpy and ffmpeg (libvorbis). Output: <id>.ogg next to this script, 48 kHz stereo Vorbis q5, -24 LUFS integrated.
# Seamless loops by construction (see dsp.py): beds are periodic over the loop, events are added modulo the loop length, steady tones sit on whole-loop harmonics and reverb is a circular convolution. After encoding, each file is decoded again and its seam is printed (last vs first sample, level around the junction of two copies played back to back).
# The random generator is seeded per asset, so every run gives the same files.
import sys

sys.dont_write_bytecode = True  # do not leave __pycache__ next to the assets

import numpy as np  # noqa: E402

from dsp import (SR, add_wrap, add_wrap1, band_mask, cleanup, conv_circ, encode, ffilt, grains, loop_freq, lvl, normalise, pan2, peak_eq, plfo, pnoise, reverb_bus, reverb_ir, seam_check, secs, smoothstep, spaced_starts, width)  # noqa: E402
import sources as src  # noqa: E402

TARGET = -24
TP_CEILING = -3.0


# ---------- amb-rain-street ----------

def amb_rain_street():
    # Rain on a neon street at night: steady rain with drops on tin awnings, a gutter running over, a neon sign buzzing close by, cars hissing past on the wet road, the low roar of the city and one siren far away.
    rng = np.random.default_rng(7101)
    n = secs(60)
    mix = {}
    mix["rain"] = lvl(src.rain(rng, n, rate=140, hiss=0.8, lo=800, hi=10000, metal=1.0), -27)
    mix["gutter"] = lvl(width(src.gutter(rng, n), 0.5) * np.array([[0.7], [1.2]]), -37)
    city = pnoise(rng, n, -6, 30, 400, ch=2) * plfo(rng, n, 0.05, 0.7, 1.0)
    mix["city"] = lvl(width(city, 0.7), -33)
    neon = src.mains_hum(rng, n, 50.0, (2, 4, 6, 8, 10), buzz=0.6) * plfo(rng, n, 0.3, 0.75, 1.0)
    gate, _ = src.flicker_gate(rng, n, 2, (0.3, 0.9))
    mix["neon"] = lvl(pan2(ffilt(neon * gate, 90, 5000), -0.55), -42)
    cars = np.zeros((2, n))
    for at, dur, d, far, g in ((3.0, 7.0, 1, False, 1.0), (14.5, 9.0, -1, True, 0.6), (22.0, 6.5, -1, False, 0.85), (33.0, 8.0, 1, True, 0.5), (41.5, 6.0, 1, False, 0.9), (50.0, 9.5, -1, True, 0.55)):
        add_wrap(cars, src.car_pass(rng, dur, d, far) * g, secs(at))
    mix["cars"] = lvl(reverb_bus(rng, cars, 1.2, 0.25, 150, 4000), -30)
    siren = src.siren_tone(rng, 14.0, "wail", base=640, span=480, rate=0.2)
    t = np.arange(len(siren)) / SR
    siren *= np.sin(np.pi * t / t[-1]) ** 2
    s2 = np.zeros((2, n))
    add_wrap(s2, pan2(ffilt(siren, 300, 2200), 0.45), secs(26.0))
    mix["siren"] = lvl(0.3 * s2 + conv_circ(s2, reverb_ir(rng, 4.5, 3.0, 300, 2500, predelay=0.04)), -40)
    return ffilt(sum(mix.values()), 30, 12000, edge=0.5)


# ---------- amb-bar-night ----------

def murmur(rng, n, voices=7, lo=120, hi=1600):
    # A few people talking at the tables, no words: voice-like babble from several speakers spread across the room, muffled and in a small room's reverb.
    out = np.zeros((2, n))
    for k in range(voices):
        f0 = (95, 135) if rng.random() < 0.55 else (170, 240)
        v = src.babble(rng, n / SR, f0=f0, talk=rng.uniform(0.35, 0.7))
        v *= plfo(rng, n, 0.04, 0.3, 1.0)
        add_wrap(out, pan2(v * rng.uniform(0.5, 1.0), rng.uniform(-0.8, 0.8)), rng.integers(n))
    out = ffilt(out, lo, hi, edge=0.8)
    return out + 0.6 * conv_circ(out, reverb_ir(rng, 1.2, 0.7, 150, 3000))


def fryer(rng, n):
    # A deep fryer behind the counter: a dense spitting sizzle with a soft hiss, swelling once when a basket goes in.
    hiss = pnoise(rng, n, -1, 2500, 11000, ch=2) * plfo(rng, n, 0.6, 0.5, 1.0)
    out = hiss * 0.25
    bank = grains(rng, 64, secs(0.004), 1500, 10000)
    tg = np.arange(bank.shape[1]) / SR
    swell = np.ones(n)
    s0 = secs(38.0)
    u = np.arange(secs(9.0)) / secs(9.0)
    add_wrap1(swell, 1.6 * np.sin(np.pi * u) ** 1.5 * (u < 1), s0)
    for s in rng.integers(0, n, int(260 * n / SR)):
        if rng.random() > swell[s] / 2.6:
            continue
        g = bank[rng.integers(64)] * np.exp(-tg / rng.uniform(0.0004, 0.0015))
        add_wrap(out, pan2(g * min(rng.pareto(2.5) + 0.2, 3.0) * 0.15, rng.uniform(-0.2, 0.2)), s)
    return out * swell


def clinks(rng, n, count=6):
    # Glasses and a bottle neck touching now and then.
    out = np.zeros((2, n))
    for at in spaced_starts(rng, n, count, (5, 14)):
        x = src.metal_tick(rng, secs(0.25), 2200, 5200)
        add_wrap(out, pan2(x * rng.uniform(0.4, 1.0), rng.uniform(-0.7, 0.7)), secs(at))
        if rng.random() < 0.4:
            add_wrap(out, pan2(src.metal_tick(rng, secs(0.25), 2200, 5200) * 0.5, rng.uniform(-0.7, 0.7)), secs(at + rng.uniform(0.08, 0.2)))
    return out


def amb_bar_night():
    # A small cheap bar at night: low room tone, indistinct talk at a few tables, a fridge humming under the counter, a fryer spitting in the back, glasses clinking now and then and the rain on the window behind it all.
    rng = np.random.default_rng(7202)
    n = secs(60)
    mix = {}
    room = pnoise(rng, n, -6, 30, 250, ch=2) * plfo(rng, n, 0.05, 0.8, 1.0)
    mix["room"] = lvl(width(room, 0.5), -36)
    mix["murmur"] = lvl(murmur(rng, n), -29)
    fridge = src.mains_hum(rng, n, 50.0, (2, 3, 4, 5, 6), buzz=0.15) + 0.4 * pnoise(rng, n, -2, 300, 3000) * 0.3
    mix["fridge"] = lvl(pan2(ffilt(fridge, 60, 3000), 0.35), -39)
    mix["fryer"] = lvl(width(fryer(rng, n), 0.4) * np.array([[0.75], [1.2]]), -38)
    mix["clinks"] = lvl(reverb_bus(rng, clinks(rng, n), 0.7, 0.4, 300, 6000), -38)
    r = src.rain(rng, n, rate=25, hiss=0.15, lo=300, hi=2500, drop_lo=1500, drop_hi=5000)
    mix["rain"] = lvl(ffilt(r, 150, 5000) * np.array([[1.15], [0.8]]), -38)
    return ffilt(sum(mix.values()), 30, 12000, edge=0.5)


# ---------- amb-capsule-hum ----------

def tv_through_wall(rng, n):
    # A television on in a capsule down the corridor, heard through the wall: a presenter talking, a jingle now and then and canned laughter, only the muffled middle band survives.
    out = src.babble(rng, n / SR, f0=(120, 150), talk=0.85)
    for at in (12.0, 41.0):
        tt = np.arange(secs(2.4)) / SR
        jingle = sum(np.sin(2 * np.pi * f * tt) * smoothstep((tt - 0.25 * k) / 0.02) * np.exp(-np.maximum(tt - 0.25 * k, 0) / 0.5) for k, f in enumerate((392.0, 523.3, 659.3, 784.0)))
        add_wrap1(out, jingle * 0.5, secs(at))
    for at in (23.5, 52.0):
        tt = np.arange(secs(2.0)) / SR
        laugh = rng.standard_normal(len(tt)) * np.sin(np.pi * tt / tt[-1]) ** 1.5 * (0.5 + 0.5 * np.abs(np.sin(2 * np.pi * 4.5 * tt)))
        add_wrap1(out, laugh * 0.35, secs(at))
    out = ffilt(out, 250, 1300, edge=0.8)
    return out


def amb_capsule_hum():
    # The corridor of a capsule tower at night: the ventilation's low roar and fan tone, a fluorescent tube buzzing and now and then chattering on and off, a TV muffled behind one of the hatches and a far hatch sliding shut.
    rng = np.random.default_rng(7303)
    n = secs(56)
    mix = {}
    vent = pnoise(rng, n, -5, 35, 500, ch=2) * plfo(rng, n, 0.05, 0.85, 1.0) + 0.35 * pnoise(rng, n, -2, 700, 3500, ch=2)
    t = np.arange(n) / SR
    fan = sum(np.sin(2 * np.pi * loop_freq(87.0 * k, n) * t + rng.uniform(0, 6.28)) / k for k in (1, 2, 3)) * plfo(rng, n, 0.2, 0.7, 1.0)
    mix["vent"] = lvl(width(vent, 0.6) + pan2(fan, 0.0) * 0.4, -29)
    tube = src.mains_hum(rng, n, 50.0, (2, 4, 6, 8, 10, 12), buzz=1.2)
    gate, ticks = src.flicker_gate(rng, n, 4, (0.6, 2.2))
    tube = ffilt(tube * gate, 90, 7000)
    clicks = np.zeros(n)
    for s in ticks:
        add_wrap1(clicks, src.relay_click(rng, secs(0.03)) * rng.uniform(0.2, 0.5), s)
    mix["tube"] = lvl(pan2(tube + 0.6 * ffilt(clicks, 1500, 8000), -0.35), -36)
    tv = tv_through_wall(rng, n)
    mix["tv"] = lvl(reverb_bus(rng, pan2(tv, 0.55), 0.6, 0.4, 200, 1500), -38)
    hatch = np.zeros((2, n))
    x = src.door_hiss(rng, 1.2)
    add_wrap(hatch, pan2(ffilt(np.pad(x, (0, secs(0.5))), 150, 3000), -0.7), secs(31.0))
    mix["hatch"] = lvl(0.4 * hatch + conv_circ(hatch, reverb_ir(rng, 2.5, 1.6, 150, 3000)), -41)
    return ffilt(sum(mix.values()), 30, 11000, edge=0.5)


# ---------- amb-stairwell ----------

def amb_stairwell():
    # A concrete stairwell of a capsule tower: a long hard reverb, a faint draft whistling through it, water dripping onto a landing, voices talking far below, footsteps going down somewhere and a heavy fire door slamming at the bottom, an exit sign buzzing.
    rng = np.random.default_rng(7404)
    n = secs(60)
    ir = reverb_ir(rng, 5.0, 3.4, 120, 5000, predelay=0.025)
    mix = {}
    room = pnoise(rng, n, -6, 30, 200, ch=2) * plfo(rng, n, 0.04, 0.7, 1.0) + 0.25 * pnoise(rng, n, -4, 200, 3000, ch=2)
    mix["room"] = lvl(room, -35)
    draft, _ = src.wind(rng, n, 1.0, whistle=0.6, whistle_hz=(880, 1170))
    mix["draft"] = lvl(ffilt(draft, 120, 4000) * 0.6, -42)
    drips = np.zeros((2, n))
    for k in range(int(60 / 3.1)):
        s = secs((k + rng.uniform(-0.1, 0.1)) * 3.1)
        add_wrap(drips, pan2(src.drip(rng, 1500 * rng.uniform(0.95, 1.05), secs(0.15)) * rng.uniform(0.6, 1.0), 0.4), s)
    for _ in range(5):
        add_wrap(drips, pan2(src.drip(rng, rng.uniform(900, 2600), secs(0.15)) * 0.5, rng.uniform(-0.7, 0.7)), rng.integers(n))
    mix["drips"] = lvl(drips + 0.6 * conv_circ(drips, ir), -36)
    voices = np.zeros((2, n))
    for at, dur, f0, p in ((6.0, 9.0, (100, 130), -0.2), (8.5, 6.0, (180, 220), 0.1), (37.0, 8.0, (105, 135), 0.15)):
        v = src.babble(rng, dur, f0=f0, talk=0.75, loop=False)
        u = np.arange(len(v)) / len(v)
        add_wrap(voices, pan2(v * np.sin(np.pi * u) ** 0.5, p), secs(at))
    voices = ffilt(voices, 150, 900, edge=0.8)
    mix["voices"] = lvl(0.15 * voices + conv_circ(voices, ir), -40)
    steps = np.zeros((2, n))
    pos = 18.0
    for k in range(14):
        g = 0.9 ** k
        add_wrap(steps, pan2(src.footstep(rng) * g * rng.uniform(0.8, 1.0), 0.3 - 0.04 * k), secs(pos))
        pos += rng.uniform(0.42, 0.5) + (0.6 if k == 6 else 0)
    steps = ffilt(steps, 100, 3500)
    mix["steps"] = lvl(0.3 * steps + conv_circ(steps, ir), -41)
    door = np.zeros((2, n))
    slam = src.thud(rng, secs(0.6), f0=55, decay=0.18, noise_band=(50, 900))
    latch = src.relay_click(rng, secs(0.05)) * 0.4
    slam[secs(0.02):secs(0.02) + len(latch)] += latch
    add_wrap(door, pan2(slam, -0.1), secs(47.5))
    door = ffilt(door, 40, 1600)
    mix["door"] = lvl(0.1 * door + conv_circ(door, reverb_ir(rng, 6.0, 4.2, 60, 1800, predelay=0.06)), -36)
    sign = src.mains_hum(rng, n, 50.0, (2, 4, 6), buzz=0.4)
    mix["sign"] = lvl(pan2(ffilt(sign, 90, 4000), 0.6), -47)
    return ffilt(sum(mix.values()), 30, 11000, edge=0.5)


# ---------- amb-machine-room ----------

def run_curve(m, ramp=1.8):
    u = np.arange(m) / SR
    dur = m / SR
    return smoothstep(u / ramp) * smoothstep((dur - u) / ramp)


def amb_machine_room():
    # The elevator machine room on the roof of an old tower: the hoist motor's idle hum, the old cabinet of relays clicking now and then, the hoist running twice (brake release, relays, motor winding up and down, brake clunk), wind over the roof whistling through the louvres and rattling a loose sheet of metal.
    rng = np.random.default_rng(7505)
    n = secs(64)
    t = np.arange(n) / SR
    mix = {}
    idle = sum(np.sin(2 * np.pi * loop_freq(50.0 * k, n) * t + rng.uniform(0, 6.28)) * a for k, a in ((2, 1.0), (4, 0.4), (6, 0.25), (8, 0.12)))
    idle += 0.3 * pnoise(rng, n, -3, 80, 1500)
    mix["idle"] = lvl(width(pan2(idle, -0.1), 0.6), -33)
    machine = np.zeros((2, n))
    relays = np.zeros((2, n))
    for at, dur in ((9.0, 11.0), (38.0, 13.0)):
        m = secs(dur)
        curve = run_curve(m)
        hum = src.motor(rng, m, curve, base=24.0, whine=(11, 23, 37), whine_gain=0.2)
        hum = np.fft.irfft(np.fft.rfft(hum) * band_mask(m, 30, 3000), n=m)
        add_wrap(machine, pan2(hum / (np.abs(hum).max() + 1e-12), -0.2), secs(at))
        for b, g in ((at - 0.4, 1.0), (at + dur - 0.1, 1.2)):
            add_wrap(machine, pan2(src.thud(rng, secs(0.3), f0=80, decay=0.06, noise_band=(80, 2000)) * 0.8 * g, -0.25), secs(b))
        for b in (at - 0.9, at + dur + 0.3):
            for k in range(rng.integers(3, 6)):
                add_wrap(relays, pan2(src.relay_click(rng) * rng.uniform(0.5, 1.0), 0.45 + rng.uniform(-0.1, 0.1)), secs(b + k * rng.uniform(0.06, 0.18)))
    for at in rng.uniform(0, 64, 7):
        add_wrap(relays, pan2(src.relay_click(rng) * rng.uniform(0.3, 0.6), 0.45), secs(at))
    room = reverb_ir(rng, 1.8, 1.1, 150, 6000)
    mix["machine"] = lvl(machine + 0.3 * conv_circ(machine, room), -29)
    mix["relays"] = lvl(relays + 0.4 * conv_circ(relays, room), -35)
    w, gust = src.wind(rng, n, 1.0, whistle=0.9, whistle_hz=(410, 560, 690))
    mix["wind"] = lvl(ffilt(w, 50, 6000), -30)
    rattle = np.zeros(n)
    for s in rng.integers(0, n, int(9 * 64)):
        if rng.random() < gust[s] ** 3:
            add_wrap1(rattle, src.metal_tick(rng, secs(0.05), 600, 2500) * rng.uniform(0.3, 1.0), s)
    mix["rattle"] = lvl(pan2(rattle, 0.65), -41)
    return ffilt(sum(mix.values()), 25, 11000, edge=0.5)


# ---------- amb-cold-room ----------

def amb_cold_room():
    # A refrigerated morgue room in the basement of a tower: the compressor's steady drone and the evaporator fan, a cold fluorescent hum, metal drawers and racks ticking as they contract, one drop into the floor drain, a hard tiled reverb.
    rng = np.random.default_rng(7606)
    n = secs(58)
    t = np.arange(n) / SR
    tiles = reverb_ir(rng, 2.5, 1.5, 200, 8000, predelay=0.012)
    mix = {}
    comp = sum(np.sin(2 * np.pi * loop_freq(50.0 * k, n) * t + rng.uniform(0, 6.28)) * a for k, a in ((1, 0.6), (2, 1.0), (3, 0.5), (4, 0.35), (6, 0.2)))
    comp *= 1 + 0.08 * np.sin(2 * np.pi * loop_freq(3.0, n) * t)
    comp += 0.4 * pnoise(rng, n, -6, 40, 300)
    mix["compressor"] = lvl(width(pan2(comp, 0.25), 0.5), -29)
    fan = pnoise(rng, n, -2, 300, 4000, ch=2) * plfo(rng, n, 0.1, 0.85, 1.0)
    fan = peak_eq(fan, 1400, 6, 0.3)
    blade = np.sin(2 * np.pi * loop_freq(141.0, n) * t) * 0.3
    mix["fan"] = lvl(fan + pan2(blade, -0.3), -33)
    tube = src.mains_hum(rng, n, 50.0, (2, 4, 6, 8), buzz=0.3)
    mix["tube"] = lvl(pan2(ffilt(tube, 90, 5000), -0.4), -45)
    ticks = np.zeros((2, n))
    for at in spaced_starts(rng, n, 14, (2.0, 6.5)):
        add_wrap(ticks, pan2(src.metal_tick(rng) * rng.uniform(0.4, 1.0), rng.uniform(-0.8, 0.8)), secs(at))
        if rng.random() < 0.35:
            add_wrap(ticks, pan2(src.metal_tick(rng) * rng.uniform(0.3, 0.6), rng.uniform(-0.8, 0.8)), secs(at + rng.uniform(0.15, 0.6)))
    mix["ticks"] = lvl(ticks + 0.6 * conv_circ(ticks, tiles), -35)
    dr = np.zeros((2, n))
    add_wrap(dr, pan2(src.drip(rng, 1300, secs(0.15)), 0.5), secs(27.0))
    mix["drip"] = lvl(dr + 0.7 * conv_circ(dr, tiles), -42)
    return ffilt(sum(mix.values()), 30, 11000, edge=0.5)


# ---------- amb-canal-night ----------

def amb_canal_night():
    # A canal between drowned buildings in the Muł at night: black water lapping against concrete walls and gurgling in broken windows, rain falling on the water, a moored boat knocking gently against a wall and a small boat engine putting by in the distance.
    rng = np.random.default_rng(7707)
    n = secs(64)
    mix = {}
    under = pnoise(rng, n, -6, 35, 350, ch=2) * plfo(rng, n, 0.25, 0.5, 1.0)
    mix["water"] = lvl(width(under, 0.6), -33)
    slaps = np.zeros((2, n))
    for at in spaced_starts(rng, n, 40, (1.0, 2.2)):
        p = rng.choice([-0.75, 0.7]) + rng.uniform(-0.15, 0.15)
        add_wrap(slaps, pan2(src.slap(rng, secs(0.6)) * rng.uniform(0.4, 1.0), p), secs(at))
    walls = reverb_ir(rng, 2.0, 1.2, 150, 4000, predelay=0.015)
    mix["slaps"] = lvl(slaps + 0.5 * conv_circ(slaps, walls), -29)
    r = src.rain(rng, n, rate=110, hiss=0.6, lo=900, hi=10000, drop_lo=2500, drop_hi=9000)
    plinks = np.zeros((2, n))
    for s in rng.integers(0, n, int(9 * 64)):
        add_wrap(plinks, pan2(src.drip(rng, rng.uniform(1800, 4200), secs(0.05)) * min(rng.pareto(3.0) + 0.2, 2.0) * 0.05, rng.uniform(-0.9, 0.9)), s)
    mix["rain"] = lvl(r + plinks, -29)
    knock = np.zeros((2, n))
    for at in spaced_starts(rng, n, 6, (8.0, 13.0)):
        k = src.thud(rng, secs(0.4), f0=rng.uniform(110, 150), decay=0.08, noise_band=(100, 1200))
        add_wrap(knock, pan2(k * rng.uniform(0.5, 1.0), 0.35), secs(at))
    mix["knock"] = lvl(knock + 0.5 * conv_circ(knock, walls), -39)
    m = secs(26.0)
    eng = src.boat_engine(rng, m, rate=7.2)
    u = np.arange(m) / m
    env = np.sin(np.pi * u) ** 2
    p = -0.7 + 1.3 * u
    a = (p + 1) * np.pi / 4
    boat = np.zeros((2, n))
    ev = np.stack([eng * env * np.cos(a), eng * env * np.sin(a)])
    add_wrap(boat, np.fft.irfft(np.fft.rfft(ev, axis=1) * band_mask(m, 50, 1500), n=m, axis=1), secs(20.0))
    mix["boat"] = lvl(0.5 * boat + conv_circ(boat, reverb_ir(rng, 4.0, 2.6, 80, 2000, predelay=0.05)), -36)
    return ffilt(sum(mix.values()), 30, 11000, edge=0.5)


ASSETS = {
    "amb-rain-street": amb_rain_street,
    "amb-bar-night": amb_bar_night,
    "amb-capsule-hum": amb_capsule_hum,
    "amb-stairwell": amb_stairwell,
    "amb-machine-room": amb_machine_room,
    "amb-cold-room": amb_cold_room,
    "amb-canal-night": amb_canal_night,
}


def main():
    only = set(sys.argv[1:])
    unknown = only - set(ASSETS)
    if unknown:
        sys.exit(f"unknown asset(s): {', '.join(sorted(unknown))}")
    for name, fn in ASSETS.items():
        if only and name not in only:
            continue
        print(f"{name}:")
        x = fn()
        out = encode(normalise(x, TARGET, TP_CEILING), name)
        seam_check(out, x.shape[1])
    cleanup()


if __name__ == "__main__":
    main()
