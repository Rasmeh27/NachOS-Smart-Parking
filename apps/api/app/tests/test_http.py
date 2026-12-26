import json

import pytest
from starlette.websockets import WebSocketDisconnect

from app.core.config import AppConfig
from app.core.security import load_or_create_token
from app.tests.conftest import TOKEN

SQUARE = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3]]
ORIGIN = {"Origin": "http://localhost:5173"}
SOCKET = "ws://127.0.0.1:8000/ws"


def receive_until(socket, kind: str, limit: int = 20) -> dict:
    for _ in range(limit):
        message = socket.receive_json()
        if message["type"] == kind:
            return message["data"]
    raise AssertionError(f"no llegó {kind}")


# --- ingest


@pytest.mark.parametrize("token", [None, "", "otro", TOKEN + "x"])
def test_ingest_requires_the_token(vision, token):
    vision.send(vision.spot("A-01", "OCCUPIED"), token=token, expect=401)


def test_ingest_ignores_spots_of_other_cameras(api, vision):
    answer = vision.send(vision.spot("A-01", "OCCUPIED"), vision.spot("B-01", "OCCUPIED"))
    assert answer == {"accepted": True, "ignoredSpots": ["B-01"]}
    assert api.spot("B-01")["status"] == "UNKNOWN"


def test_ingest_rejects_unknown_cameras(vision):
    vision.camera = "cam-99"
    vision.send(expect=404)


def test_token_is_random_per_installation_and_shared(tmp_path):
    first = load_or_create_token(None, tmp_path / "a" / "token")
    assert len(first) >= 32
    assert load_or_create_token(None, tmp_path / "a" / "token") == first
    assert load_or_create_token(None, tmp_path / "b" / "token") != first
    assert load_or_create_token("fijo", tmp_path / "a" / "token") == "fijo"


# --- calibration


def test_calibration_versions_and_dates(api, client):
    empty = api.get("/calibrations/cam-01")
    assert empty == {
        "cameraId": "cam-01",
        "version": 0,
        "updatedAt": None,
        "frame": None,
        "spots": [],
        "privacyMasks": [],
    }
    body = {
        "cameraId": "cam-01",
        "version": 41,  # the server decides the version
        "frame": {"width": 1200, "height": 1600},
        "spots": [{"spotId": "A-01", "polygon": SQUARE}],
        "privacyMasks": [{"id": "ventana", "polygon": SQUARE[:3]}],
    }
    for version in (1, 2):
        saved = client.put("/api/v1/calibrations/cam-01", json=body).json()
        assert saved["version"] == version
    assert saved["updatedAt"].endswith("Z")
    assert saved["spots"] == body["spots"]
    assert [item["version"] for item in api.get("/calibrations")] == [2, 0]


@pytest.mark.parametrize(
    ("polygon", "reason"),
    [
        ([[0.1, 0.1], [0.3, 0.3], [0.3, 0.1], [0.1, 0.3]], "se cruza"),
        ([[0.1, 0.1], [1.2, 0.1], [0.3, 0.3]], "fuera del encuadre"),
        ([[0.1, 0.1], [0.3, 0.1]], "al menos 3"),
        ([[0.1, 0.1], [0.3, 0.1], [0.3, 0.1], [0.1, 0.3]], "repite puntos"),
        ([[0.1, 0.1], [0.2, 0.2], [0.3, 0.3]], "se cruza"),
        ([[0.1, 0.1], [0.101, 0.1], [0.101, 0.101]], "demasiado pequeño"),
    ],
)
def test_invalid_polygons_are_rejected(api, client, polygon, reason):
    for body in (
        {"spots": [{"spotId": "A-01", "polygon": polygon}]},
        {"spots": [], "privacyMasks": [{"id": "m1", "polygon": polygon}]},
    ):
        response = client.put("/api/v1/calibrations/cam-01", json=body)
        assert response.status_code == 422
        assert reason in response.json()["detail"]
    assert api.get("/calibrations/cam-01")["version"] == 0


def test_concave_polygons_are_valid(client):
    shape = [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5], [0.3, 0.2]]
    body = {"spots": [{"spotId": "A-01", "polygon": shape}]}
    assert client.put("/api/v1/calibrations/cam-01", json=body).status_code == 200


@pytest.mark.parametrize("spots", [["B-01"], ["Z-1"], ["A-01", "A-01"]])
def test_calibration_only_accepts_its_own_spots_once(client, spots):
    body = {"spots": [{"spotId": name, "polygon": SQUARE} for name in spots]}
    assert client.put("/api/v1/calibrations/cam-01", json=body).status_code == 422
    assert client.put("/api/v1/calibrations/cam-99", json=body).status_code == 404


