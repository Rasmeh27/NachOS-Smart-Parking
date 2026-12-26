"""Temporal rules, with a clock that the tests move by hand."""

import ast
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

import occupancy.engine
from occupancy.engine import EngineConfig, OccupancyEngine
from occupancy.types import Evidence, FrameReading, MisparkedCandidate

CONFIG = EngineConfig()
CAR = Evidence(
    True, confidence=0.9, overlap=0.9, detection_confidence=0.8, vehicle_class="car", track_id=7
)
FREE = Evidence(False, confidence=0.9)
HIDDEN = Evidence(None, "occluded")
FRAME = 0.25


class Bench:
    def __init__(self) -> None:
        self.now = datetime(2026, 3, 10, 14, 0, tzinfo=UTC)
        self.engine = OccupancyEngine(["A-01"], CONFIG, lambda: self.now)

    def feed(self, evidence: Evidence, seconds: float = FRAME, **reading) -> None:
        for _ in range(round(seconds / FRAME)):
            self.now += timedelta(seconds=FRAME)
            self.engine.observe(FrameReading({"A-01": evidence}, **reading))
            self.engine.tick()

    def wait(self, seconds: float) -> None:
        self.now += timedelta(seconds=seconds)
        self.engine.tick()

    @property
    def spot(self):
        return self.engine.reports()[0]


@pytest.fixture
def bench() -> Bench:
    return Bench()


def test_nothing_is_known_at_the_start(bench):
    assert (bench.spot.status, bench.spot.reason) == ("UNKNOWN", "no_signal_yet")
    bench.wait(60)
    assert bench.spot.reason == "no_signal_yet"


def test_vehicle_already_there_has_no_observed_arrival(bench):
    bench.feed(CAR, 1)
    assert (bench.spot.status, bench.spot.reason) == ("UNKNOWN", "confirming")
    bench.feed(CAR, 3)
    spot = bench.spot
    assert (spot.status, spot.reason, spot.arrival_observed) == ("OCCUPIED", None, False)
    assert (spot.vehicle_class, spot.track_id, spot.detection_confidence) == ("car", 7, 0.8)


def test_arrival_is_dated_when_it_was_first_seen(bench):
    bench.feed(FREE, 6)
    assert bench.spot.status == "AVAILABLE"
    bench.feed(CAR)
    first_seen = bench.now
    bench.feed(CAR, 1.5)
    assert (bench.spot.status, bench.spot.reason) == ("AVAILABLE", "confirming")
    bench.feed(CAR, 2)
    spot = bench.spot
    assert (spot.status, spot.since, spot.arrival_observed) == ("OCCUPIED", first_seen, True)


def test_departure_takes_the_longer_confirmation(bench):
    bench.feed(CAR, 4)
    bench.feed(FREE)
    left = bench.now
    bench.feed(FREE, 4)
    assert bench.spot.status == "OCCUPIED"
    bench.feed(FREE, 1.5)
    assert (bench.spot.status, bench.spot.since) == ("AVAILABLE", left)


def test_isolated_frames_change_nothing(bench):
    bench.feed(FREE, 6)
    since = bench.spot.since
    for _ in range(20):
        bench.feed(CAR)
        bench.feed(FREE, 1)
    assert (bench.spot.status, bench.spot.since) == ("AVAILABLE", since)


def test_flickering_detection_keeps_the_vehicle(bench):
    bench.feed(CAR, 4)
    for _ in range(30):
        bench.feed(FREE, 0.5)
        bench.feed(CAR, 0.75)
    assert bench.spot.status == "OCCUPIED"


def test_too_few_frames_are_not_enough_even_if_time_passes(bench):
    bench.feed(FREE, 6)
    bench.feed(CAR)
    bench.now += timedelta(seconds=5)
    bench.feed(CAR)
    assert bench.spot.status == "AVAILABLE"
    bench.feed(CAR)
    assert bench.spot.status == "OCCUPIED"


def test_hidden_spot_holds_and_then_becomes_unknown(bench):
    bench.feed(FREE, 6)
    bench.feed(HIDDEN, 9)
    assert bench.spot.status == "AVAILABLE"
    bench.feed(HIDDEN, 2)
    assert (bench.spot.status, bench.spot.reason) == ("UNKNOWN", "occluded")
    assert bench.spot.state_confidence is None


