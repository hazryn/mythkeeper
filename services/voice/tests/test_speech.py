import io
import wave

from .conftest import needs_ffmpeg, needs_piper, tone_wav


def _seconds(wav: bytes) -> float:
    with wave.open(io.BytesIO(wav)) as w:
        return w.getnframes() / w.getframerate()


@needs_piper
def test_piper_tts_speaks_polish(client):
    r = client.post("/tts", json={"text": "Nie powinna była zgasnąć.", "voice": "piper:pl_PL-gosia-medium"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "audio/wav"
    assert 0.8 < _seconds(r.content) < 5


@needs_piper
@needs_ffmpeg
def test_piper_speed_and_pitch(client):
    base = client.post("/tts", json={"text": "Płacicie z góry, bo umarli nie płacą.", "voice": "piper:pl_PL-gosia-medium"}).content
    fast = client.post("/tts", json={"text": "Płacicie z góry, bo umarli nie płacą.", "voice": "piper:pl_PL-gosia-medium", "speed": 1.5, "pitch": 4}).content
    assert _seconds(fast) < _seconds(base) * 0.85


def test_clone_tts_goes_to_chatterbox(client):
    r = client.post("/tts", json={"text": "Witajcie w Brzezinach.", "voice": "clone:przemek", "exaggeration": 0.8})
    assert r.status_code == 200
    assert client.app_state.chatterbox.calls == [("Witajcie w Brzezinach.", "przemek", 0.8)]


def test_tts_errors(client):
    assert client.post("/tts", json={"text": "x", "voice": "clone:nikt"}).status_code == 404
    assert client.post("/tts", json={"text": "x", "voice": "piper:nie-ma"}).status_code == 502
    assert client.post("/tts", json={"text": "x", "voice": "bad"}).status_code == 422
    assert client.post("/tts", json={"text": "", "voice": "piper:pl_PL-gosia-medium"}).status_code == 422


@needs_ffmpeg
def test_stt_decodes_and_passes_hint(client):
    r = client.post("/stt", data={"hint": "Mira, Brzeziny"}, files={"file": ("a.wav", tone_wav(2, rate=48000), "audio/wav")})
    assert r.status_code == 200
    assert r.json()["text"] == "Podchodzę do Miry."
    assert client.app_state.stt.calls == [(32000, "Mira, Brzeziny")]


@needs_ffmpeg
def test_stt_rejects_garbage_and_ignores_clicks(client):
    assert client.post("/stt", files={"file": ("a.webm", b"not audio at all", "audio/webm")}).status_code == 422
    r = client.post("/stt", files={"file": ("a.wav", tone_wav(0.1), "audio/wav")})
    assert r.json()["text"] == ""


@needs_piper
@needs_ffmpeg
def test_clone_falls_back_to_piper_when_chatterbox_fails(client):
    client.app_state.chatterbox.fail = "chatterbox error 500: CUDA out of memory"
    r = client.post("/tts", json={"text": "Nie powinna była zgasnąć.", "voice": "clone:przemek", "fallback": "piper:pl_PL-gosia-medium"})
    assert r.status_code == 200
    assert r.headers["x-voice-fallback"] == "1"
    assert r.content[:4] == b"RIFF"


def test_clone_failure_without_fallback_is_a_502(client):
    client.app_state.chatterbox.fail = "chatterbox error 500: CUDA out of memory"
    r = client.post("/tts", json={"text": "Cisza.", "voice": "clone:przemek"})
    assert r.status_code == 502
    assert "out of memory" in r.json()["detail"]


def test_clones_unload_frees_the_model(client):
    r = client.post("/clones/unload")
    assert r.json() == {"ok": True, "unloaded": True}
    assert client.app_state.chatterbox.unloads == 1
