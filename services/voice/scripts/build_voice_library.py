"""Builds a library of Polish reference voices for cloning (Chatterbox, or a timbre converter) from open speech corpora.

Sources: VoxPopuli PL (CC0, European Parliament speeches, gender labelled) and Multilingual LibriSpeech PL (CC BY 4.0, LibriVox audiobooks). For each speaker the cleanest clips are joined into one 10-18 s sample, loudness-normalised, and described by gender, median pitch and register, so a game can cast "an old deep man" or "a bright young woman" without anyone listening to all of them first.

Input: the Polish Parquet shards of both corpora from Hugging Face, file names as in SOURCES below, in one folder. Output: <id>.wav samples and library.json, the folder the voice service reads as LIBRARY_VOICES_DIR.

Usage: uv run --with pyarrow --with numpy --with soundfile --with librosa python scripts/build_voice_library.py CORPUS_DIR [--out DIR] [--limit 100]
"""

import argparse
import io
import json
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import soundfile as sf

ROOT = Path(__file__).resolve().parents[3]
SR = 16000
TARGET_S, MAX_S, MIN_S = 12.0, 18.0, 8.0
GAP = np.zeros(int(0.3 * SR), dtype=np.float32)

SOURCES = [
    ("vox", "vox-test-00000-of-00001.parquet", "CC0-1.0", "VoxPopuli"),
    ("vox", "vox-validation-00000-of-00001.parquet", "CC0-1.0", "VoxPopuli"),
    ("vox", "vox-train-00000-of-00006.parquet", "CC0-1.0", "VoxPopuli"),
    ("mls", "mls-dev-00000-of-00001.parquet", "CC-BY-4.0", "Multilingual LibriSpeech (LibriVox)"),
    ("mls", "mls-test-00000-of-00001.parquet", "CC-BY-4.0", "Multilingual LibriSpeech (LibriVox)"),
    ("mls", "mls-9_hours-00000-of-00001.parquet", "CC-BY-4.0", "Multilingual LibriSpeech (LibriVox)"),
]


def decode(audio: dict) -> np.ndarray | None:
    try:
        x, sr = sf.read(io.BytesIO(audio["bytes"]), dtype="float32", always_2d=True)
    except (RuntimeError, TypeError, KeyError):  # soundfile's LibsndfileError is a RuntimeError
        return None
    x = x.mean(axis=1)
    if sr != SR:
        x = np.interp(np.linspace(0, len(x), int(len(x) * SR / sr), endpoint=False), np.arange(len(x)), x).astype(np.float32)
    return x


