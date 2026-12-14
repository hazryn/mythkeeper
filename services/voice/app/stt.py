"""Speech to text with faster-whisper. The model loads lazily on first use and stays in memory."""

import logging
import threading
import time

import numpy as np

log = logging.getLogger("voice.stt")


class Transcriber:
    def __init__(self, model: str, device: str, compute_type: str, threads: int):
        self.model_name = model
        self.device = device
        self.compute_type = compute_type
        self.threads = threads
        self._model = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def _get(self):
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel

                t = time.monotonic()
                self._model = WhisperModel(self.model_name, device=self.device, compute_type=self.compute_type, cpu_threads=self.threads)
                log.info("whisper %s loaded in %.1fs", self.model_name, time.monotonic() - t)
            return self._model

    def warmup(self) -> None:
        self.transcribe(np.zeros(16000, dtype=np.float32))

    def transcribe(self, pcm: np.ndarray, hint: str = "") -> dict:
        model = self._get()
        t = time.monotonic()
        segments, info = model.transcribe(
            pcm,
            language="pl",
            beam_size=3,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            initial_prompt=hint or None,
            condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments).strip()
        return {"text": text, "audioSeconds": round(len(pcm) / 16000, 2), "ms": int((time.monotonic() - t) * 1000), "model": self.model_name}
