"""Turns noisy per-frame readings into stable states. Pure Python, with an injected clock.

Principles:
* a single frame never changes anything: a change has to last and be supported by several frames;
* "no vehicle detected" is not "free": without a clear view the state becomes UNKNOWN;
* an arrival time exists only if the arrival was seen.
"""

from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from math import exp

from occupancy.types import Evidence, FrameReading, Reason, ReviewState, Status

MIN_SAMPLES = 3
MIN_SUPPORT = 0.8
CONFIDENCE_TAU_SEC = 2.0
CLEARED_ALERT_REPEAT_SEC = 30.0


@dataclass(frozen=True)
class EngineConfig:
    occupy_confirm_sec: float = 3.0
    release_confirm_sec: float = 5.0
    stale_after_sec: float = 10.0
    misparked_confirm_sec: float = 6.0


@dataclass(frozen=True)
class SpotReport:
    spot_id: str
    status: Status
    reason: Reason | None
    since: datetime
    arrival_observed: bool
    state_confidence: float | None
    detection_confidence: float | None
    vehicle_class: str | None
    track_id: int | None
    evidence: Evidence | None


@dataclass(frozen=True)
class AlertReport:
    key: str
    spot_ids: tuple[str, str]
    review_state: ReviewState
    confidence: float
    active: bool


@dataclass
class _Pending:
    target: Status
    since: datetime
    votes: int = 1
    against: int = 0

    @property
    def support(self) -> float:
        return self.votes / (self.votes + self.against)


@dataclass
class _Known:
    """Last confirmed state. It survives a loss of signal so that a stay can be resumed."""

    status: Status
    since: datetime
    arrival_observed: bool


@dataclass
class _Spot:
    since: datetime
    status: Status = "UNKNOWN"
    reason: Reason | None = "no_signal_yet"
    known: _Known | None = None
    pending: _Pending | None = None
    blind_since: datetime | None = None
    last_evidence_at: datetime | None = None
    confidence: float = 0.0
    detection_confidence: float | None = None
    vehicle_class: str | None = None
    track_id: int | None = None
    evidence: Evidence | None = None


@dataclass
class _Misparked:
    spot_ids: tuple[str, str]
    since: datetime
    confidence: float
    active: bool = False
    votes: int = 0
    missed: int = 0
    missing_since: datetime | None = None
    cleared_at: datetime | None = None
    reviews: Counter[ReviewState] = field(default_factory=Counter)


