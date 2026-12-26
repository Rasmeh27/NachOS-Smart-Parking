"""The whole service with a fake detector, a fake camera and a fake API."""

import io
import time

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.service import VisionService
from camera.devices import CameraDevice
from detection.base import Detection, DetectorUnavailableError
from detection.fake import FakeDetector
from tests.conftest import ScriptedCamera, parked, until

ORIGIN = {"Origin": "http://127.0.0.1:5173"}


@pytest.fixture
def detector() -> FakeDetector:
    return FakeDetector(parked("A-01", "A-02"))


@pytest.fixture
def usb(blank) -> ScriptedCamera:
    return ScriptedCamera(blank)


@pytest.fixture
def service(config, fake_api, detector, usb) -> VisionService:
    return VisionService(
        config,
        http=fake_api.client(),
        detector_factory=lambda: detector,
        cameras=lambda probe=False, busy=None: [CameraDevice(0, "Cámara de prueba", "dshow")],
        usb_source=lambda index, label, width, height, fps: usb,
    )


@pytest.fixture
def client(service):
    with TestClient(create_app(service), base_url="http://127.0.0.1:8010") as client:
        until(lambda: client.get("/health").json()["detector"]["ready"])
        yield client


def upload(client, data: bytes, name: str = "prueba.jpg"):
    return client.post("/uploads", files={"file": (name, io.BytesIO(data))})


def start(client, data: bytes, **options):
    item = upload(client, data).json()
    body = {"cameraId": "cam-01", "source": {"kind": item["kind"], "fileId": item["fileId"]}}
    response = client.post("/capture/start", json=body | options)
    assert response.status_code == 200, response.text
    return item, response.json()


