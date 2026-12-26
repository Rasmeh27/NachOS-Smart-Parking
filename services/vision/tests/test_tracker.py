import pytest

from detection.base import Detection
from tracking.tracker import MAX_LOST_SEC, VehicleTracker

LEFT = (0.10, 0.40, 0.30, 0.60)
RIGHT = (0.32, 0.40, 0.52, 0.60)


def seen(box, confidence=0.9, kind="car") -> Detection:
    return Detection(kind, confidence, box)


def moved(box, dx):
    return (box[0] + dx, box[1], box[2] + dx, box[3])


@pytest.fixture
def tracker() -> VehicleTracker:
    return VehicleTracker()


def test_neighbours_keep_their_identity_in_any_order(tracker):
    first = tracker.update([seen(LEFT), seen(RIGHT)], 0.35, 0.0)
    second = tracker.update([seen(moved(RIGHT, 0.005)), seen(moved(LEFT, -0.004))], 0.35, 0.2)
    ids = {vehicle.track_id: vehicle.box[0] < 0.2 for vehicle in first}
    assert {vehicle.track_id: vehicle.box[0] < 0.2 for vehicle in second} == ids


def test_weak_detection_sustains_a_track_but_does_not_create_one(tracker):
    (weak,) = tracker.update([seen(LEFT, 0.2)], 0.35, 0.0)
    assert (weak.reliable, weak.track_id) == (False, None)
    (strong,) = tracker.update([seen(LEFT)], 0.35, 0.2)
    (dimmed,) = tracker.update([seen(LEFT, 0.15)], 0.35, 0.4)
    assert dimmed.reliable
    assert dimmed.track_id == strong.track_id
    assert dimmed.confidence == 0.15


def test_identity_survives_a_short_absence(tracker):
    (before,) = tracker.update([seen(LEFT)], 0.35, 0.0)
    assert tracker.update([], 0.35, 5.0) == []
    (after,) = tracker.update([seen(LEFT)], 0.35, 10.0)
    assert after.track_id == before.track_id
    (later,) = tracker.update([seen(LEFT)], 0.35, 11.0 + MAX_LOST_SEC)
    assert later.track_id != before.track_id


def test_moving_vehicle_is_followed(tracker):
    ids = {
        vehicle.track_id
        for step in range(20)
        for vehicle in tracker.update([seen(moved(LEFT, 0.03 * step))], 0.35, 0.1 * step)
    }
    assert len(ids) == 1


def test_class_is_decided_by_the_whole_history(tracker):
    for step in range(10):
        tracker.update([seen(LEFT, 0.9, "car")], 0.35, 0.2 * step)
    (vehicle,) = tracker.update([seen(LEFT, 0.6, "truck")], 0.35, 2.2)
    assert vehicle.kind == "car"