class OccupancyEngine:
    def __init__(
        self, spot_ids: Iterable[str], config: EngineConfig, clock: Callable[[], datetime]
    ) -> None:
        self._clock = clock
        self.config = config
        self._spots: dict[str, _Spot] = {}
        self._misparked: dict[str, _Misparked] = {}
        self.set_spots(spot_ids)

    def set_spots(self, spot_ids: Iterable[str]) -> None:
        """Spots that remain calibrated keep their state."""
        now = self._clock()
        self._spots = {name: self._spots.get(name) or _Spot(since=now) for name in spot_ids}
        self._misparked = {
            key: item
            for key, item in self._misparked.items()
            if all(name in self._spots for name in item.spot_ids)
        }

    # --- input

    def observe(self, reading: FrameReading) -> None:
        now = self._clock()
        for name, spot in self._spots.items():
            evidence = reading.spots.get(name)
            if evidence is not None:
                self._observe_spot(spot, evidence, now)
        self._observe_misparked(reading, now)

    def signal_lost(self) -> None:
        """The camera stopped delivering frames."""
        now = self._clock()
        for spot in self._spots.values():
            if spot.last_evidence_at is not None or spot.reason == "confirming":
                self._blind(spot, "camera_disconnected", now)

    def tick(self) -> None:
        """Expires states that no recent reading supports."""
        now = self._clock()
        limit = timedelta(seconds=self.config.stale_after_sec)
        for spot in self._spots.values():
            seen = spot.last_evidence_at
            if spot.status != "UNKNOWN" and seen is not None and now - seen > limit:
                self._blind(spot, "stale_data", now)
        self._misparked = {
            key: item
            for key, item in self._misparked.items()
            if item.cleared_at is None
            or (now - item.cleared_at).total_seconds() < CLEARED_ALERT_REPEAT_SEC
        }

    # --- output

    def reports(self) -> list[SpotReport]:
        return [self._report(name, spot) for name, spot in self._spots.items()]

    def alerts(self) -> list[AlertReport]:
        """Active alerts and, for a while, the cleared ones, in case a report gets lost."""
        return [
            AlertReport(
                key=key,
                spot_ids=item.spot_ids,
                review_state=item.reviews.most_common(1)[0][0],
                confidence=round(item.confidence, 3),
                active=item.active,
            )
            for key, item in self._misparked.items()
            if item.active or item.cleared_at is not None
        ]

    @staticmethod
    def _report(name: str, spot: _Spot) -> SpotReport:
        known = spot.status != "UNKNOWN"
        reason = spot.reason
        if known and spot.pending and spot.pending.votes >= MIN_SAMPLES:
            reason = "confirming"
        return SpotReport(
            spot_id=name,
            status=spot.status,
            reason=reason,
            since=spot.since,
            arrival_observed=bool(
                spot.status == "OCCUPIED" and spot.known and spot.known.arrival_observed
            ),
            state_confidence=round(spot.confidence, 3) if known else None,
            detection_confidence=spot.detection_confidence if spot.status == "OCCUPIED" else None,
            vehicle_class=spot.vehicle_class if spot.status == "OCCUPIED" else None,
            track_id=spot.track_id if spot.status == "OCCUPIED" else None,
            evidence=spot.evidence,
        )

    # --- spots

    def _observe_spot(self, spot: _Spot, evidence: Evidence, now: datetime) -> None:
        elapsed = (now - spot.last_evidence_at).total_seconds() if spot.last_evidence_at else 0.0
        spot.last_evidence_at, spot.evidence = now, evidence
        if evidence.occupied is None:
            self._observe_nothing(spot, evidence.reason or "low_visibility", now)
            return

        spot.blind_since = None
        seen: Status = "OCCUPIED" if evidence.occupied else "AVAILABLE"
        self._update_confidence(spot, evidence, seen, elapsed)
        if seen == spot.status:
            if spot.pending is not None:
                spot.pending.against += 1
                if spot.pending.against >= spot.pending.votes:
                    spot.pending = None
            return

        pending = spot.pending
        if pending is None:
            pending = spot.pending = _Pending(seen, now)
        elif pending.target == seen:
            pending.votes += 1
        else:
            pending.against += 1
            if pending.against >= pending.votes:
                pending = spot.pending = _Pending(seen, now)
        if spot.status == "UNKNOWN":
            spot.reason = "confirming"
        self._try_confirm(spot, pending, evidence, now)

    def _observe_nothing(self, spot: _Spot, reason: Reason, now: datetime) -> None:
        """Hidden for now: hold the last state for a while and then admit that it is unknown."""
        spot.blind_since = spot.blind_since or now
        held = (now - spot.blind_since).total_seconds()
        if spot.status == "UNKNOWN" or held >= self.config.stale_after_sec:
            blind_since = spot.blind_since
            self._blind(spot, reason, now)
            spot.blind_since = blind_since

    def _try_confirm(
        self, spot: _Spot, pending: _Pending, evidence: Evidence, now: datetime
    ) -> None:
        occupied = pending.target == "OCCUPIED"
        wait = self.config.occupy_confirm_sec if occupied else self.config.release_confirm_sec
        if (
            (now - pending.since).total_seconds() < wait
            or pending.votes < MIN_SAMPLES
            or pending.support < MIN_SUPPORT
        ):
            return
        before = spot.known
        since, arrival_observed = pending.since, False
        if occupied and spot.status == "AVAILABLE":
            arrival_observed = True
        elif occupied and before is not None and before.status == "OCCUPIED":
            # Occupied before and after losing sight of it: the same stay goes on.
            since, arrival_observed = before.since, before.arrival_observed
        spot.known = _Known(pending.target, since, arrival_observed)
        spot.status, spot.reason, spot.since, spot.pending = pending.target, None, since, None
        spot.confidence = evidence.confidence
        self._remember_vehicle(spot, evidence)

    @staticmethod
    def _remember_vehicle(spot: _Spot, evidence: Evidence) -> None:
        spot.detection_confidence = evidence.detection_confidence
        spot.vehicle_class = evidence.vehicle_class
        spot.track_id = evidence.track_id

    def _update_confidence(
        self, spot: _Spot, evidence: Evidence, seen: Status, elapsed: float
    ) -> None:
        weight = 1 - exp(-max(elapsed, 0.0) / CONFIDENCE_TAU_SEC)
        target = evidence.confidence if seen == spot.status else 0.0
        spot.confidence += weight * (target - spot.confidence)
        if seen == spot.status == "OCCUPIED":
            self._remember_vehicle(spot, evidence)

    @staticmethod
    def _blind(spot: _Spot, reason: Reason, now: datetime) -> None:
        if spot.status != "UNKNOWN":
            spot.since = now
        spot.status, spot.reason, spot.pending = "UNKNOWN", reason, None
        spot.confidence = 0.0
        spot.blind_since = None

    # --- badly parked vehicles

    def _observe_misparked(self, reading: FrameReading, now: datetime) -> None:
        present = {candidate.key: candidate for candidate in reading.misparked}
        for key, candidate in present.items():
            item = self._misparked.get(key)
            if item is None or item.cleared_at is not None:
                item = _Misparked(candidate.spot_ids, now, candidate.confidence)
                self._misparked[key] = item
            item.votes += 1
            item.missing_since = None
            item.reviews[candidate.review_state] += 1
            item.confidence += 0.2 * (candidate.confidence - item.confidence)
            lasted = (now - item.since).total_seconds() >= self.config.misparked_confirm_sec
            support = item.votes / (item.votes + item.missed)
            if lasted and item.votes >= MIN_SAMPLES and support >= MIN_SUPPORT:
                item.active = True

        for key in [key for key in self._misparked if key not in present]:
            item = self._misparked[key]
            if item.cleared_at is not None:
                continue
            item.missed += 1
            item.missing_since = item.missing_since or now
            gone = (now - item.missing_since).total_seconds() >= self.config.release_confirm_sec
            if item.active and gone:
                item.active, item.cleared_at = False, now
            elif not item.active and item.missed >= item.votes:
                del self._misparked[key]