def test_same_stay_resumes_after_being_hidden(bench):
    bench.feed(FREE, 6)
    bench.feed(CAR, 4)
    before = bench.spot
    bench.feed(HIDDEN, 30)
    assert bench.spot.status == "UNKNOWN"
    bench.feed(CAR, 4)
    after = bench.spot
    assert (after.since, after.arrival_observed) == (before.since, True)


def test_arrival_while_hidden_is_not_an_observed_arrival(bench):
    bench.feed(FREE, 6)
    bench.feed(HIDDEN, 30)
    bench.feed(CAR, 4)
    assert (bench.spot.status, bench.spot.arrival_observed) == ("OCCUPIED", False)


@pytest.mark.parametrize("evidence", [CAR, FREE])
def test_signal_loss_is_unknown_and_never_free(bench, evidence):
    bench.feed(evidence, 6)
    bench.engine.signal_lost()
    assert (bench.spot.status, bench.spot.reason) == ("UNKNOWN", "camera_disconnected")
    bench.wait(3600)
    assert bench.spot.status == "UNKNOWN"


def test_old_data_expires(bench):
    bench.feed(CAR, 4)
    bench.wait(9)
    assert bench.spot.status == "OCCUPIED"
    bench.wait(2)
    assert (bench.spot.status, bench.spot.reason) == ("UNKNOWN", "stale_data")


def test_confidence_falls_while_the_evidence_disagrees(bench):
    bench.feed(CAR, 6)
    steady = bench.spot.state_confidence
    assert steady == pytest.approx(0.9, abs=0.02)
    bench.feed(FREE, 3)
    assert bench.spot.status == "OCCUPIED"
    assert bench.spot.state_confidence < 0.4 * steady


def test_recalibrating_keeps_the_state_of_remaining_spots(bench):
    bench.feed(CAR, 4)
    bench.engine.set_spots(["A-01", "A-02"])
    assert [spot.status for spot in bench.engine.reports()] == ["OCCUPIED", "UNKNOWN"]


# --- badly parked vehicles

CASE = MisparkedCandidate(("A-01", "A-02"), "possible", 0.6)
DOUBT = MisparkedCandidate(("A-01", "A-02"), "pending_review", 0.6)


@pytest.fixture
def pair(bench) -> Bench:
    bench.engine.set_spots(["A-01", "A-02"])
    return bench


def test_misparked_needs_time_and_clears_with_evidence(pair):
    pair.feed(CAR, 5, misparked=[CASE])
    assert pair.engine.alerts() == []
    pair.feed(CAR, 2, misparked=[CASE])
    (alert,) = pair.engine.alerts()
    assert (alert.key, alert.active, alert.review_state) == (
        "misparked:A-01+A-02",
        True,
        "possible",
    )
    pair.engine.signal_lost()
    pair.wait(3600)
    assert pair.engine.alerts()[0].active  # not seeing it does not prove that it is over
    pair.feed(CAR, 6)
    assert not pair.engine.alerts()[0].active
    pair.wait(31)
    assert pair.engine.alerts() == []


def test_manoeuvre_over_the_line_is_not_an_alert(pair):
    for _ in range(5):
        pair.feed(CAR, 3, misparked=[CASE])
        pair.feed(CAR, 4)
    assert pair.engine.alerts() == []


def test_review_state_follows_most_frames(pair):
    pair.feed(CAR, 2, misparked=[CASE])
    pair.feed(CAR, 6, misparked=[DOUBT])
    assert pair.engine.alerts()[0].review_state == "pending_review"


def test_engine_does_not_depend_on_image_libraries():
    tree = ast.parse(Path(occupancy.engine.__file__).read_text(encoding="utf-8"))
    imported = {
        alias.name if isinstance(node, ast.Import) else node.module
        for node in ast.walk(tree)
        if isinstance(node, ast.Import | ast.ImportFrom)
        for alias in node.names
    }
    assert not {name.split(".")[0] for name in imported} & {"cv2", "numpy", "scipy", "onnxruntime"}
