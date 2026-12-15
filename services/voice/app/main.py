"""Mythkeeper voice service (port 5062). Called only by the API, never by browsers."""

import logging
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .audio import AudioError, QuietRecording, apply_color, apply_style, decode_pcm16k, join_clone_samples, prepare_clone_sample
from .config import Settings, settings
from .names import Dictionary, NameFixer
from .stt import Engine, make_engine
from .tts import ChatterboxClient, PiperEngine, TtsError
from .voices import CLONE_PREFIX, clone_path, list_voices, parse_voice_id, sample_path
from .wiki import WikiMatcher

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("voice")


class TtsBody(BaseModel):
    text: str = Field(min_length=1, max_length=1200)
    voice: str
    speed: float = Field(1.0, ge=0.5, le=2.0)
    pitch: float = Field(0.0, ge=-12, le=12)
    exaggeration: float = Field(0.5, ge=0, le=2)
    # Piper voice, with its own style, to use when a clone cannot be synthesized (no VRAM left next to the GM model, the clone server is off).
    fallback: str | None = None
    fallback_speed: float | None = Field(None, ge=0.5, le=2.0)
    fallback_pitch: float | None = Field(None, ge=-12, le=12)
    # A people's sound laid over the line (see audio.COLORS); unknown names are ignored.
    color: str | None = Field(None, max_length=20)


