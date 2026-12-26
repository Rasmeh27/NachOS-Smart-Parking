from itertools import combinations

import pytest

from occupancy.assignment import SpotAssigner
from occupancy.geometry import area, clip, contains, overlap_area
from occupancy.ground import GroundPlane
from occupancy.types import Vehicle
from tests.scene import FRAME, LAYOUT, PITCH, SPOTS, Camera

RULES = {"min_overlap": 0.30, "misparked_overlap": 0.25}
SQUARE = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]


@pytest.fixture
def camera() -> Camera:
    return Camera()


def car(box, confidence=0.9, **changes) -> Vehicle:
    return Vehicle("car", confidence, box, **changes)


def states(reading) -> dict[str, bool | None]:
    return {name: evidence.occupied for name, evidence in reading.spots.items()}


# --- geometry


def test_overlap_with_concave_polygons():
    corner = [(0.0, 0.0), (1.0, 0.0), (1.0, 0.5), (0.5, 0.5), (0.5, 1.0), (0.0, 1.0)]
    assert area(corner) == pytest.approx(0.75)
    window = [(0.25, 0.25), (1.0, 0.25), (1.0, 1.0), (0.25, 1.0)]
    assert overlap_area(corner, window) == pytest.approx(0.3125)
    assert overlap_area(corner, list(reversed(window))) == pytest.approx(0.3125)
    assert clip(SQUARE, [(2, 2), (3, 2), (3, 3)]) == []
    assert contains(corner, (0.2, 0.8))
    assert not contains(corner, (0.8, 0.8))


# --- ground plane


def test_plane_is_recovered_whatever_corner_comes_first(camera):
    polygons = {
        name: [*points[turn:], *points[:turn]][:: -1 if turn % 2 else 1]
        for turn, (name, points) in enumerate(camera.polygons().items())
    }
    plane = GroundPlane.fit(polygons, LAYOUT, FRAME)
    assert plane is not None
    assert plane.error < 1e-6
    for (x, y), (px, py) in zip(plane.project(LAYOUT["A-02"]), camera.polygon("A-02"), strict=True):
        assert (x, y) == pytest.approx((px, py), abs=1e-5)


def test_plane_needs_a_consistent_calibration(camera):
    polygons = camera.polygons()
    assert GroundPlane.fit({"A-01": polygons["A-01"]}, LAYOUT, FRAME) is None
    assert GroundPlane.fit(polygons, {}, FRAME) is None
    shuffled = dict(
        zip(SPOTS, (polygons[n] for n in ("A-03", "A-01", "A-04", "A-02")), strict=True)
    )
    assert GroundPlane.fit(shuffled, LAYOUT, FRAME) is None


@pytest.mark.parametrize("offset", [-0.9, 0.0, 0.7])
def test_vehicle_is_placed_where_it_stands(camera, offset):
    plane = GroundPlane.fit(camera.polygons(), LAYOUT, FRAME)
    placement = plane.place(camera.vehicle(PITCH + offset, 0.3), "car", "A-02")
    x = sum(point[0] for point in placement.footprint) / 4
    z = sum(point[1] for point in placement.footprint) / 4
    assert placement.plausible
    assert (x, z) == pytest.approx((PITCH + offset, 0.3), abs=0.15)


# --- assignment


@pytest.mark.parametrize("use_ground", [True, False])
@pytest.mark.parametrize("height", [1.45, 1.9])
@pytest.mark.parametrize("position", [(1.0, 9.5, 9.0), (9.0, 11.0, 7.0)])
def test_every_combination_of_parked_vehicles(use_ground, height, position):
    camera = Camera(position)
    assigner = SpotAssigner(camera.polygons(), LAYOUT, FRAME, use_ground=use_ground)
    for count in range(len(SPOTS) + 1):
        for parked in combinations(SPOTS, count):
            vehicles = [car(camera.parked(name, height=height)) for name in parked]
            reading = assigner.read(vehicles, **RULES)
            for name, occupied in states(reading).items():
                if name in parked:
                    assert occupied is True
                else:
                    # Without the ground plane it may admit that it cannot tell, but not invent.
                    assert occupied is False if use_ground else occupied is not True
            assert reading.misparked == []


