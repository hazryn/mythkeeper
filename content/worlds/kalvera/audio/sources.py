#!/usr/bin/env python3
# Procedural sound sources for the Kalvera pack, shared by generate_ambience.py and generate_sfx.py: rain, passing cars, sirens, neon and mains hum, voice-like babble, drips, water slaps, motors, relays, metal ticks, doors and a small boat engine.
# Every function takes a seeded numpy Generator, so the files come out the same on every run. Beds (functions that take n) are periodic over n samples; events return a mono or stereo array to be added with dsp.add_wrap or dsp.add_wrap1.
import numpy as np

from dsp import (SR, add_wrap, add_wrap1, band_mask, damped_modes, ffilt, grains, lfilt, loop_freq, pan2, plfo, pnoise, secs, smoothstep)


# ---------- weather ----------

def rain(rng, n, rate, hiss, lo=1200, hi=9000, drop_lo=1500, drop_hi=7000, metal=0.0):
    # Rain: a continuous hiss bed plus individual drops scattered over the loop (wrapping at the seam); metal > 0 adds short rings of drops on tin awnings and car roofs.
    out = pnoise(rng, n, -2, lo, hi, ch=2) * hiss * plfo(rng, n, 0.05, 0.75, 1.0)
    bank = grains(rng, 64, secs(0.012), drop_lo, drop_hi)
    t = np.arange(bank.shape[1]) / SR
    count = int(rate * n / SR)
    starts = rng.integers(0, n, count)
    amps = np.minimum(rng.pareto(3.0, count) + 0.2, 4.0)
    for s, a in zip(starts, amps):
        g = bank[rng.integers(64)] * np.exp(-t / rng.uniform(0.0015, 0.005))
        add_wrap(out, pan2(g * a * 0.05, rng.uniform(-0.8, 0.8)), s)
    if metal:
        L = secs(0.08)
        tm = np.arange(L) / SR
        for s in rng.integers(0, n, int(rate * 0.25 * n / SR)):
            f = rng.uniform(1800, 4200)
            ring = np.sin(2 * np.pi * f * tm) * np.exp(-tm / rng.uniform(0.006, 0.02)) + 0.5 * np.sin(2 * np.pi * f * 1.51 * tm) * np.exp(-tm / 0.006)
            add_wrap(out, pan2(ring * metal * 0.03 * min(rng.pareto(3.0) + 0.3, 3.0), rng.uniform(-0.9, 0.9)), s)
    return out


def wind(rng, n, strength=1.0, whistle=0.0, whistle_hz=(520, 610, 730)):
    # Gusty wind: a low body, a mid band that opens up in gusts, and optional hollow whistles (louvres, gaps in sheet metal) that drift between pitches.
    gust = plfo(rng, n, 0.12, 0.15, 1.0, sharp=1.6)
    flutter = plfo(rng, n, 1.5, 0.7, 1.0)
    body = pnoise(rng, n, -6, 60, 700, ch=2) * (0.5 + 0.5 * gust) * flutter
    mid = pnoise(rng, n, -4, 250, 2200, ch=2) * gust ** 2 * 0.6
    out = body + mid
    if whistle:
        w = np.zeros((2, n))
        for f0 in whistle_hz:
            band = pnoise(rng, n, 0, f0 * 0.97, f0 * 1.03, ch=2)
            w += band * plfo(rng, n, 0.08, 0, 1, sharp=3) * gust
        out += w * whistle
    return out * strength, gust


# ---------- water ----------

def drip(rng, f0, length):
    # A water drop into a shallow pool: the bubble ringing with a quick upward pitch glide, plus a tiny impact click.
    t = np.arange(length) / SR
    f = f0 * (1 + rng.uniform(0.35, 0.8) * (1 - np.exp(-t / rng.uniform(0.006, 0.014))))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / rng.uniform(0.01, 0.028)) * (1 - np.exp(-t / 0.0008))
    click = ffilt(rng.standard_normal(length), 2500, 9000) * np.exp(-t / 0.0005)
    x += 0.25 * click / (np.abs(click).max() + 1e-12)
    return x / np.abs(x).max()