class WikiPage(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    text: str = Field(min_length=1, max_length=4000)


class WikiMatchBody(BaseModel):
    pages: list[WikiPage] = Field(max_length=2000)
    lines: list[str] = Field(max_length=12)
    limit: int = Field(2, ge=1, le=10)


def _piper_fallback(voice: str | None) -> str | None:
    if not voice:
        return None
    try:
        kind, name = parse_voice_id(voice)
    except ValueError:
        return None
    return name if kind == "piper" else None


def create_app(
    cfg: Settings = settings,
    transcriber: Engine | None = None,
    piper: PiperEngine | None = None,
    chatterbox: ChatterboxClient | None = None,
    wiki: WikiMatcher | None = None,
) -> FastAPI:
    clones = chatterbox or ChatterboxClient(
        cfg.chatterbox_url,
        cfg.chatterbox_cmd,
        Path(__file__).resolve().parents[1] / "logs" / "chatterbox.log",
        lambda name: sample_path(cfg.clone_dir, cfg.library_dir, name),
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # The first player's line should not wait for the model to load.
        warmup = getattr(stt, "warmup", None)
        if warmup:
            threading.Thread(target=warmup, name="stt-warmup", daemon=True).start()
        if pages.available:
            threading.Thread(target=pages.warmup, name="wiki-warmup", daemon=True).start()
        yield
        clones.stop()

    app = FastAPI(title="Mythkeeper voice", lifespan=lifespan)
    stt = transcriber or make_engine(cfg.stt_engine, cfg.canary_model, cfg.whisper_model, cfg.whisper_device, cfg.whisper_compute, cfg.stt_threads)
    names = NameFixer(Dictionary(cfg.hunspell_dict))
    pages = wiki or WikiMatcher(cfg.wiki_models_dir, cfg.wiki_threads)
    piper_engine = piper or PiperEngine(cfg.piper_dir)
    app.state.stt, app.state.piper, app.state.chatterbox = stt, piper_engine, clones

    @app.get("/health")
    def health():
        return {"ok": True, "stt": {"model": stt.model_name, "loaded": stt.loaded}, "chatterbox": clones.healthy() is not None, "wiki": {"available": pages.available, "loaded": pages.loaded}}

    @app.post("/stt")
    def transcribe(file: UploadFile = File(...), hint: str = Form("")):
        data = file.file.read()
        if not data:
            raise HTTPException(400, "empty recording")
        try:
            pcm = decode_pcm16k(data)
        except AudioError as e:
            raise HTTPException(422, f"cannot decode audio: {e}") from e
        if len(pcm) < 16000 * 0.3:
            return {"text": "", "audioSeconds": round(len(pcm) / 16000, 2), "ms": 0, "model": stt.model_name}
        heard = stt.transcribe(pcm, hint[:500])
        # Whisper only reads the hint's first tokens; the name fix gets the whole list.
        heard["text"] = names.fix(heard["text"], hint[:4000])
        return heard

    @app.post("/wiki/match")
    def wiki_match(body: WikiMatchBody):
        """The wiki pages the last lines are about, found by meaning: an empty list when the models are not there."""
        t = time.perf_counter()
        found = pages.match([(p.id, p.text) for p in body.pages], body.lines, body.limit)
        return {"pages": found, "ms": round((time.perf_counter() - t) * 1000)}

    @app.get("/voices")
    def voices():
        return {"voices": [v.to_dict() for v in list_voices(cfg.piper_dir, cfg.clone_dir, cfg.library_dir)]}

    @app.post("/voices")
    def add_voice(name: str = Form(..., min_length=1, max_length=40), file: list[UploadFile] = File(...)):
        """Makes a clone from one recording, or from several joined (a player's short phone recordings add up to a usable reference)."""
        try:
            target = clone_path(cfg.clone_dir, name)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        tmp = target.with_suffix(".tmp.wav")
        parts = [target.with_suffix(f".part{i}.wav") for i in range(len(file))]
        try:
            kept: list[Path] = []
            for upload, part in zip(file, parts):
                try:
                    prepare_clone_sample(upload.file.read(), part, cfg.max_clone_seconds)
                    kept.append(part)
                except QuietRecording as e:
                    # One of a player's recordings caught only the room: the others still make the voice.
                    if len(file) == 1:
                        raise
                    log.info("clone %s: one recording left out, %s", name, e)
            if not kept:
                raise AudioError("every recording was too quiet")
            seconds = join_clone_samples(kept, tmp, cfg.max_clone_seconds)
        except AudioError as e:
            tmp.unlink(missing_ok=True)
            raise HTTPException(422, f"cannot process recording: {e}") from e
        finally:
            for part in parts:
                part.unlink(missing_ok=True)
        if seconds < cfg.min_clone_seconds:
            tmp.unlink(missing_ok=True)
            raise HTTPException(422, f"recording too short after trimming silence ({seconds:.1f}s), need at least {cfg.min_clone_seconds:.0f}s")
        tmp.replace(target)
        return {"id": f"clone:{target.stem}", "kind": "clone", "name": name, "deletable": True, "seconds": round(seconds, 1)}

    @app.delete("/voices/{voice_id}")
    def delete_voice(voice_id: str):
        try:
            kind, name = parse_voice_id(voice_id)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        if kind != "clone" or not name.startswith(CLONE_PREFIX):
            raise HTTPException(403, "only voices recorded in Mythkeeper can be deleted")
        path = cfg.clone_dir / f"{name}.wav"
        if not path.exists():
            raise HTTPException(404, "voice not found")
        path.unlink()
        return {"ok": True}

    @app.post("/tts")
    def tts(body: TtsBody):
        try:
            kind, name = parse_voice_id(body.voice)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        try:
            if kind == "piper":
                wav = piper_engine.synthesize(body.text, name, body.speed)
                wav = apply_style(wav, body.pitch, 1.0)
            else:
                if not sample_path(cfg.clone_dir, cfg.library_dir, name).exists():
                    raise HTTPException(404, f"unknown clone voice {name}")
                try:
                    wav = clones.synthesize(body.text, name, body.exaggeration)
                    wav = apply_style(wav, body.pitch, body.speed)
                except TtsError as e:
                    fallback = _piper_fallback(body.fallback)
                    if fallback is None:
                        raise
                    log.warning("clone %s failed (%s), speaking with %s", name, e, body.fallback)
                    speed = body.speed if body.fallback_speed is None else body.fallback_speed
                    pitch = body.pitch if body.fallback_pitch is None else body.fallback_pitch
                    wav = apply_color(apply_style(piper_engine.synthesize(body.text, fallback, speed), pitch, 1.0), body.color)
                    return Response(content=wav, media_type="audio/wav", headers={"x-voice-fallback": "1"})
        except TtsError as e:
            raise HTTPException(502, str(e)) from e
        except AudioError as e:
            raise HTTPException(500, f"audio post-processing failed: {e}") from e
        try:
            wav = apply_color(wav, body.color)
        except AudioError as e:
            # A colouring is flavour: a line without it beats no line.
            log.warning("colour %s not applied: %s", body.color, e)
        return Response(content=wav, media_type="audio/wav")

    @app.post("/clones/unload")
    def clones_unload():
        return {"ok": True, "unloaded": clones.unload()}

    return app


app = create_app()
