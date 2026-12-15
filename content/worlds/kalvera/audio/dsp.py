#!/usr/bin/env python3
# Shared signal helpers for the Kalvera audio scripts (generate_ambience.py, generate_sfx.py, render_music.py). Most of them are copied from content/worlds/eryndor/audio/generate_ambience.py and amb-undercroft.py, so the Kalvera pack builds on its own.
# Seamless loops by construction: beds are periodic over the loop (noise shaped in the frequency domain of the whole loop, modulators made only of whole-loop harmonics), events are added modulo the loop length, steady tones sit on whole-loop harmonics and reverb is a circular convolution.
# Loudness is set with one static gain measured by ffmpeg ebur128, so no dynamic processor ever touches the seam.
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np

SR = 48000
HERE = Path(__file__).resolve().parent
_TMP = None


def tmpdir():
    global _TMP
    if _TMP is None:
        _TMP = Path(tempfile.mkdtemp(prefix="mk-kalvera-"))
    return _TMP


def cleanup():
    import shutil
    if _TMP is not None:
        shutil.rmtree(_TMP, ignore_errors=True)


# ---------- basic helpers ----------

def secs(n):
    return int(round(n * SR))


def db(g):
    return 10 ** (g / 20)


def pan2(x, p):
    # Equal-power pan of a mono signal, p in [-1, 1].
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)])


def width(x, w):
    # Narrow (w < 1) or widen the stereo image of a stereo signal.
    mid = (x[0] + x[1]) / 2
    side = (x[0] - x[1]) / 2 * w
    return np.stack([mid + side, mid - side])


def smoothstep(u):
    u = np.clip(u, 0, 1)
    return u * u * (3 - 2 * u)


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


def lfilt(x, lo=None, hi=None, edge=0.25):
    # The same filter for one-shots: padded first, so nothing wraps from the tail into the attack.
    n = x.shape[-1]
    pad = [(0, 0)] * (x.ndim - 1) + [(0, secs(0.25))]
    return ffilt(np.pad(x, pad), lo, hi, edge)[..., :n]


def peak_eq(x, f0, gain_db, q_oct=0.3):
    # A smooth bell boost or cut in the frequency domain (circular), q given as a width in octaves.
    n = x.shape[-1]
    f = np.fft.rfftfreq(n, 1 / SR)
    with np.errstate(divide="ignore"):
        d = (np.log2(np.maximum(f, 1e-3)) - np.log2(f0)) / q_oct
    g = db(gain_db * np.exp(-0.5 * d ** 2))
    return np.fft.irfft(np.fft.rfft(x, axis=-1) * g, n=n, axis=-1)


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


def loop_freq(f, n):
    # Round a frequency to the nearest whole-loop harmonic, so a steady tone meets itself at the seam.
    length = n / SR
    return round(f * length) / length


def add_wrap(buf, ev, start):
    # Add a stereo event into a stereo loop buffer, wrapping around the end.
    n = buf.shape[1]
    start = int(start) % n
    m = ev.shape[1]
    while m > 0:
        take = min(m, n - start)
        buf[:, start:start + take] += ev[:, ev.shape[1] - m:ev.shape[1] - m + take]
        m -= take
        start = 0


def add_wrap1(buf, ev, start):
    # Add a mono event into a mono loop buffer, wrapping around the end.
    idx = (int(start) + np.arange(len(ev))) % len(buf)
    buf[idx] += ev


def spaced_starts(rng, n, count, gap):
    # Start times (s) of count events with random gaps scaled to fill the loop exactly, so the gap across the seam is as natural as the others.
    gaps = rng.uniform(*gap, count)
    gaps *= (n / SR) / gaps.sum()
    return rng.uniform(0, 2) + np.concatenate([[0], np.cumsum(gaps)[:-1]])


def damped_modes(rng, length, freqs, decays, amps=None, attack=0.002):
    # A struck resonator: a sum of exponentially decaying sines with random phases and a short soft attack.
    t = np.arange(length) / SR
    amps = np.ones(len(freqs)) if amps is None else amps
    k = np.zeros(length)
    for f, d, a in zip(freqs, decays, amps):
        k += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi)) * np.exp(-t / d)
    return k * (1 - np.exp(-t / attack))


def grains(rng, count, length, lo, hi):
    # A bank of short band-limited noise grains used as raindrops, crackles and clicks.
    g = ffilt(rng.standard_normal((count, length * 4)), lo, hi)[:, length:2 * length]
    return g / (np.abs(g).max(axis=1, keepdims=True) + 1e-12)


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


def reverb_bus(rng, x, rt60, wet, lo=150, hi=5000):
    return x + wet * conv_circ(x, reverb_ir(rng, min(rt60 * 1.5, 6), rt60, lo, hi))


# ---------- I/O and loudness ----------

def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.astype(np.float64)


def write_wav(x, path):
    pcm = np.clip(x.T, -1, 1).astype(np.float32).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_f32le", str(path)], input=pcm, check=True)


