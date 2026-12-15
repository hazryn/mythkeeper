import pytest

from app.voices import clone_path, list_voices, parse_voice_id, sample_path, slugify

from .conftest import needs_ffmpeg, tone_wav


def test_slugify_handles_polish_letters():
    assert slugify("Głos Żony Łucji") == "glos-zony-lucji"
    with pytest.raises(ValueError):
        slugify("!!!")


def test_parse_voice_id_rejects_path_tricks():
    assert parse_voice_id("piper:pl_PL-gosia-medium") == ("piper", "pl_PL-gosia-medium")
    for bad in ("clone:../etc/passwd", "clone:a/b", "openai:alloy", "piper:"):
        with pytest.raises(ValueError):
            parse_voice_id(bad)


def test_list_voices_marks_only_own_clones_deletable(dirs):
    piper, clones, _ = dirs
    (clones / "mk-narrator.wav").write_bytes(tone_wav(6))
    voices = {v.id: v for v in list_voices(piper, clones)}
    assert voices["clone:przemek"].deletable is False
    assert voices["clone:mk-narrator"].deletable is True
    assert voices["clone:mk-narrator"].name == "Narrator"
    assert clone_path(clones, "Narrator").name == "mk-narrator.wav"


def test_library_voices_are_described_and_resolve_to_their_samples(dirs):
    piper, clones, library = dirs
    voices = [v for v in list_voices(piper, clones, library) if v.kind == "library"]
    # Only samples on disk count; the copy in the clone folder is not listed twice.
    assert [(v.id, v.name, v.gender, v.register, v.deletable) for v in voices] == [
        ("clone:lib-k01-vox", "Kobieta, głos niski 1", "female", "low", False),
        ("clone:lib-m02-mls", "Mężczyzna, głos wysoki 2", "male", "high", False),
    ]
    assert not any(v.id == "clone:lib-k01-vox" and v.kind == "clone" for v in list_voices(piper, clones, library))
    assert sample_path(clones, library, "lib-k01-vox") == library / "k01-vox.wav"
    assert sample_path(clones, library, "przemek") == clones / "przemek.wav"


def test_library_voice_speaks_and_cannot_be_deleted(client):
    r = client.post("/tts", json={"text": "Dobry wieczór.", "voice": "clone:lib-m02-mls"})
    assert r.status_code == 200
    assert client.app_state.chatterbox.calls[-1][1] == "lib-m02-mls"
    assert client.post("/tts", json={"text": "x", "voice": "clone:lib-m03-vox"}).status_code == 404
    assert client.delete("/voices/clone:lib-m02-mls").status_code == 403


def test_voices_endpoint(client):
    ids = [v["id"] for v in client.get("/voices").json()["voices"]]
    assert "clone:przemek" in ids


@needs_ffmpeg
def test_upload_clone_converts_and_trims(client, dirs):
    _, clones, _ = dirs
    r = client.post("/voices", data={"name": "Żona"}, files={"file": ("sample.wav", tone_wav(1, voiced=False) + b"", "audio/wav")})
    assert r.status_code == 422  # silence only -> too short after trimming
    r = client.post("/voices", data={"name": "Żona"}, files={"file": ("sample.wav", tone_wav(8, rate=48000), "audio/wav")})
    assert r.status_code == 200, r.text
    assert r.json()["id"] == "clone:mk-zona"
    assert 7 <= r.json()["seconds"] <= 8.2
    assert (clones / "mk-zona.wav").exists()
    assert not list(clones.glob("*.tmp.wav"))


@needs_ffmpeg
def test_upload_clone_caps_length(client):
    r = client.post("/voices", data={"name": "dlugi"}, files={"file": ("sample.wav", tone_wav(30), "audio/wav")})
    assert r.status_code == 200
    assert r.json()["seconds"] <= 20.1


@needs_ffmpeg
def test_upload_clone_joins_several_recordings(client, dirs):
    _, clones, _ = dirs
    files = [("file", (f"part{i}.wav", tone_wav(4), "audio/wav")) for i in range(3)]
    r = client.post("/voices", data={"name": "gracz"}, files=files)
    assert r.status_code == 200, r.text
    # Three four-second recordings with short pauses between them, all of them kept.
    assert 12 <= r.json()["seconds"] <= 13.5
    assert (clones / "mk-gracz.wav").exists()
    assert not list(clones.glob("*.part*.wav")) and not list(clones.glob("*.tmp.wav"))


def test_delete_only_own_clones(client, dirs):
    _, clones, _ = dirs
    (clones / "mk-test.wav").write_bytes(tone_wav(6))
    assert client.delete("/voices/clone:przemek").status_code == 403
    assert client.delete("/voices/piper:pl_PL-gosia-medium").status_code == 403
    assert client.delete("/voices/clone:mk-test").status_code == 200
    assert not (clones / "mk-test.wav").exists()
    assert client.delete("/voices/clone:mk-test").status_code == 404


def _with_pause(seconds_each: float, pause: float, rate: int = 24000) -> bytes:
    """Two stretches of voice with silence between them, as a WAV."""
    import io
    import wave

    voiced = tone_wav(seconds_each, rate=rate)
    silent = tone_wav(pause, rate=rate, voiced=False)
    frames = b"".join(wave.open(io.BytesIO(w)).readframes(10**9) for w in (voiced, silent, voiced))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(frames)
    return buf.getvalue()


@needs_ffmpeg
def test_upload_clone_shortens_long_pauses(client):
    # 3 s of voice, 2.5 s of silence, 3 s of voice: the reference keeps the voice and only a short breath between.
    r = client.post("/voices", data={"name": "pauza"}, files={"file": ("sample.wav", _with_pause(3, 2.5), "audio/wav")})
    assert r.status_code == 200, r.text
    assert 6 <= r.json()["seconds"] <= 6.6


@needs_ffmpeg
def test_upload_clone_leaves_out_a_recording_of_the_room(client):
    import numpy as np

    quiet = np.frombuffer(tone_wav(4)[44:], dtype=np.int16) // 100  # about -50 dB: the room, not the player
    import io
    import wave

    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(quiet.astype(np.int16).tobytes())
    room = buf.getvalue()
    assert client.post("/voices", data={"name": "pokoj"}, files={"file": ("a.wav", room, "audio/wav")}).status_code == 422
    r = client.post("/voices", data={"name": "gracz"}, files=[("file", ("a.wav", room, "audio/wav")), ("file", ("b.wav", tone_wav(8), "audio/wav"))])
    assert r.status_code == 200, r.text
    assert 7 <= r.json()["seconds"] <= 8.2