def frames(x: np.ndarray, n: int = 400, hop: int = 160) -> np.ndarray:
    k = 1 + max(0, (len(x) - n) // hop)
    idx = np.arange(n)[None, :] + hop * np.arange(k)[:, None]
    return x[idx]


def quality(x: np.ndarray) -> dict:
    """Crude but robust: speech-to-floor ratio from frame energies, clipping, and how much of the clip is speech."""
    e = 10 * np.log10((frames(x) ** 2).mean(axis=1) + 1e-10)
    floor, loud = np.percentile(e, 10), np.percentile(e, 90)
    return {"snr": float(loud - floor), "clip": float((np.abs(x) > 0.98).mean()), "speech": float((e > floor + 12).mean()), "dur": len(x) / SR}


def pitch(x: np.ndarray) -> float | None:
    """Median F0 of the voiced frames (pYIN, 60-400 Hz): robust against the octave errors a plain autocorrelation makes on loud speech."""
    import librosa

    f0, voiced, _ = librosa.pyin(x, fmin=60, fmax=400, sr=SR, frame_length=1024, hop_length=320)
    f0 = f0[voiced & ~np.isnan(f0)]
    return float(np.median(f0)) if len(f0) >= 20 else None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("corpus", type=Path, help="folder with the Parquet shards")
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "voices" / "library")
    ap.add_argument("--limit", type=int, default=100)
    args = ap.parse_args()
    out = args.out

    speakers: dict[str, dict] = defaultdict(lambda: {"clips": [], "genders": []})
    for kind, file, licence, corpus in SOURCES:
        path = args.corpus / file
        if not path.exists():
            continue
        pf = pq.ParquetFile(path)
        for batch in pf.iter_batches(batch_size=64):
            rows = batch.to_pylist()
            for r in rows:
                sid = f"{kind}-{r['speaker_id']}"
                s = speakers[sid]
                s.update(kind=kind, licence=licence, corpus=corpus, speaker=str(r["speaker_id"]))
                if r.get("gender"):
                    s["genders"].append(r["gender"])
                if len(s["clips"]) >= 12:
                    continue
                x = decode(r["audio"])
                if x is None or not 2.5 <= len(x) / SR <= 16:
                    continue
                q = quality(x)
                if q["clip"] > 0.001 or q["snr"] < 25 or q["speech"] < 0.55:
                    continue
                s["clips"].append((q["snr"], x))
        print(f"{file}: {len(speakers)} speakers so far", flush=True)

    entries = []
    for sid, s in speakers.items():
        clips = sorted(s["clips"], key=lambda c: -c[0])
        parts, total = [], 0.0
        for _, x in clips:
            if total >= TARGET_S:
                break
            if total + len(x) / SR > MAX_S:
                continue
            parts += [x, GAP]
            total += len(x) / SR + len(GAP) / SR
        if total < MIN_S:
            continue
        wav = np.concatenate(parts[:-1])
        f0 = pitch(wav)
        if f0 is None:
            continue
        labelled = max(set(s["genders"]), key=s["genders"].count) if s["genders"] else None
        gender = labelled if labelled in ("male", "female") else ("female" if f0 >= 165 else "male")
        entries.append(
            {
                "sid": sid,
                "wav": wav,
                "f0": f0,
                "gender": gender,
                "snr": float(np.mean([c[0] for c in clips[:4]])),
                **{k: s[k] for k in ("kind", "licence", "corpus", "speaker")},
            }
        )

    # Prefer the cleanest, keep a balance: audiobook narrators first (they act), then the best of each gender, women not crowded out by the parliament's majority.
    entries.sort(key=lambda e: -e["snr"])
    women = [e for e in entries if e["gender"] == "female"]
    men = [e for e in entries if e["gender"] == "male"]
    take_w = min(len(women), args.limit // 2)
    chosen = women[:take_w] + men[: args.limit - take_w]

    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.wav"):
        old.unlink()
    meta = []
    for g in ("female", "male"):
        group = sorted([e for e in chosen if e["gender"] == g], key=lambda e: e["f0"])
        for i, e in enumerate(group):
            third = i * 3 // max(1, len(group))
            register = ("low", "mid", "high")[third]
            vid = f"{'k' if g == 'female' else 'm'}{i + 1:02d}-{e['kind']}"
            raw = out / f"{vid}.raw.wav"
            sf.write(raw, e["wav"], SR)
            dst = out / f"{vid}.wav"
            subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-y", "-i", raw, "-af", "highpass=f=70,loudnorm=I=-20:TP=-2:LRA=11", "-ar", "24000", "-ac", "1", dst],
                check=True,
            )
            raw.unlink()
            meta.append(
                {
                    "id": vid,
                    "file": dst.name,
                    "gender": g,
                    "register": register,
                    "f0": round(e["f0"]),
                    "seconds": round(len(e["wav"]) / SR, 1),
                    "snr": round(e["snr"], 1),
                    "corpus": e["corpus"],
                    "speaker": e["speaker"],
                    "licence": e["licence"],
                }
            )
    (out / "library.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    print(
        f"{len(meta)} voices: {sum(m['gender'] == 'female' for m in meta)} women, {sum(m['gender'] == 'male' for m in meta)} men; candidates {len(entries)} ({len(women)} women)"
    )


if __name__ == "__main__":
    main()
