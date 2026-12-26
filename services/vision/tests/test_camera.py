import time

import numpy as np
import pytest

from camera.capture import Capture
from camera.devices import list_cameras
from camera.sources import ImageSource, VideoFileSource
from tests.conftest import ScriptedCamera, until

NAMES = ["Integrada", "USB", "Virtual"]


# --- listing


def test_listing_never_opens_a_camera():
    def forbidden(index: int) -> bool:
        raise AssertionError(f"se abrió la cámara {index}")

    found = list_cameras(names=lambda: NAMES, opens=forbidden)
    assert [(device.index, device.name, device.backend) for device in found] == [
        (0, "Integrada", "dshow"),
        (1, "USB", "dshow"),
        (2, "Virtual", "dshow"),
    ]


def test_probe_opens_only_the_free_ones():
    opened = []

    def opens(index: int) -> bool:
        opened.append(index)
        return index == 2

    found = list_cameras(probe=True, busy=0, names=lambda: NAMES, opens=opens)
    assert [device.index for device in found] == [0, 2]
    assert opened == [1, 2]


def test_listing_failure_is_an_empty_list():
    def broken() -> list[str]:
        raise OSError("COM")

    assert list_cameras(names=broken) == []


# --- capture


@pytest.fixture
def camera(blank) -> ScriptedCamera:
    return ScriptedCamera(blank)


@pytest.fixture
def capture(camera):
    capture = Capture(camera, first_retry=0.02)
    yield capture
    capture.stop()


def test_only_the_newest_frame_is_kept(capture):
    capture.start()
    first = until(lambda: capture.wait_newer(0, 1))
    time.sleep(0.2)
    later = capture.wait_newer(first.number, 1)
    assert later.number > first.number + 3
    assert capture.latest.number >= later.number
    assert capture.fps > 10


def test_reconnects_after_being_unplugged(capture, camera):
    capture.start()
    until(lambda: capture.state == "streaming")
    camera.plugged = False
    until(lambda: capture.state == "reconnecting")
    assert capture.error == "La cámara dejó de enviar imagen." or "abrir" in capture.error
    stopped_at = capture.latest.number
    until(lambda: camera.opened >= 4)
    camera.plugged = True
    until(lambda: capture.state == "streaming")
    assert capture.latest.number > stopped_at
    assert capture.error is None


def test_stop_releases_the_camera(capture, camera):
    capture.start()
    until(lambda: capture.latest)
    capture.stop()
    assert camera.closed == camera.opened == 1
    assert not capture.active
    assert capture.wait_newer(0, 0.01) is None


@pytest.fixture
def clip(tmp_path, video):
    path = tmp_path / "clip.avi"
    path.write_bytes(video)
    return path


def test_video_plays_at_real_speed_and_ends(clip):
    capture = Capture(VideoFileSource(clip, "clip.avi"))
    started = time.monotonic()
    capture.start()
    until(lambda: capture.state == "ended")
    assert 0.8 <= time.monotonic() - started <= 2.0  # 20 frames at 20 fps
    assert capture.latest.number == 20
    assert capture.error == "Terminó el video «clip.avi»."
    capture.stop()


def test_video_can_loop(clip):
    capture = Capture(VideoFileSource(clip, "clip.avi", loop=True))
    capture.start()
    until(lambda: capture.latest and capture.latest.number > 25)
    assert capture.active
    capture.stop()


def test_still_image_keeps_sending_frames(tmp_path, jpeg):
    path = tmp_path / "photo.jpg"
    path.write_bytes(jpeg)
    capture = Capture(ImageSource(path, "photo.jpg", fps=30))
    capture.start()
    frame = until(lambda: capture.latest and capture.latest.number > 3 and capture.latest)
    assert isinstance(frame.image, np.ndarray)
    capture.stop()


def test_unreadable_file_ends_with_an_explanation(tmp_path):
    path = tmp_path / "broken.avi"
    path.write_bytes(b"nada")
    capture = Capture(VideoFileSource(path, "broken.avi"))
    capture.start()
    until(lambda: capture.state == "ended")
    assert "No se pudo leer" in capture.error
    capture.stop()