def test_one_vehicle_never_fills_two_spots(camera):
    assigner = SpotAssigner(camera.polygons(), LAYOUT, FRAME)
    reading = assigner.read([car(camera.vehicle(PITCH / 2))], **RULES)
    assert list(states(reading).values()).count(True) == 1


def test_duplicated_detections_do_not_spread_to_the_neighbour(camera):
    box = camera.parked("A-02")
    shifted = (box[0] + 0.01, box[1], box[2] + 0.01, box[3])
    reading = SpotAssigner(camera.polygons(), LAYOUT, FRAME).read([car(box), car(shifted)], **RULES)
    assert states(reading) == {"A-01": False, "A-02": True, "A-03": False, "A-04": False}


def test_uncertain_detection_prevents_calling_it_free(camera):
    faint = car(camera.parked("A-02"), 0.2, reliable=False)
    evidence = SpotAssigner(camera.polygons(), LAYOUT, FRAME).read([faint], **RULES).spots["A-02"]
    assert (evidence.occupied, evidence.reason) == (None, "low_visibility")


def test_spot_hidden_by_a_passing_truck_is_not_free(camera):
    x1, y1, x2, y2 = camera.parked("A-02")
    truck = Vehicle("truck", 0.9, (x1 - 0.15, y1 - 0.2, x2 + 0.15, y2 + 0.25))
    evidence = SpotAssigner(camera.polygons(), LAYOUT, FRAME).read([truck], **RULES).spots["A-02"]
    assert (evidence.occupied, evidence.reason) == (None, "occluded")


@pytest.mark.parametrize("use_ground", [True, False])
def test_barely_visible_spot_is_never_called_free(camera, use_ground):
    polygons = camera.polygons()
    a, b, c, d = polygons["A-04"]
    # An awning leaves only a strip of the last spot in sight.
    strip = 0.2
    polygons["A-04"] = [
        a,
        b,
        (b[0] + strip * (c[0] - b[0]), b[1] + strip * (c[1] - b[1])),
        (a[0] + strip * (d[0] - a[0]), a[1] + strip * (d[1] - a[1])),
    ]
    layout = LAYOUT if use_ground else {}
    polygons_for_fit = polygons if use_ground else dict(polygons)
    assigner = SpotAssigner(polygons_for_fit, layout, FRAME, use_ground=use_ground)
    evidence = assigner.read([], **RULES).spots["A-04"]
    assert (evidence.occupied, evidence.reason) == (None, "low_visibility")


# --- badly parked vehicles


def test_vehicle_over_the_line_is_a_possible_case(camera):
    assigner = SpotAssigner(camera.polygons(), LAYOUT, FRAME)
    reading = assigner.read([car(camera.vehicle(PITCH + 1.0))], **RULES)
    (candidate,) = reading.misparked
    assert candidate.key == "misparked:A-02+A-03"
    assert candidate.review_state == "possible"
    assert reading.spots["A-03"].occupied is None  # part of it is taken: it is not free


def test_same_case_is_pending_when_the_geometry_is_not_enough(camera):
    assigner = SpotAssigner(camera.polygons(), LAYOUT, FRAME, use_ground=False)
    reading = assigner.read([car(camera.vehicle(PITCH + 1.2))], **RULES)
    assert [item.review_state for item in reading.misparked] == ["pending_review"]


def test_small_deviation_is_not_reported(camera):
    assigner = SpotAssigner(camera.polygons(), LAYOUT, FRAME)
    assert assigner.read([car(camera.vehicle(PITCH + 0.45))], **RULES).misparked == []
