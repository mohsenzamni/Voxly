import logging
import math
import os
import secrets
import tempfile
import threading
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import AsyncIterator

import av
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from faster_whisper import WhisperModel
from starlette.responses import JSONResponse

logger = logging.getLogger("voxly.local_stt")
MAX_AUDIO_BYTES = 20 * 1024 * 1024
MAX_AUDIO_SECONDS = 10 * 60
CHUNK_SIZE = 1024 * 1024
ALLOWED_AUDIO_TYPES = {
    "audio/aac",
    "audio/flac",
    "audio/mp4",
    "audio/m4a",
    "audio/mpeg",
    "audio/ogg",
    "audio/wav",
    "audio/webm",
    "audio/x-m4a",
    "audio/x-wav",
}
EXTENSIONS_BY_TYPE = {
    "audio/aac": ".aac",
    "audio/flac": ".flac",
    "audio/mp4": ".mp4",
    "audio/m4a": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "audio/webm": ".webm",
    "audio/x-m4a": ".m4a",
    "audio/x-wav": ".wav",
}


@dataclass(frozen=True)
class Settings:
    model_id: str
    device: str
    compute_type: str
    language: str
    beam_size: int
    api_token: str | None

    @classmethod
    def from_env(cls) -> "Settings":
        try:
            beam_size = int(os.getenv("STT_BEAM_SIZE", "5"))
        except ValueError as exc:
            raise ValueError("STT_BEAM_SIZE must be a positive integer.") from exc
        if beam_size < 1:
            raise ValueError("STT_BEAM_SIZE must be a positive integer.")
        return cls(
            model_id=os.getenv(
                "STT_MODEL_ID",
                "MohammadBeigi/faster-whisper-large-v3-turbo-persian-int8",
            ),
            device=os.getenv("STT_DEVICE", "cpu"),
            compute_type=os.getenv("STT_COMPUTE_TYPE", "int8"),
            language=os.getenv("STT_LANGUAGE", "fa"),
            beam_size=beam_size,
            api_token=os.getenv("STT_API_TOKEN") or None,
        )


class TranscriptionResponse(BaseModel):
    text: str
    language: str
    duration: float


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    application.state.model = None
    application.state.settings = None
    try:
        settings = Settings.from_env()
        application.state.settings = settings
        application.state.model = WhisperModel(
            settings.model_id,
            device=settings.device,
            compute_type=settings.compute_type,
        )
    except Exception:
        logger.exception("Local STT model initialization failed.")
    yield


app = FastAPI(title="Voxly Local STT", lifespan=lifespan)
inference_lock = threading.Lock()


def _transcribe_file(model: WhisperModel, settings: Settings, path: str) -> TranscriptionResponse:
    try:
        with av.open(path) as container:
            if not container.streams.audio:
                raise HTTPException(status_code=400, detail="The uploaded file contains no audio stream.")
            if container.duration is not None:
                duration = container.duration / av.time_base
                if duration > MAX_AUDIO_SECONDS:
                    raise HTTPException(status_code=413, detail="Audio must be 10 minutes or shorter.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail="The audio file could not be decoded.") from exc

    if not inference_lock.acquire(blocking=False):
        raise HTTPException(status_code=503, detail="The transcription service is busy.")
    try:
        segments, info = model.transcribe(
            path,
            language=settings.language,
            beam_size=settings.beam_size,
            vad_filter=True,
        )
        text = " ".join(segment.text.strip() for segment in segments if segment.text.strip()).strip()
        duration = float(info.duration)
        if not math.isfinite(duration) or duration < 0:
            raise HTTPException(status_code=400, detail="The audio duration could not be determined.")
        if duration > MAX_AUDIO_SECONDS:
            raise HTTPException(status_code=413, detail="Audio must be 10 minutes or shorter.")
        if not text:
            raise HTTPException(status_code=422, detail="No speech was detected in the audio.")
        return TranscriptionResponse(
            text=text,
            language=info.language or settings.language,
            duration=duration,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Local STT transcription failed.")
        raise HTTPException(status_code=500, detail="The audio could not be transcribed.") from exc
    finally:
        inference_lock.release()


@app.get("/health", response_model=None)
async def health() -> dict[str, bool] | JSONResponse:
    ready = getattr(app.state, "model", None) is not None
    if not ready:
        return JSONResponse(status_code=503, content={"ready": False})
    return {"ready": True}


@app.post("/transcribe", response_model=TranscriptionResponse)
async def transcribe(
    file: UploadFile | None = File(default=None),
    authorization: str | None = Header(default=None),
) -> TranscriptionResponse:
    settings: Settings | None = getattr(app.state, "settings", None)
    model: WhisperModel | None = getattr(app.state, "model", None)
    if settings is None or model is None:
        raise HTTPException(status_code=503, detail="The transcription model is not ready.")
    if settings.api_token and (
        authorization is None
        or not secrets.compare_digest(authorization, f"Bearer {settings.api_token}")
    ):
        raise HTTPException(status_code=401, detail="Authentication is required.")
    if file is None:
        raise HTTPException(status_code=400, detail="An audio file is required.")

    content_type = (file.content_type or "").split(";", maxsplit=1)[0].strip().lower()
    if content_type not in ALLOWED_AUDIO_TYPES:
        await file.close()
        raise HTTPException(status_code=415, detail="The audio format is not supported.")

    suffix = EXTENSIONS_BY_TYPE[content_type]
    original_suffix = Path(file.filename or "").suffix.lower()
    if original_suffix in {".aac", ".flac", ".m4a", ".mp3", ".mp4", ".ogg", ".wav", ".webm"}:
        suffix = original_suffix

    temporary_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(prefix="voxly-stt-", suffix=suffix, delete=False) as temporary_file:
            temporary_path = temporary_file.name
            total = 0
            while chunk := await file.read(CHUNK_SIZE):
                total += len(chunk)
                if total > MAX_AUDIO_BYTES:
                    raise HTTPException(status_code=413, detail="Audio must be 20 MiB or smaller.")
                temporary_file.write(chunk)
        if total == 0:
            raise HTTPException(status_code=400, detail="The uploaded audio file is empty.")
        return await run_in_threadpool(_transcribe_file, model, settings, temporary_path)
    finally:
        await file.close()
        if temporary_path:
            try:
                os.unlink(temporary_path)
            except FileNotFoundError:
                pass
