import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import cv2
import httpx
import numpy as np
import pytest

from app.config import VisionConfig
from camera.sources import SourceError
from detection.base import Detection
from tests.scene import FRAME, SPOTS, Camera

WIDTH, HEIGHT = FRAME


def until(condition: Callable[[], Any], timeout: float = 5.0) -> Any:
    limit = time.monotonic() + timeout
    while time.monotonic() < limit:
        value = condition()
        if value:
            return value
        time.sleep(0.01)
    raise AssertionError("la condición no se cumplió a tiempo")


class FakeApi:
    """The API as the vision service sees it. `down` simulates that it is not running."""

    def __init__(self) -> None:
        self.down = False
        self.token = "secreto"
        self.received: list[dict[str, Any]] = []
        self.settings = {
            "engine": {
                "occupyConfirmSec": 0.3,
                "releaseConfirmSec": 0.3,
                "staleAfterSec": 1,
                "minDetectionConfidence": 0.35,
                "minSpotOverlap": 0.30,
                "misparkedOverlap": 0.25,
                "misparkedConfirmSec": 0.3,
                "detectMotorcycles": False,
            },
            "billing": {"enabled": False},
        }
        self.calibration = {
            "cameraId": "cam-01",
            "version": 1,
            "updatedAt": None,
            "frame": {"width": WIDTH, "height": HEIGHT},
            "spots": [
                {"spotId": name, "polygon": points} for name, points in Camera().polygons().items()
            ],
            "privacyMasks": [],
        }

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("sin conexión", request=request)
        path = request.url.path
        if path == "/api/v1/settings":
            return httpx.Response(200, json=self.settings)
        if path == "/api/v1/calibrations/cam-01":
            return httpx.Response(200, json=self.calibration)
        if path == "/api/v1/ingest/observations":
            if request.headers.get("X-Ingest-Token") != self.token:
                return httpx.Response(401, json={"detail": "Token de ingesta no válido."})
            self.received.append(json.loads(request.content))
            return httpx.Response(200, json={"accepted": True, "ignoredSpots": []})
        return httpx.Response(404, json={"detail": "No existe."})

    def client(self) -> httpx.Client:
        return httpx.Client(base_url="http://api.test", transport=httpx.MockTransport(self))


@pytest.fixture
def fake_api() -> FakeApi:
    return FakeApi()


@pytest.fixture
def config(tmp_path: Path) -> VisionConfig:
    site = {
        "spots": [
            {"id": name, "position": [index * 2.6, 0.0], "rotationDeg": 0, "size": [2.6, 5.0]}
            for index, name in enumerate(SPOTS)
        ]
    }
    path = tmp_path / "site.json"
    path.write_text(json.dumps(site), encoding="utf-8")
    return VisionConfig(
        _env_file=None,
        vision_data_dir=tmp_path / "data",
        site_config=path,
        ingest_token="secreto",
        vision_inference_fps=30,
        allowed_hosts=["127.0.0.1"],
    )


@pytest.fixture
def blank() -> np.ndarray:
    return np.full((HEIGHT, WIDTH, 3), 90, dtype=np.uint8)


@pytest.fixture
def jpeg(blank: np.ndarray) -> bytes:
    return cv2.imencode(".jpg", blank)[1].tobytes()


@pytest.fixture
def video(tmp_path: Path, blank: np.ndarray) -> bytes:
    path = tmp_path / "source.avi"
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter.fourcc(*"MJPG"), 20, FRAME)
    for level in range(20):
        writer.write(np.full_like(blank, 80 + level))
    writer.release()
    return path.read_bytes()


def parked(*names: str, confidence: float = 0.9) -> list[Detection]:
    camera = Camera()
    return [Detection("car", confidence, camera.parked(name)) for name in names]


class ScriptedCamera:
    """USB camera that can be unplugged and plugged in again."""

    kind = "camera"
    reconnects = True

    def __init__(self, image: np.ndarray, label: str = "Cámara de prueba", index: int = 0) -> None:
        self.image = image
        self.label = label
        self.index = index
        self.plugged = True
        self.opened = 0
        self.closed = 0

    def open(self) -> None:
        self.opened += 1
        if not self.plugged:
            raise SourceError("No se pudo abrir la cámara.")

    def read(self) -> np.ndarray:
        time.sleep(0.01)
        if not self.plugged:
            raise SourceError("La cámara dejó de enviar imagen.")
        return self.image

    def close(self) -> None:
        self.closed += 1
