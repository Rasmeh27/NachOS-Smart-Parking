import numpy as np
import pytest

from app.privacy import pixelate, protect

MASK = [(0.0, 0.0), (0.5, 0.0), (0.5, 0.5), (0.0, 0.5)]
PERSON = (0.7, 0.1, 0.8, 0.4)
VEHICLE = (0.2, 0.6, 0.6, 0.9)


@pytest.fixture
def noise() -> np.ndarray:
    return np.random.default_rng(1).integers(0, 255, (480, 640, 3), dtype=np.uint8)


def changed(before: np.ndarray, after: np.ndarray, x: float, y: float) -> bool:
    row, column = int(y * before.shape[0]), int(x * before.shape[1])
    window = np.s_[row - 4 : row + 4, column - 4 : column + 4]
    return not np.array_equal(before[window], after[window])


def test_off_does_not_touch_the_image(noise):
    assert protect(noise, "off", [MASK], [PERSON], [VEHICLE]) is noise


def test_masks_hide_only_the_drawn_area(noise):
    original = noise.copy()
    result = protect(noise, "masks", [MASK], [PERSON], [VEHICLE])
    assert changed(noise, result, 0.25, 0.25)
    assert not changed(noise, result, 0.75, 0.25)
    assert np.array_equal(noise, original)


def test_auto_hides_people_and_the_plate_area(noise):
    result = protect(noise, "auto", [MASK], [PERSON], [VEHICLE])
    assert changed(noise, result, 0.25, 0.25)
    assert changed(noise, result, 0.75, 0.25)
    assert changed(noise, result, 0.40, 0.85)
    assert not changed(noise, result, 0.40, 0.65)


def test_auto_without_detections_hides_everything(noise):
    result = protect(noise, "auto", [], None, None)
    assert changed(noise, result, 0.05, 0.95)
    assert changed(noise, result, 0.95, 0.05)


def test_pixelating_destroys_the_detail(noise):
    result = noise.copy()
    pixelate(result, [(0, 0), (1, 0), (1, 1), (0, 1)])
    block = result[: 480 // 40, : 640 // 53]
    assert (block == block[0, 0]).all()


def test_areas_outside_the_frame_are_ignored(noise):
    result = noise.copy()
    pixelate(result, [(1.2, 1.2), (1.4, 1.2), (1.4, 1.4)])
    assert np.array_equal(result, noise)