# --- settings


def test_settings_default_update_and_validation(api, client):
    settings = api.get("/settings")
    assert settings["engine"] == {
        "occupyConfirmSec": 3,
        "releaseConfirmSec": 5,
        "staleAfterSec": 10,
        "minDetectionConfidence": 0.35,
        "minSpotOverlap": 0.30,
        "misparkedOverlap": 0.25,
        "misparkedConfirmSec": 6,
        "detectMotorcycles": False,
    }
    assert settings["billing"]["enabled"] is False
    settings["engine"]["staleAfterSec"] = 20
    assert client.put("/api/v1/settings", json=settings).json() == settings
    assert api.get("/settings") == settings
    settings["engine"]["minSpotOverlap"] = 3
    response = client.put("/api/v1/settings", json=settings)
    assert response.status_code == 422
    assert "minSpotOverlap" in response.json()["detail"]


# --- websocket


def test_socket_sends_a_snapshot_and_then_changes(client, vision):
    vision.send(vision.spot("A-02", "AVAILABLE"))
    with client.websocket_connect(SOCKET, headers=ORIGIN) as socket:
        snapshot = socket.receive_json()
        assert snapshot["type"] == "snapshot"
        assert set(snapshot["data"]) == {"spots", "alerts", "vision", "settings"}
        assert len(snapshot["data"]["spots"]) == 8
        assert snapshot["data"]["spots"][1]["status"] == "AVAILABLE"
        assert snapshot["data"]["vision"]["connected"] is True

        vision.clock.advance(1)
        vision.send(
            vision.spot("A-01", "OCCUPIED", arrivalObserved=True), vision.spot("A-02", "AVAILABLE")
        )
        assert receive_until(socket, "session.started")["spotId"] == "A-01"
        assert receive_until(socket, "event.created")["type"] == "entry"
        assert receive_until(socket, "spot.updated")["status"] == "OCCUPIED"

        client.patch("/api/v1/spots/A-02/status", json={"status": "BLOCKED"})
        assert receive_until(socket, "spot.updated")["status"] == "BLOCKED"


def test_repeated_heartbeats_do_not_flood_the_socket(client, vision, clock):
    vision.send(vision.spot("A-01", "OCCUPIED"))
    with client.websocket_connect(SOCKET, headers=ORIGIN) as socket:
        socket.receive_json()
        for _ in range(4):
            clock.advance(1)
            vision.send(vision.spot("A-01", "OCCUPIED"))
        client.patch("/api/v1/spots/A-04/status", json={"status": "BLOCKED"})
        seen = []
        while not seen or seen[-1] != "event.created":
            seen.append(socket.receive_json()["type"])
        assert "spot.updated" not in seen


def test_all_sockets_receive_the_changes(client):
    with (
        client.websocket_connect(SOCKET, headers=ORIGIN) as first,
        client.websocket_connect(SOCKET) as second,
    ):
        client.patch("/api/v1/spots/A-01/status", json={"status": "BLOCKED"})
        for socket in (first, second):
            assert receive_until(socket, "event.created")["type"] == "status_changed"


@pytest.mark.parametrize("origin", ["http://evil.example", "http://localhost:9999", "null"])
def test_socket_rejects_foreign_pages(client, origin):
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect(SOCKET, headers={"Origin": origin}) as socket,
    ):
        socket.receive_json()


# --- http


def test_only_known_origins_and_hosts(client):
    ok = client.get("/api/v1/spots", headers=ORIGIN)
    assert ok.headers["access-control-allow-origin"] == ORIGIN["Origin"]
    assert client.get("/api/v1/spots", headers={"Origin": "http://evil.example"}).status_code == 403
    assert client.get("/api/v1/spots", headers={"Host": "evil.example"}).status_code == 400


def test_health_and_dates(api, config: AppConfig):
    health = api.get("/health")
    assert health["status"] == "ok"
    assert health["database"] == ("postgresql" if config.database_url else "sqlite")
    assert health["time"] == "2026-03-10T14:00:00.000Z"
    assert health["vision"]["connected"] is False


def test_pages_and_filters(api, vision, clock):
    for name in ("A-01", "A-02", "A-03"):
        vision.send(vision.spot(name, "OCCUPIED"))
        clock.advance(1)
    page = api.get("/sessions", limit=1, offset=1, zoneId="A")
    assert (page["total"], page["items"][0]["spotId"]) == (3, "A-02")
    assert api.get("/sessions", spotId="A-03")["total"] == 1
    assert api.get("/sessions", active=False)["total"] == 0
    assert api.get("/events", zoneId="B")["total"] == 0
    assert json.dumps(page).count('"origin": "live"') == 1
