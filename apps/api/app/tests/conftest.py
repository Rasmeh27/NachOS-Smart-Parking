import os
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.core.clock import ManualClock, iso_z
from app.core.config import AppConfig
from app.main import create_app

TOKEN = "test-token"
START = datetime(2026, 3, 10, 14, 0, tzinfo=UTC)  # 10:00 in Santo Domingo


def _empty_postgres(url: str) -> None:
    parsed = make_url(url)
    if not (parsed.database or "").endswith("_test"):
        raise RuntimeError("TEST_DATABASE_URL debe apuntar a una base cuyo nombre termine en _test")
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))
    engine.dispose()


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    url = os.environ.get("TEST_DATABASE_URL")
    config = AppConfig(
        _env_file=None,
        database_url=url,
        sqlite_path=tmp_path / "test.db",
        ingest_token=TOKEN,
        ingest_token_file=tmp_path / "token",
        watchdog_interval_sec=0,  # the tests move time by hand
        allowed_hosts=["127.0.0.1"],
    )
    if url:
        _empty_postgres(config.sqlalchemy_url)
    return config


@pytest.fixture
def clock() -> ManualClock:
    return ManualClock(START)


@pytest.fixture
def client(config: AppConfig, clock: ManualClock) -> Iterator[TestClient]:
    with TestClient(create_app(config, clock), base_url="http://127.0.0.1:8000") as client:
        yield client


class Vision:
    """Plays the part of the vision service."""

    def __init__(self, client: TestClient, clock: ManualClock) -> None:
        self.client = client
        self.clock = clock
        self.camera = "cam-01"

    def spot(self, spot_id: str, status: str, **changes: Any) -> dict[str, Any]:
        known = status != "UNKNOWN"
        return {
            "spotId": spot_id,
            "status": status,
            "statusReason": None if known else "occluded",
            "stateConfidence": 0.9 if known else None,
            "detectionConfidence": 0.8 if status == "OCCUPIED" else None,
            "vehicleClass": "car" if status == "OCCUPIED" else None,
            "since": iso_z(self.clock.now()),
            "arrivalObserved": False,
        } | changes

    def status(self, **changes: Any) -> dict[str, Any]:
        return {
            "connected": True,
            "running": True,
            "cameraId": self.camera,
            "source": {"kind": "video", "label": "prueba.mp4"},
            "width": 1280,
            "height": 720,
            "fpsCapture": 15.0,
            "fpsInference": 8.0,
            "device": "cpu",
            "model": "fake",
            "lastFrameAt": iso_z(self.clock.now()),
            "error": None,
        } | changes

    def send(
        self,
        *spots: dict[str, Any],
        alerts: list[dict[str, Any]] | None = None,
        token: str | None = TOKEN,
        expect: int = 200,
        **status: Any,
    ) -> dict[str, Any]:
        response = self.client.post(
            "/api/v1/ingest/observations",
            json={
                "cameraId": self.camera,
                "sentAt": iso_z(self.clock.now()),
                "vision": self.status(**status),
                "spots": list(spots),
                "alerts": alerts or [],
            },
            headers={"X-Ingest-Token": token} if token else {},
        )
        assert response.status_code == expect, response.text
        return response.json()

    def stay(self, spot_id: str, status: str, seconds: int, **changes: Any) -> None:
        """Repeats the same report every second, like the real heartbeat."""
        report = self.spot(spot_id, status, **changes)
        self.send(report)
        for _ in range(seconds):
            self.clock.advance(1)
            self.send(report)


@pytest.fixture
def vision(client: TestClient, clock: ManualClock) -> Vision:
    return Vision(client, clock)


class Api:
    def __init__(self, client: TestClient) -> None:
        self.client = client

    def get(self, path: str, **params: Any) -> Any:
        response = self.client.get(f"/api/v1{path}", params=params)
        assert response.status_code == 200, response.text
        return response.json()

    def spot(self, spot_id: str) -> dict[str, Any]:
        return next(spot for spot in self.get("/spots") if spot["id"] == spot_id)

    def watchdog(self) -> None:
        self.client.app.state.parking.watchdog()


@pytest.fixture
def api(client: TestClient) -> Api:
    return Api(client)