def gutter(rng, n):
    # A gutter or drain pipe running over: a bubbling flow band plus a stream of tiny bubbles.
    flow = pnoise(rng, n, -3, 300, 2500, ch=2) * plfo(rng, n, 3.0, 0.5, 1.0) * plfo(rng, n, 0.1, 0.6, 1.0)
    out = flow * 0.3
    L = secs(0.06)
    for s in rng.integers(0, n, int(22 * n / SR)):
        add_wrap(out, pan2(drip(rng, rng.uniform(700, 2200), L) * rng.uniform(0.1, 0.4), rng.uniform(-0.3, 0.3)), s)
    return out


def slap(rng, length, lo=150, hi=1400):
    # One wave slapping against a wall: a short noise burst with a fast attack and a soft decay, then a little gurgle.
    t = np.arange(length) / SR
    rise = rng.uniform(0.015, 0.04)
    env = smoothstep(t / rise) * np.exp(-np.maximum(t - rise, 0) / rng.uniform(0.08, 0.2))
    x = ffilt(rng.standard_normal(length), lo, hi, edge=0.8) * env
    x /= np.abs(x).max() + 1e-12
    for k in range(rng.integers(2, 6)):
        at = secs(rise + rng.uniform(0.03, 0.3))
        d = drip(rng, rng.uniform(250, 800), secs(0.08)) * rng.uniform(0.1, 0.35)
        m = min(len(d), length - at)
        if m > 0:
            x[at:at + m] += d[:m]
    return x


# ---------- traffic and sirens ----------

def car_pass(rng, dur, direction=1, far=False):
    # A car passing on a wet street: tyre hiss and spray (the main part), a low engine hum with a small pitch drop as it passes, panned across. far=True keeps only a dull wash.
    m = secs(dur)
    t = np.arange(m) / SR
    tc = dur / 2
    w = dur / rng.uniform(5.0, 7.0)
    env = 1 / (1 + ((t - tc) / w) ** 2)
    env *= smoothstep(t / 0.4) * smoothstep((dur - t) / 0.4)
    pan = np.tanh((t - tc) / (w * 1.5)) * direction * 0.85
    tyre = lfilt(rng.standard_normal(m), 400, 6000 if not far else 1800, edge=1.0)
    tyre /= np.sqrt(np.mean(tyre ** 2)) + 1e-12
    spray = lfilt(rng.standard_normal(m), 2000, 9000, edge=0.8) * (0.4 + 0.6 * np.exp(-((t - tc) / (w * 0.6)) ** 2))
    spray /= np.sqrt(np.mean(spray ** 2)) + 1e-12
    f = rng.uniform(38, 55) * (1 - 0.05 * np.tanh((t - tc) / (w * 0.5)))
    ph = 2 * np.pi * np.cumsum(f) / SR
    engine = sum(np.sin(k * ph) / k for k in range(1, 8))
    engine = lfilt(engine + 0.3 * rng.standard_normal(m), 30, 400, edge=0.6)
    engine /= np.sqrt(np.mean(engine ** 2)) + 1e-12
    if far:
        mono = (tyre * 0.8 + engine * 0.6) * env
    else:
        mono = (tyre + 0.35 * spray + 0.5 * engine) * env
    a = (pan + 1) * np.pi / 4
    return np.stack([mono * np.cos(a), mono * np.sin(a)])


