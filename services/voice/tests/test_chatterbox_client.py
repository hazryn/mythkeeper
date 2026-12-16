import httpx
import pytest

from app.tts import ChatterboxClient, TtsError

from .conftest import tone_wav


class FakeServer:
    """A Chatterbox server in memory: knows only the samples it was sent."""

    def __init__(self, up: bool = True):
        self.up = up
        self.samples: dict[str, bytes] = {}
        self.spoken: list[str] = []
        self.unloads = 0

    def handle(self, request: httpx.Request) -> httpx.Response:
        if not self.up:
            raise httpx.ConnectError("down", request=request)
        path = request.url.path
        if path == "/health":
            return httpx.Response(200, json={"ok": True, "loaded": True})
        if path == "/unload":
            self.unloads += 1
            return httpx.Response(200, json={"ok": True})
        if path.startswith("/voices/") and request.method == "PUT":
            self.samples[path.removeprefix("/voices/")] = request.content
            return httpx.Response(200, json={"ok": True})
        if path == "/speak":
            voice = httpx.Response(200, content=request.content).json()["voice"]
            if voice not in self.samples:
                return httpx.Response(404, json={"detail": "brak próbki"})
            self.spoken.append(voice)
            return httpx.Response(200, content=tone_wav(0.3))
        return httpx.Response(404)


def remote(tmp_path, server: FakeServer) -> ChatterboxClient:
    return ChatterboxClient(
        "http://192.168.1.20:8890", "/bin/false", tmp_path / "cb.log", lambda name: tmp_path / f"{name}.wav", transport=httpx.MockTransport(server.handle)
    )


def test_remote_server_gets_the_sample_on_first_use_and_only_once(tmp_path):
    (tmp_path / "mk-wiedzma.wav").write_bytes(tone_wav(6.0))
    server = FakeServer()
    client = remote(tmp_path, server)
    assert client.synthesize("Kto puka?", "mk-wiedzma").startswith(b"RIFF")
    client.synthesize("Kto puka o tej porze?", "mk-wiedzma")
    assert len(server.samples) == 1
    name = next(iter(server.samples))
    assert name.startswith("mk-wiedzma-") and server.samples[name] == (tmp_path / "mk-wiedzma.wav").read_bytes()
    assert server.spoken == [name, name]


def test_a_voice_recorded_again_is_never_played_from_the_old_copy(tmp_path):
    sample = tmp_path / "mk-wiedzma.wav"
    sample.write_bytes(tone_wav(6.0, freq=200))
    server = FakeServer()
    client = remote(tmp_path, server)
    client.synthesize("Raz.", "mk-wiedzma")
    sample.write_bytes(tone_wav(7.0, freq=320))
    client.synthesize("Dwa.", "mk-wiedzma")
    assert len(server.samples) == 2
    assert server.spoken[0] != server.spoken[1]


def test_remote_server_that_is_off_is_an_error_and_nothing_starts_here(tmp_path):
    (tmp_path / "mk-wiedzma.wav").write_bytes(tone_wav(6.0))
    client = remote(tmp_path, FakeServer(up=False))
    with pytest.raises(TtsError, match="not reachable"):
        client.synthesize("Kto tam?", "mk-wiedzma")
    assert client._proc is None


def test_remote_server_that_is_off_is_asked_again_only_after_a_while(tmp_path, monkeypatch):
    (tmp_path / "mk-wiedzma.wav").write_bytes(tone_wav(6.0))
    server = FakeServer(up=False)
    client = remote(tmp_path, server)
    asked = []
    real = client.healthy
    monkeypatch.setattr(client, "healthy", lambda: asked.append(1) or real())
    for _ in range(3):
        with pytest.raises(TtsError):
            client.synthesize("Kto tam?", "mk-wiedzma")
    assert len(asked) == 1
    server.up = True
    client._down_until = 0.0
    client.synthesize("Już jestem.", "mk-wiedzma")
    assert len(server.spoken) == 1


def test_remote_server_that_answered_is_not_asked_before_every_line(tmp_path, monkeypatch):
    (tmp_path / "mk-wiedzma.wav").write_bytes(tone_wav(6.0))
    server = FakeServer()
    client = remote(tmp_path, server)
    asked = []
    real = client.healthy
    monkeypatch.setattr(client, "healthy", lambda: asked.append(1) or real())
    for line in ("Kto tam?", "Otwieraj.", "Już idę."):
        client.synthesize(line, "mk-wiedzma")
    assert len(asked) == 1
    assert len(server.spoken) == 3


def test_remote_model_is_not_unloaded_for_the_gm(tmp_path):
    server = FakeServer()
    assert remote(tmp_path, server).unload() is False
    assert server.unloads == 0


def test_local_server_is_asked_by_plain_name(tmp_path):
    server = FakeServer()
    server.samples["jarek"] = b"RIFF"
    client = ChatterboxClient(
        "http://127.0.0.1:8890", "/bin/false", tmp_path / "cb.log", lambda name: tmp_path / f"{name}.wav", transport=httpx.MockTransport(server.handle)
    )
    client.synthesize("Dzień dobry.", "jarek")
    assert server.spoken == ["jarek"]
    assert client.unload() is True


def test_local_server_gets_a_library_sample_it_does_not_have(tmp_path):
    (tmp_path / "lib-k03-vox.wav").write_bytes(tone_wav(10.0))
    server = FakeServer()
    client = ChatterboxClient(
        "http://127.0.0.1:8890", "/bin/false", tmp_path / "cb.log", lambda name: tmp_path / f"{name}.wav", transport=httpx.MockTransport(server.handle)
    )
    client.synthesize("Dobry wieczór.", "lib-k03-vox")
    assert list(server.samples) == ["lib-k03-vox"]
    assert server.spoken == ["lib-k03-vox"]


def test_lines_are_read_in_the_order_they_came(tmp_path):
    import threading
    import time

    order: list[str] = []
    gate = threading.Event()

    class SlowServer(FakeServer):
        def handle(self, request):
            if request.url.path == "/speak":
                gate.wait(2)
                order.append(httpx.Response(200, content=request.content).json()["text"])
            return super().handle(request)

    (tmp_path / "narrator.wav").write_bytes(tone_wav(1.0))
    server = SlowServer()
    client = remote(tmp_path, server)
    server.samples[client._remote_name("narrator")] = b"x"
    threads = []
    for i in range(5):
        t = threading.Thread(target=client.synthesize, args=(f"line {i}", "narrator"))
        t.start()
        threads.append(t)
        time.sleep(0.05)
    gate.set()
    for t in threads:
        t.join(5)
    assert order == [f"line {i}" for i in range(5)]
