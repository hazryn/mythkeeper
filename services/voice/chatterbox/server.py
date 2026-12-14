#!/usr/bin/env python3
"""Chatterbox Multilingual TTS behind a small HTTP server (port 8890). The voice service starts it on demand, or talks to it on a second machine with its own GPU.

- POST /speak {"text": str, "language": "pl", "voice": "<name>"} -> WAV. voice is a file name (without .wav) in CHATTERBOX_VOICES_DIR (a ~10 s sample to clone); none or unknown = the model's default voice.
- GET /voices -> {"voices": [...]}
- GET /health -> {"ok": true, "loaded": bool}
- POST /unload -> frees the VRAM at once
- PUT /voices/<name> (body: WAV) -> stores a sample, for a server on another machine than the one that keeps the samples

Environment: CHATTERBOX_HOST (default 127.0.0.1; 0.0.0.0 on a second machine in the home network), CHATTERBOX_PORT (8890), CHATTERBOX_VOICES_DIR (default: voices/ next to this file), CHATTERBOX_IDLE_UNLOAD_S (300; 0 = the model stays in VRAM, when the card is its own).

The model loads on the first /speak (~30-60 s) and leaves the VRAM after 5 minutes idle, so it does not fight the other models for 11 GB on an RTX 2080 Ti.

Needs its own environment with chatterbox-tts (it pins torch): see requirements.txt next to this file.
"""

import gc
import io
import os
import re
import threading
import time
from pathlib import Path

import torch
import torchaudio
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

VOICES_DIR = Path(os.environ.get("CHATTERBOX_VOICES_DIR", Path(__file__).resolve().parent / "voices")).expanduser()
VOICES_DIR.mkdir(parents=True, exist_ok=True)
IDLE_UNLOAD_S = int(os.environ.get("CHATTERBOX_IDLE_UNLOAD_S", "300"))
_NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

app = FastAPI()
_model = None
_last_use = 0.0
_lock = threading.Lock()


def get_model():
    global _model, _last_use
    with _lock:
        if _model is None:
            from chatterbox.mtl_tts import ChatterboxMultilingualTTS

            try:
                _model = ChatterboxMultilingualTTS.from_pretrained(device="cuda")
            except Exception:
                # A failed load (e.g. out of memory) must not leave garbage in VRAM.
                _model = None
                gc.collect()
                torch.cuda.empty_cache()
                raise
        _last_use = time.time()
        return _model


def unloader():
    global _model
    while True:
        time.sleep(30)
        with _lock:
            if IDLE_UNLOAD_S > 0 and _model is not None and time.time() - _last_use > IDLE_UNLOAD_S:
                _model = None
                gc.collect()
                torch.cuda.empty_cache()


threading.Thread(target=unloader, daemon=True).start()


class SpeakBody(BaseModel):
    text: str
    language: str = "pl"
    voice: str | None = None
    # 0 = flat, ~0.5 = neutral, 1-2 = expressive
    exaggeration: float | None = None


@app.get("/health")
def health():
    return {"ok": True, "loaded": _model is not None}


@app.post("/unload")
def unload():
    """Frees the VRAM at once (e.g. when the language model is about to come back)."""
    global _model
    with _lock:
        was = _model is not None
        _model = None
        gc.collect()
        torch.cuda.empty_cache()
    return {"ok": True, "unloaded": was}


@app.get("/voices")
def voices():
    return {"voices": sorted(p.stem for p in VOICES_DIR.glob("*.wav"))}


@app.put("/voices/{name}")
async def put_voice(name: str, request: Request):
    """A clone sample sent over the network (written atomically, so /speak never reads half a file)."""
    if not _NAME.match(name):
        raise HTTPException(400, "name: lower-case letters, digits, - and _")
    data = await request.body()
    if not data.startswith(b"RIFF") or len(data) > 20_000_000:
        raise HTTPException(400, "expected a WAV file up to 20 MB")
    tmp = VOICES_DIR / f".{name}.tmp"
    tmp.write_bytes(data)
    tmp.replace(VOICES_DIR / f"{name}.wav")
    return {"ok": True}


@app.post("/speak")
def speak(body: SpeakBody):
    if not body.text.strip():
        raise HTTPException(400, "text is required")
    prompt = None
    if body.voice:
        p = VOICES_DIR / f"{body.voice}.wav"
        if not p.exists():
            raise HTTPException(404, f"no voice sample: {p.name}")
        prompt = str(p)
    model = get_model()
    kwargs = {"temperature": 0.6}  # a lower temperature gives fewer garbage tails
    if body.exaggeration is not None:
        kwargs["exaggeration"] = max(0.0, min(body.exaggeration, 2.0))
    with _lock:
        wav = model.generate(
            body.text,
            language_id=body.language,
            audio_prompt_path=prompt,
            **kwargs,
        )
    buf = io.BytesIO()
    torchaudio.save(buf, wav.cpu(), model.sr, format="wav")
    return Response(content=buf.getvalue(), media_type="audio/wav")


if __name__ == "__main__":
    uvicorn.run(app, host=os.environ.get("CHATTERBOX_HOST", "127.0.0.1"), port=int(os.environ.get("CHATTERBOX_PORT", "8890")), log_level="warning")