def siren_tone(rng, dur, kind="wail", base=680.0, span=520.0, rate=0.22, doppler=0.0):
    # A synthetic siren: a bright square-ish tone gliding up and down (wail) or flipping between two tones (yelp). doppler > 0 bends the pitch down by that fraction through the middle, as if it passed.
    m = secs(dur)
    t = np.arange(m) / SR
    if kind == "wail":
        u = (t * rate) % 1
        sweep = np.where(u < 0.45, smoothstep(u / 0.45), 1 - smoothstep((u - 0.45) / 0.55))
    else:
        sweep = (np.sin(2 * np.pi * rate * t) > 0).astype(float)
        sweep = np.convolve(sweep, np.ones(secs(0.03)) / secs(0.03), mode="same")
    f = (base + span * sweep) * (1 + doppler * 0.5 - doppler * smoothstep((t - dur / 2) / (dur * 0.25) + 0.5))
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = sum(np.sin(k * ph) / k ** 1.2 for k in (1, 2, 3, 4, 5, 7))
    return x / np.abs(x).max()


# ---------- hums and buzzes ----------

def mains_hum(rng, n, base=50.0, harmonics=(2, 3, 4, 6, 8), buzz=0.0):
    # Electrical hum on whole-loop harmonics of the mains frequency, with optional buzz (a rattling band at twice the mains frequency, like a choke or a cheap neon transformer).
    t = np.arange(n) / SR
    x = np.zeros(n)
    for k in harmonics:
        x += np.sin(2 * np.pi * loop_freq(base * k, n) * t + rng.uniform(0, 2 * np.pi)) * rng.uniform(0.3, 1.0) / k ** 0.5
    if buzz:
        saw = ((loop_freq(base * 2, n) * t) % 1) * 2 - 1
        x += buzz * ffilt(np.sign(saw) * 0.5 + saw * 0.5, 200, 6000)
    return x / (np.abs(x).max() + 1e-12)


def flicker_gate(rng, n, count, length=(0.6, 2.5)):
    # A gain curve for a failing fluorescent tube: 1 most of the time, with a few bursts where it chatters on and off. Returns the gate and the start sample of each chattering on-switch (for the ticks).
    gate = np.ones(n)
    ticks = []
    for s in spaced_starts_simple(rng, n, count):
        dur = rng.uniform(*length)
        pos = 0.0
        while pos < dur:
            off = rng.uniform(0.02, 0.12)
            on = rng.uniform(0.03, 0.25)
            a = secs(s + pos)
            idx = (a + np.arange(secs(off))) % n
            gate[idx] = rng.uniform(0.0, 0.25)
            ticks.append((a + secs(off)) % n)
            pos += off + on
    k = secs(0.002)
    gate = np.real(np.fft.irfft(np.fft.rfft(gate) * np.fft.rfft(np.pad(np.ones(k) / k, (0, n - k))), n=n))
    return gate, ticks


def spaced_starts_simple(rng, n, count):
    gaps = rng.uniform(0.6, 1.4, count)
    gaps *= (n / SR) / gaps.sum()
    return (rng.uniform(0, 3) + np.concatenate([[0], np.cumsum(gaps)[:-1]])) % (n / SR)


def motor(rng, m, rpm_curve, base=24.0, whine=(11, 23, 37), whine_gain=0.25):
    # An electric motor with a gearbox: a low rotational hum (base Hz times the speed curve) with harmonics, gear whine partials, and a little mechanical noise that follows the speed. rpm_curve is an array of m values in [0, 1].
    f = base * np.maximum(rpm_curve, 1e-4)
    ph = 2 * np.pi * np.cumsum(f) / SR
    hum = sum(np.sin(k * ph + rng.uniform(0, 6.28)) / k for k in range(1, 7))
    gear = sum(np.sin(k * ph + rng.uniform(0, 6.28)) for k in whine) * whine_gain
    mech = rng.standard_normal(m)
    mech = np.fft.irfft(np.fft.rfft(mech) * band_mask(m, 80, 2500), n=m) * 0.4
    return (hum + gear + mech) * rpm_curve


# ---------- clicks, ticks and knocks ----------

