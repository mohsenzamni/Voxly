import io
import wave

import pytest
from fastapi.testclient import TestClient

import app as local_stt


class FakeSegment:
    def __init__(self, text: str) -> None:
        self.text = text


class FakeInfo:
    language = "fa"
    duration = 0.1


class FakeModel:
    def transcribe(self, path: str, **kwargs: object):
        assert kwargs == {"language": "fa", "beam_size": 5, "vad_filter": True}
        return iter([FakeSegment("سلام،"), FakeSegment("حالت چطور است؟")]), FakeInfo()


def audio_bytes() -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(16_000)
        audio.writeframes(b"\0\0" * 1_600)
    return buffer.getvalue()


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(local_stt, "WhisperModel", lambda *args, **kwargs: FakeModel())
    with TestClient(local_stt.app) as test_client:
        yield test_client


def test_health_reports_ready_only_after_model_load(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"ready": True}


def test_health_reports_not_ready_when_model_fails_to_load(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail_model(*args: object, **kwargs: object) -> None:
        raise RuntimeError("model unavailable")

    monkeypatch.setattr(local_stt, "WhisperModel", fail_model)
    with TestClient(local_stt.app) as test_client:
        response = test_client.get("/health")
    assert response.status_code == 503
    assert response.json() == {"ready": False}


def test_transcribe_returns_joined_persian_segments_and_model_metadata(client: TestClient) -> None:
    response = client.post(
        "/transcribe",
        files={"file": ("speech.wav", audio_bytes(), "audio/wav")},
    )
    assert response.status_code == 200
    assert response.json() == {
        "text": "سلام، حالت چطور است؟",
        "language": "fa",
        "duration": 0.1,
    }


def test_model_is_loaded_once_and_reused(monkeypatch: pytest.MonkeyPatch) -> None:
    models: list[FakeModel] = []

    def create_model(*args: object, **kwargs: object) -> FakeModel:
        model = FakeModel()
        models.append(model)
        return model

    monkeypatch.setattr(local_stt, "WhisperModel", create_model)
    with TestClient(local_stt.app) as test_client:
        for _ in range(2):
            response = test_client.post(
                "/transcribe",
                files={"file": ("speech.wav", audio_bytes(), "audio/wav")},
            )
            assert response.status_code == 200
    assert len(models) == 1


def test_file_size_limit_is_enforced(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(local_stt, "MAX_AUDIO_BYTES", 1)
    response = client.post(
        "/transcribe",
        files={"file": ("speech.wav", audio_bytes(), "audio/wav")},
    )
    assert response.status_code == 413


@pytest.mark.parametrize(
    ("files", "status"),
    [
        ({}, 400),
        ({"file": ("empty.wav", b"", "audio/wav")}, 400),
        ({"file": ("notes.txt", b"not audio", "text/plain")}, 415),
    ],
)
def test_invalid_audio_is_rejected(client: TestClient, files: dict, status: int) -> None:
    response = client.post("/transcribe", files=files)
    assert response.status_code == status


def test_configured_token_is_required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STT_API_TOKEN", "local-test-token")
    monkeypatch.setattr(local_stt, "WhisperModel", lambda *args, **kwargs: FakeModel())
    with TestClient(local_stt.app) as test_client:
        response = test_client.post(
            "/transcribe",
            files={"file": ("speech.wav", audio_bytes(), "audio/wav")},
        )
    assert response.status_code == 401
