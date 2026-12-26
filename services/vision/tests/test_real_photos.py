"""Real detector on the private photos. Skipped wherever the photos or the model are missing."""

import pytest

from detection.models import MODELS
from scripts.evaluate_photos import (
    PHOTOS,
    RULES,
    assigner_for,
    calibration_path,
    load,
    photo_path,
    to_vehicles,
)

FILES = [path(name) for name in PHOTOS for path in (photo_path, calibration_path)]
pytestmark = pytest.mark.skipif(
    not all(path.is_file() for path in FILES), reason="faltan las fotos privadas"
)


@pytest.fixture(scope="module", params=[("yolox_m", "auto"), ("yolox_s", "cpu")], ids=str)
def detector(request):
    from detection.yolox import YoloxDetector

    name, device = request.param
    if not MODELS[name].path.is_file():
        pytest.skip(f"falta el modelo {name}")
    return YoloxDetector(MODELS[name], device)


@pytest.mark.parametrize("name", PHOTOS)
def test_photo(detector, name):
    image, calibration = load(name)
    vehicles = to_vehicles(detector.detect(image))
    assigner = assigner_for(calibration, use_ground=True)
    assert assigner.plane is not None
    reading = assigner.read(vehicles, **RULES)
    for spot, expected in PHOTOS[name].items():
        evidence = reading.spots[spot]
        if expected is None:
            assert evidence.occupied is not False
            assert evidence.confidence < 0.6
        else:
            assert evidence.occupied is expected
    assert reading.misparked == []


def test_hidden_spot_without_a_detection_is_unknown(detector):
    _, calibration = load("zone-b")
    evidence = assigner_for(calibration, use_ground=True).read([], **RULES).spots["B-04"]
    assert (evidence.occupied, evidence.reason) == (None, "low_visibility")