def relay_click(rng, length=None):
    # A relay or contactor: a sharp metallic click with a tiny bounce a few ms later.
    length = length or secs(0.06)
    k = damped_modes(rng, length, rng.uniform(1800, 6500, 4), rng.uniform(0.002, 0.008, 4), attack=0.0002)
    nz = grains(rng, 1, length, 1500, 9000)[0] * np.exp(-np.arange(length) / SR / 0.0015)
    x = k / (np.abs(k).max() + 1e-12) + 0.6 * nz
    b = secs(rng.uniform(0.003, 0.009))
    x[b:] += 0.35 * x[:length - b]
    return x / np.abs(x).max()


def metal_tick(rng, length=None, lo=2500, hi=8000):
    # Thermal tick of cold sheet metal or a steel drawer: a tiny high ringing ping.
    length = length or secs(0.12)
    k = damped_modes(rng, length, rng.uniform(lo, hi, 3), rng.uniform(0.004, 0.03, 3), amps=np.array([1.0, 0.6, 0.4]), attack=0.0003)
    return k / (np.abs(k).max() + 1e-12)


def thud(rng, length, f0=70.0, decay=0.12, noise_band=(60, 600)):
    # A heavy thud (a door slamming far away, a hull bumping a wall): a sagging low sine plus a dull noise burst.
    t = np.arange(length) / SR
    f = f0 * (1 + 0.4 * np.exp(-t / 0.02))
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * (1 - np.exp(-t / 0.003)) * np.exp(-t / decay)
    nz = lfilt(rng.standard_normal(length), *noise_band, edge=0.8) * (1 - np.exp(-t / 0.002)) * np.exp(-t / (decay * 0.4))
    nz /= np.abs(nz).max() + 1e-12
    x = sub + 0.8 * nz
    return x / np.abs(x).max()


def footstep(rng, length=None):
    # One hard-soled step on concrete: a short dull knock with a little grit.
    length = length or secs(0.12)
    t = np.arange(length) / SR
    heel = lfilt(rng.standard_normal(length), 120, 2500, edge=0.8) * np.exp(-t / 0.018) * (1 - np.exp(-t / 0.0007))
    grit = lfilt(rng.standard_normal(length), 2500, 8000) * np.exp(-t / 0.01) * 0.3
    x = heel + grit
    return x / (np.abs(x).max() + 1e-12)


# ---------- voices without words ----------

VOWELS = np.array([(800, 1200, 2500), (450, 1900, 2550), (300, 2300, 3000), (500, 850, 2500), (330, 800, 2300), (650, 1700, 2600)], float)


