"""ffmpeg helpers: decode anything the browser records, prepare clone samples, apply pitch and tempo."""

import io
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np


class AudioError(Exception):
    pass


def _run(args: list[str], data: bytes | None = None) -> bytes:
    stdin = [] if data is not None else ["-nostdin"]
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", *stdin, *args],
        input=data,
        stdin=None if data is not None else subprocess.DEVNULL,
        capture_output=True,
        timeout=120,
    )
    if proc.returncode != 0:
        raise AudioError(proc.stderr.decode(errors="replace").strip() or "ffmpeg failed")
    return proc.stdout


def decode_pcm16k(data: bytes) -> np.ndarray:
    """Decode any container (webm/opus from MediaRecorder, wav, ogg, m4a) into mono float32 at 16 kHz for Whisper."""
    raw = _run(["-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], data)
    return np.frombuffer(raw, dtype=np.float32)


def duration_seconds(path: Path) -> float:
    proc = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)], capture_output=True, text=True)
    try:
        return float(proc.stdout.strip())
    except ValueError as e:
        raise AudioError("cannot read audio duration") from e


class QuietRecording(AudioError):
    """A recording whose loudest moment is far below speech close to a phone: the room, the TV across it or a covered microphone, not the player."""


# A player speaking into a phone peaks well above this; a recording that never gets there is the room, and normalising it would make its noise the voice.
MIN_PEAK_DB = -30.0


def peak_db(path: str) -> float:
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", path, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True, timeout=120)
    for line in proc.stderr.splitlines():
        if "max_volume:" in line:
            try:
                return float(line.split("max_volume:")[1].split("dB")[0])
            except ValueError:
                break
    raise AudioError("cannot measure the recording's level")


def prepare_clone_sample(data: bytes, target: Path, max_seconds: float) -> float:
    """Convert an uploaded recording into a clean 24 kHz mono WAV reference: trim silence at both ends, normalise loudness, shorten the pauses inside (Chatterbox copies a reference's long pauses and murmurs into every line it speaks), cap the length. A recording too quiet to hold the player's voice raises QuietRecording."""
    trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.2,areverse"
    # After normalising, every pause longer than 0.3 s inside the recording shrinks to 0.2 s.
    pauses = "silenceremove=stop_periods=-1:stop_duration=0.3:stop_threshold=-40dB:stop_silence=0.2"
    with tempfile.NamedTemporaryFile(suffix=".bin") as src:
        src.write(data)
        src.flush()
        peak = peak_db(src.name)
        if peak < MIN_PEAK_DB:
            raise QuietRecording(f"recording too quiet (peak {peak:.1f} dB)")
        target.parent.mkdir(parents=True, exist_ok=True)
        _run(
            [
                "-y",
                "-i",
                src.name,
                "-af",
                f"{trim},aresample=24000,loudnorm=I=-18:TP=-2,{pauses}",
                "-t",
                str(max_seconds),
                "-ac",
                "1",
                "-ar",
                "24000",
                "-c:a",
                "pcm_s16le",
                str(target),
            ]
        )
    return duration_seconds(target)


def join_clone_samples(parts: list[Path], target: Path, max_seconds: float) -> float:
    """Join prepared clone references (see prepare_clone_sample) into one, with a short pause between them, capped at max_seconds. Returns its length."""
    if len(parts) == 1:
        parts[0].replace(target)
        return duration_seconds(target)
    inputs: list[str] = []
    for p in parts:
        inputs += ["-i", str(p)]
    pause = "aevalsrc=0:d=0.35:s=24000"
    chains = []
    labels = []
    for i in range(len(parts)):
        chains.append(f"{pause}[p{i}]")
        labels.append(f"[{i}:a][p{i}]")
    graph = ";".join(chains) + ";" + "".join(labels) + f"concat=n={len(parts) * 2}:v=0:a=1[out]"
    _run(["-y", *inputs, "-filter_complex", graph, "-map", "[out]", "-t", str(max_seconds), "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", str(target)])
    return duration_seconds(target)


def apply_style(wav: bytes, pitch: float, speed: float) -> bytes:
    """Shift pitch by semitones and change tempo without changing pitch. Returns WAV. Identity when nothing to do."""
    if abs(pitch) < 0.01 and abs(speed - 1.0) < 0.01:
        return wav
    filters = []
    if abs(pitch) >= 0.01:
        filters.append(f"rubberband=pitch={2 ** (pitch / 12):.5f}:formant=preserved")
    if abs(speed - 1.0) >= 0.01:
        filters.append(f"atempo={max(0.5, min(speed, 2.0)):.3f}")
    with wave.open(io.BytesIO(wav)) as src:
        rate = src.getframerate()
    # A WAV written to a pipe has no valid length in its header, so take raw PCM back and wrap it ourselves.
    pcm = _run(["-i", "pipe:0", "-af", ",".join(filters), "-ac", "1", "-ar", str(rate), "-f", "s16le", "pipe:1"], wav)
    return pcm_to_wav(pcm, rate)


# The sound of a people laid over a line, kept light so every word stays clear. Keys match VOICE_COLORS in the engine.
COLORS: dict[str, str] = {
    # Durn: a stone hall, short early echoes and a fuller low end.
    "stone": "aecho=0.8:0.7:35|70:0.22|0.14,lowshelf=f=150:g=3",
    # Fenr: a bigger chest and a rumble in the throat.
    "growl": "rubberband=pitch=0.96:formant=shifted,equalizer=f=180:t=q:w=1.2:g=4",
    # Skaari: sharper sibilants, a thinner body.
    "hiss": "highpass=f=120,equalizer=f=6500:t=q:w=1.4:g=6",
    # Kavi: a small frame.
    "small": "rubberband=pitch=1.04:formant=shifted,highpass=f=160",
    # Veyr: the second voice, quieter and a moment late.
    "twin": "asplit[a][b];[b]adelay=70,volume=0.35,highpass=f=300[c];[a][c]amix=inputs=2:normalize=0",
    # Nyrath: cold and far, as in a deep cave.
    "cold": "highpass=f=140,aecho=0.8:0.6:120|240:0.2|0.11",
    # Selkar: a wavering, wet voice.
    "wet": "chorus=0.6:0.9:45:0.35:0.3:1.8,lowpass=f=5200",
    # Aeliri: light, from a high hall.
    "airy": "aecho=0.8:0.5:90|180:0.16|0.09,highshelf=f=5000:g=3",
    # Sylvar: warm and dull, like a knock on a trunk.
    "wood": "equalizer=f=400:t=q:w=1:g=3,lowpass=f=6000",
}


def apply_color(wav: bytes, color: str | None) -> bytes:
    """Lay a people's sound (see COLORS) over a WAV. Identity for no colour or one this service does not know."""
    chain = COLORS.get(color or "")
    if not chain:
        return wav
    with wave.open(io.BytesIO(wav)) as src:
        rate = src.getframerate()
    pcm = _run(["-i", "pipe:0", "-af", chain, "-ac", "1", "-ar", str(rate), "-f", "s16le", "pipe:1"], wav)
    return pcm_to_wav(pcm, rate)


def pcm_to_wav(pcm: bytes, rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()