def start_usb(client):
    body = {"cameraId": "cam-01", "source": {"kind": "camera", "index": 0}}
    response = client.post("/capture/start", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def spots_of(payload) -> dict[str, tuple]:
    return {item["spotId"]: (item["status"], item["statusReason"]) for item in payload["spots"]}


# --- capture and reports to the API


def test_photo_ends_up_as_occupancy_in_the_api(client, fake_api, jpeg):
    _, status = start(client, jpeg)
    assert (status["running"], status["cameraId"]) == (True, "cam-01")
    assert status["error"] is None
    assert status["source"] == {"kind": "image", "label": "prueba.jpg"}
    assert (status["width"], status["height"]) == (1280, 720)
    until(lambda: spots_of(fake_api.received[-1]).get("A-01") == ("OCCUPIED", None))
    until(lambda: spots_of(fake_api.received[-1]).get("A-03") == ("AVAILABLE", None))
    payload = fake_api.received[-1]
    assert payload["vision"]["model"] == "fake"
    first = next(item for item in payload["spots"] if item["spotId"] == "A-01")
    assert first["arrivalObserved"] is False
    assert first["since"].endswith("Z")

    answer = client.get("/detections").json()
    assert answer["frame"] == {"width": 1280, "height": 720}
    assert {item["class"] for item in answer["detections"]} == {"car"}
    assert len(answer["detections"][0]["contact"]) == 4
    assert {item["spotId"]: item["rawOccupied"] for item in answer["spots"]} == {
        "A-01": True,
        "A-02": True,
        "A-03": False,
        "A-04": False,
    }


def test_arrival_and_departure_are_observed(client, fake_api, jpeg, detector):
    start(client, jpeg, fps=30)
    until(lambda: spots_of(fake_api.received[-1]).get("A-03") == ("AVAILABLE", None))
    detector.answer = parked("A-01", "A-02", "A-03")

    def arrived():
        items = {item["spotId"]: item for item in fake_api.received[-1]["spots"]}
        return items["A-03"]["status"] == "OCCUPIED" and items["A-03"]

    assert until(arrived)["arrivalObserved"] is True
    detector.answer = parked("A-02")
    until(lambda: spots_of(fake_api.received[-1])["A-01"] == ("AVAILABLE", None))


def test_unplugged_camera_becomes_unknown_and_recovers(client, fake_api, usb):
    start_usb(client)
    until(lambda: spots_of(fake_api.received[-1]).get("A-01") == ("OCCUPIED", None))
    usb.plugged = False
    until(lambda: spots_of(fake_api.received[-1])["A-01"] == ("UNKNOWN", "camera_disconnected"))
    statuses = {status for status, _ in spots_of(fake_api.received[-1]).values()}
    assert statuses == {"UNKNOWN"}
    vision = fake_api.received[-1]["vision"]
    assert vision["running"] is True
    assert vision["error"]
    usb.plugged = True
    until(lambda: spots_of(fake_api.received[-1])["A-01"] == ("OCCUPIED", None))


def test_finished_video_is_reported_as_an_error(client, fake_api, video):
    start(client, video)
    until(lambda: not client.get("/status").json()["running"])
    until(lambda: not fake_api.received[-1]["vision"]["running"])
    assert fake_api.received[-1]["vision"]["error"].startswith("Terminó el video")
    assert fake_api.received[-1]["spots"] == []


def test_heartbeat_without_capture(client, fake_api):
    until(lambda: fake_api.received)
    payload = fake_api.received[-1]
    assert (payload["cameraId"], payload["spots"]) == ("cam-01", [])
    assert (payload["vision"]["running"], payload["vision"]["error"]) == (False, None)


def test_inference_continues_while_the_api_is_down(client, fake_api, jpeg, detector):
    start(client, jpeg, fps=30)
    until(lambda: spots_of(fake_api.received[-1]).get("A-01") == ("OCCUPIED", None))
    fake_api.down = True
    before, sent = detector.calls, len(fake_api.received)
    until(lambda: detector.calls > before + 10)
    assert client.get("/detections").json()["spots"][0]["status"] == "OCCUPIED"
    fake_api.down = False
    until(lambda: len(fake_api.received) > sent, timeout=8)


def test_works_from_the_local_copy_without_the_api(client, fake_api, service, jpeg):
    start(client, jpeg)
    client.post("/capture/stop")
    fake_api.down = True
    assert client.post("/calibration/reload").json() == {
        "cameraId": "cam-01",
        "version": 1,
        "origin": "cache",
    }
    start(client, jpeg)
    until(
        lambda: "OCCUPIED" in [item["status"] for item in client.get("/detections").json()["spots"]]
    )


def test_new_calibration_is_applied_without_restarting(client, fake_api, jpeg):
    start(client, jpeg)
    until(lambda: len(client.get("/detections").json()["spots"]) == 4)
    fake_api.calibration = fake_api.calibration | {
        "version": 2,
        "spots": fake_api.calibration["spots"][:2],
    }
    assert client.post("/calibration/reload").json()["version"] == 2
    until(lambda: len(client.get("/detections").json()["spots"]) == 2)


def test_another_aspect_ratio_asks_to_calibrate_again(client, fake_api, jpeg):
    fake_api.calibration["frame"] = {"width": 640, "height": 480}
    start(client, jpeg)
    until(lambda: fake_api.received[-1]["spots"])
    assert set(spots_of(fake_api.received[-1]).values()) == {("UNKNOWN", "not_calibrated")}
    assert "vuelve a calibrar" in client.get("/status").json()["error"]


# --- requests


def test_starting_with_something_that_does_not_exist(client):
    missing = {"kind": "image", "fileId": "0" * 32}
    body = {"cameraId": "cam-01", "source": missing}
    assert client.post("/capture/start", json=body).status_code == 404
    camera = {"cameraId": "cam-01", "source": {"kind": "camera", "index": 5}}
    assert client.post("/capture/start", json=camera).status_code == 404
    other = {"cameraId": "cam-99", "source": {"kind": "camera", "index": 0}}
    assert (
        client.post("/capture/start", json=other).json()["detail"] == "No existe la cámara cam-99."
    )
    path = {"cameraId": "cam-01", "source": {"kind": "video", "fileId": "../../secreto"}}
    assert client.post("/capture/start", json=path).status_code == 422


def test_pictures_need_a_capture(client):
    for path in ("/snapshot.jpg", "/stream.mjpeg"):
        assert client.get(path).status_code == 409


@pytest.mark.parametrize("privacy", ["off", "masks", "auto"])
@pytest.mark.parametrize("overlay", [0, 1])
def test_snapshot(client, jpeg, overlay, privacy):
    start(client, jpeg)
    response = client.get("/snapshot.jpg", params={"overlay": overlay, "privacy": privacy})
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert (response.headers["x-frame-width"], response.headers["x-frame-height"]) == (
        "1280",
        "720",
    )


def test_stream_has_the_expected_format(client, jpeg, service):
    start(client, jpeg)
    routes = {route.path: route.endpoint for route in client.app.routes if hasattr(route, "path")}
    response = routes["/stream.mjpeg"](overlay=True, privacy="auto")
    assert response.media_type == "multipart/x-mixed-replace; boundary=frame"
    assert service.pipeline.running


def test_analysing_an_image_keeps_nothing(client, config, jpeg):
    response = client.post("/analyze/image", files={"file": ("foto.jpg", jpeg)})
    assert response.status_code == 200
    spots = {item["spotId"]: item for item in response.json()["spots"]}
    assert (spots["A-01"]["status"], spots["A-03"]["status"]) == ("OCCUPIED", "AVAILABLE")
    assert list((config.vision_data_dir / "uploads").iterdir()) == []


def test_motorcycles_are_optional(client, fake_api, service, jpeg, detector):
    detector.answer = [Detection("motorcycle", 0.9, item.box) for item in parked("A-01")]
    body = {"file": ("foto.jpg", jpeg)}
    assert client.post("/analyze/image", files=body).json()["detections"] == []
    fake_api.settings["engine"]["detectMotorcycles"] = True
    service.sync.refresh_settings()
    found = client.post("/analyze/image", files=body).json()["detections"]
    assert [item["class"] for item in found] == ["motorcycle"]


# --- uploads


def test_uploads_are_deleted_after_use(client, config, jpeg):
    folder = config.vision_data_dir / "uploads"
    item, _ = start(client, jpeg)
    (stored,) = folder.iterdir()
    assert stored.name == f"{item['fileId']}.jpg"
    client.post("/capture/stop")
    assert list(folder.iterdir()) == []


def test_uploads_are_deleted_on_shutdown(service, config, jpeg):
    with TestClient(create_app(service), base_url="http://127.0.0.1:8010") as client:
        upload(client, jpeg)
        assert len(list((config.vision_data_dir / "uploads").iterdir())) == 1
    assert list((config.vision_data_dir / "uploads").iterdir()) == []


def test_name_sent_by_the_client_is_never_a_path(client, config, jpeg):
    answer = upload(client, jpeg, "..\\..\\escape.exe").json()
    assert answer["name"] == "escape.exe"
    assert answer["kind"] == "image"
    (stored,) = (config.vision_data_dir / "uploads").iterdir()
    assert stored.suffix == ".jpg"


@pytest.mark.parametrize("data", [b"", b"MZ programa", b"\xff\xd8\xff" + b"roto" * 50])
def test_unusable_files_are_rejected(client, config, data):
    assert upload(client, data).status_code == 422
    assert list((config.vision_data_dir / "uploads").iterdir()) == []


def test_oversized_uploads_are_rejected_before_reading(client):
    headers = {"Content-Length": str(10**10), "Content-Type": "multipart/form-data; boundary=x"}
    assert client.post("/uploads", content=b"x", headers=headers).status_code == 413


# --- access


def test_other_web_pages_cannot_use_the_camera(client):
    foreign = {"Origin": "http://evil.example"}
    assert client.post("/capture/stop", headers=foreign).status_code == 403
    assert client.get("/status", headers={"Referer": "http://evil.example/x"}).status_code == 403
    assert client.get("/stream.mjpeg", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.get("/status", headers={"Host": "evil.example"}).status_code == 400
    allowed = client.get("/status", headers=ORIGIN)
    assert allowed.headers["access-control-allow-origin"] == ORIGIN["Origin"]


def test_service_without_detector_explains_why(config, fake_api, jpeg):
    def missing():
        raise DetectorUnavailableError("Falta el modelo yolox_m.")

    service = VisionService(config, http=fake_api.client(), detector_factory=missing)
    with TestClient(create_app(service), base_url="http://127.0.0.1:8010") as client:
        until(lambda: "Falta" in (client.get("/health").json()["detector"]["error"] or ""))
        assert client.get("/health").json()["status"] == "degraded"
        assert client.post("/analyze/image", files={"file": ("a.jpg", jpeg)}).status_code == 503
        start(client, jpeg)
        time.sleep(0.3)
        assert "Falta el modelo" in client.get("/status").json()["error"]
        assert client.get("/detections").json()["spots"] == []


def test_wrong_token_is_read_again(service, fake_api, config):
    config.ingest_token = "viejo"
    reporter = service._reporter
    assert reporter.send_once() is False
    assert "401" in reporter.last_error
    config.ingest_token = "secreto"
    assert reporter.send_once() is True