def babble(rng, seconds, f0=(110, 160), talk=0.6, loop=True, frame=1024, hop=256):
    # One voice talking with no words: a glottal pulse train with drifting intonation, shaped frame by frame by the formants of random vowels, in syllables grouped into phrases with pauses. talk is the share of time spent talking. With loop=True the overlap-add is circular (frames running past the end are folded onto the start), so the result loops without a seam.
    N = secs(seconds)
    m = N + 2 * frame
    t = np.arange(m) / SR
    base = rng.uniform(*f0)
    nf = m // hop + 1
    # syllables: (vowel, start frame) until the end, phrases of 3 to 12 syllables with pauses between them
    amp = np.zeros(nf)
    vow = np.zeros((nf, 3))
    pitch = np.ones(nf)
    pos = rng.uniform(0, 0.5)
    while pos < seconds:
        count = rng.integers(3, 13)
        contour = rng.uniform(-0.12, 0.12)
        for k in range(count):
            d = rng.uniform(0.09, 0.24)
            a, b = int(pos * SR / hop), int((pos + d) * SR / hop)
            if a >= nf:
                break
            b = min(b, nf)
            u = np.linspace(0, 1, b - a)
            amp[a:b] = np.maximum(amp[a:b], np.sin(np.pi * u) ** 0.7 * rng.uniform(0.5, 1.0))
            vow[a:b] = VOWELS[rng.integers(len(VOWELS))] * rng.uniform(0.9, 1.12)
            pitch[a:b] = 1 + contour * (k / count) + rng.uniform(-0.05, 0.05)
            pos += d * rng.uniform(0.85, 1.0)
        pos += rng.uniform(0.25, 1.4) * (1 - talk) / max(talk, 0.1) * 1.5
    # fill vowel gaps with the previous vowel so the filter never jumps to zero
    for i in range(1, nf):
        if vow[i, 0] == 0:
            vow[i] = vow[i - 1]
    vow[vow[:, 0] == 0] = VOWELS[0]
    ff = np.interp(t, np.arange(nf) * hop / SR, base * pitch)
    ph = np.cumsum(ff) / SR
    src = ((ph % 1) * 2 - 1) + 0.15 * rng.standard_normal(m)
    win = np.hanning(frame)
    freqs = np.fft.rfftfreq(frame, 1 / SR)
    out = np.zeros(m + frame)
    for i in range(nf):
        s = i * hop
        if amp[i] < 1e-3 or s >= N or s + frame > m:
            continue
        F = vow[i]
        mask = sum(w * np.exp(-0.5 * ((freqs - f) / bw) ** 2) for f, w, bw in zip(F, (1.0, 0.6, 0.3), (90, 130, 180)))
        seg = np.fft.irfft(np.fft.rfft(src[s:s + frame] * win) * mask, n=frame)
        out[s:s + frame] += seg * win * amp[i]
    if loop:
        out[:2 * frame] += out[N:N + 2 * frame]
    out = out[:N]
    return out / (np.abs(out).max() + 1e-12)


# ---------- machines ----------

def door_hiss(rng, dur=1.4, opening=True):
    # A pneumatic sliding door: a hiss of released air that swells and drops, the panel's soft rumble as it slides and a thump at the end stop.
    m = secs(dur + 0.5)
    t = np.arange(m) / SR
    hiss_env = smoothstep(t / 0.05) * np.exp(-t / (dur * 0.45))
    hiss = lfilt(rng.standard_normal(m), 1500, 11000, edge=0.6) * hiss_env
    hiss += lfilt(rng.standard_normal(m), 400, 2000, edge=0.6) * hiss_env * 0.4
    slide_env = smoothstep((t - 0.05) / 0.15) * smoothstep((dur - t) / 0.2)
    rumble = lfilt(rng.standard_normal(m), 60, 500, edge=0.8) * slide_env * 0.5
    servo = np.sin(2 * np.pi * np.cumsum(180 + 60 * smoothstep(t / dur)) / SR) * slide_env * 0.12
    x = hiss + rumble + servo
    x /= np.abs(x).max() + 1e-12
    stop = thud(rng, secs(0.3), f0=rng.uniform(90, 130), decay=0.05, noise_band=(100, 1500)) * 0.7
    at = secs(dur - 0.05)
    x[at:at + len(stop)] += stop[:m - at]
    return x / np.abs(x).max()


def boat_engine(rng, m, rate=7.5):
    # A small single-cylinder boat engine putting along: a firing pulse train at rate Hz with slight irregularity, each pulse a dull low knock, plus the exhaust's gurgle in water.
    out = np.zeros(m)
    L = secs(0.09)
    pos = rng.uniform(0, 1 / rate)
    while pos < m / SR:
        k = thud(rng, L, f0=rng.uniform(55, 70), decay=0.03, noise_band=(80, 900))
        add_wrap1(out, k * rng.uniform(0.7, 1.0), secs(pos))
        pos += (1 / rate) * rng.uniform(0.93, 1.07)
    gurgle = np.fft.irfft(np.fft.rfft(rng.standard_normal(m)) * band_mask(m, 150, 900), n=m)
    gurgle *= 0.5 + 0.5 * np.sin(2 * np.pi * rate * np.arange(m) / SR)
    return out + 0.15 * gurgle / (np.abs(gurgle).max() + 1e-12)