def measure(path):
    # Integrated loudness (LUFS) and true peak (dBTP) of a file, with ffmpeg ebur128.
    err = subprocess.run(["ffmpeg", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    summary = err[err.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", summary).group(1))
    tp = float(re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", summary).group(1))
    return i, tp


def loudness(x):
    p = tmpdir() / "meas.wav"
    k = np.abs(x).max() + 1e-12
    write_wav(x * (0.5 / k), p)
    i, tp = measure(p)
    corr = 20 * np.log10(k / 0.5)
    return i + corr, tp + corr


def lvl(x, lufs):
    # Bring a layer to a loudness, before it is mixed.
    i, _ = loudness(x)
    return x * db(lufs - i)


def normalise(x, target, tp_ceiling=-1.5):
    i, tp = loudness(x)
    g = target - i
    if tp + g > tp_ceiling:
        print(f"    peak limited: wanted {g:+.1f} dB, true peak would be {tp + g:.1f} dBTP")
        g = tp_ceiling - tp
    return x * db(g)


def soft_limit(x, ceiling, release=0.05, circular=False):
    # A plain peak limiter: instant attack on a 1 ms look-ahead window, exponential release. With circular=True (for loops) the gain is computed over the last second of the loop followed by the whole loop and only the second part is kept, so the gain at the start of the loop carries on from its end and the seam stays intact.
    n = x.shape[1]
    k = secs(0.001)
    head = min(secs(1.0), n) if circular else 0
    y = np.concatenate([x[:, n - head:], x, x[:, :k]], axis=1) if circular else x
    env = np.max(np.abs(y), axis=0)
    peak = np.max(np.lib.stride_tricks.sliding_window_view(np.pad(env, (k, k)), 2 * k + 1), axis=1)[:len(env)]
    want = np.minimum(1.0, ceiling / np.maximum(peak, 1e-12))
    a = np.exp(-1 / (release * SR))
    g = np.empty_like(want)
    cur = 1.0
    for i, w in enumerate(want):
        cur = w if w < cur else w + (cur - w) * a
        g[i] = cur
    return x * g[head:head + n]


def normalise_limited(x, target, tp_ceiling=-1.5, circular=False):
    # Loudness gain first, then the limiter takes the peaks that would cross the ceiling, then a final static trim; for transient one-shots (gunshot, dice, reload, drum stingers) and, with circular=True, for loops whose drum hits keep them under the target.
    for _ in range(3):
        i, _ = loudness(x)
        x = soft_limit(x * db(target - i), db(tp_ceiling - 1.0), circular=circular)
    return normalise(x, target, tp_ceiling)


def encode(x, name, out_dir=HERE):
    wav = tmpdir() / f"{name}.wav"
    write_wav(x, wav)
    out = Path(out_dir) / f"{name}.ogg"
    # bitexact: no random Ogg serial number or encoder tag, so a rebuild gives byte-identical files
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-ar", str(SR), "-ac", "2", "-c:a", "libvorbis", "-q:a", "5", "-fflags", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1", str(out)], check=True)
    i, tp = measure(out)
    print(f"  {out.name}: {x.shape[1] / SR:.2f} s, {i:.1f} LUFS, {tp:.1f} dBTP, {out.stat().st_size / 1e6:.2f} MB")
    return out


def fade_out(x, seconds, curve=2.0):
    # Cosine-shaped fade at the end of a one-shot.
    n = secs(seconds)
    x = x.copy()
    x[..., -n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** curve
    return x


def finish_oneshot(x, thresh_db=-45, tail_db=-50, fade_in=0.004, fade=0.15):
    # The shape of sa3_cues.py's finish(): leading silence off (above thresh_db relative to the peak), trailing silence off (below tail_db), a tiny fade in and a short fade out.
    env = np.max(np.abs(x), axis=0)
    peak = env.max() + 1e-12
    on = np.where(env > peak * db(thresh_db))[0]
    off = np.where(env > peak * db(tail_db))[0]
    a = max(0, on[0] - secs(0.002))
    b = min(x.shape[1], off[-1] + secs(0.05))
    y = x[:, a:b].copy()
    fi = secs(fade_in)
    y[:, :fi] *= np.linspace(0, 1, fi)
    return fade_out(y, min(fade, y.shape[1] / SR / 3))


def seam_check(path, expected=None):
    # Decodes a loop and prints the seam: last vs first sample, the level of the last and first 50 ms, DC offset and a self-concatenated check (high-band level around the junction of two copies played back to back vs the rest of the file).
    x = load(path)
    n = x.shape[1]
    step = np.abs(np.diff(x, axis=1))
    seam = np.abs(x[:, -1] - x[:, 0])
    w = secs(0.05)

    def rms_db(y):
        return 20 * np.log10(np.sqrt(np.mean(y ** 2)) + 1e-12)

    exp = f", expected {expected}" if expected else ""
    print(f"  decoded: {n} samples ({n / SR:.3f} s){exp}")
    for c, name in enumerate(("L", "R")):
        print(f"  {name}: last {x[c, -1]:+.5f}, first {x[c, 0]:+.5f}, jump {seam[c]:.5f} (sample-to-sample median {np.median(step[c]):.5f}, p99 {np.percentile(step[c], 99):.5f})")
    print(f"  RMS last 50 ms {rms_db(x[:, -w:]):.1f} dBFS, first 50 ms {rms_db(x[:, :w]):.1f} dBFS, whole file {rms_db(x):.1f} dBFS; DC L {x[0].mean():+.6f}, R {x[1].mean():+.6f}")
    xx = np.concatenate([x, x], axis=1)
    hp = np.diff(xx, axis=1).mean(axis=0)
    win = secs(0.01)
    rms = 20 * np.log10(np.sqrt(np.mean(hp[:len(hp) // win * win].reshape(-1, win) ** 2, axis=1)) + 1e-12)
    j = n // win
    around = rms[j - 1:j + 2].max()
    print(f"  self-concatenated: high band around the junction {around:.1f} dB, file median {np.median(rms):.1f} dB, p99 {np.percentile(rms, 99):.1f} dB")
    return seam.max(), np.percentile(step, 99)
