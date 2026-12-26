"""Two-stage association in the spirit of ByteTrack: confident detections first, and then the weak
ones only to keep existing tracks alive. A parked car whose score drops because of a shadow keeps
its identity, but a weak detection on its own never creates a vehicle.
"""

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import linear_sum_assignment

from detection.base import Detection
from occupancy.types import Vehicle

MATCH_STRONG = 0.3
MATCH_WEAK = 0.4
MAX_LOST_SEC = 30.0
VELOCITY_SMOOTHING = 0.3
MAX_PREDICTION_SEC = 0.5


def iou_matrix(first: np.ndarray, second: np.ndarray) -> np.ndarray:
    if len(first) == 0 or len(second) == 0:
        return np.zeros((len(first), len(second)))
    low = np.maximum(first[:, None, :2], second[None, :, :2])
    high = np.minimum(first[:, None, 2:], second[None, :, 2:])
    common = np.clip(high - low, 0, None).prod(axis=2)
    area_first = (first[:, 2:] - first[:, :2]).prod(axis=1)
    area_second = (second[:, 2:] - second[:, :2]).prod(axis=1)
    union = area_first[:, None] + area_second[None, :] - common
    return np.where(union > 0, common / np.maximum(union, 1e-12), 0.0)


@dataclass
class _Track:
    id: int
    box: np.ndarray
    seen_at: float
    confidence: float
    velocity: np.ndarray = field(default_factory=lambda: np.zeros(4))
    kinds: Counter[str] = field(default_factory=Counter)

    def predict(self, now: float) -> np.ndarray:
        gap = now - self.seen_at
        return self.box + self.velocity * gap if gap <= MAX_PREDICTION_SEC else self.box

    def update(self, detection: Detection, now: float) -> None:
        box = np.array(detection.box)
        gap = now - self.seen_at
        if 0 < gap <= MAX_PREDICTION_SEC:
            speed = (box - self.box) / gap
            self.velocity += VELOCITY_SMOOTHING * (speed - self.velocity)
        else:
            self.velocity = np.zeros(4)
        self.box, self.seen_at, self.confidence = box, now, detection.confidence
        for kind in self.kinds:
            self.kinds[kind] *= 0.98
        self.kinds[detection.kind] += detection.confidence


class VehicleTracker:
    def __init__(self) -> None:
        self._tracks: list[_Track] = []
        self._next_id = 1

    def reset(self) -> None:
        self._tracks.clear()

    def update(
        self, detections: Sequence[Detection], threshold: float, now: float
    ) -> list[Vehicle]:
        """`now` in monotonic seconds. Returns what is visible in this frame."""
        self._tracks = [track for track in self._tracks if now - track.seen_at <= MAX_LOST_SEC]
        strong = [item for item in detections if item.confidence >= threshold]
        weak = [item for item in detections if item.confidence < threshold]

        pairs, tracks_left, strong_left = self._associate(self._tracks, strong, MATCH_STRONG, now)
        for track, detection in pairs:
            track.update(detection, now)
        rescued, _, weak_left = self._associate(tracks_left, weak, MATCH_WEAK, now)
        for track, detection in rescued:
            track.update(detection, now)
        for detection in strong_left:
            track = _Track(self._next_id, np.array(detection.box), now, detection.confidence)
            track.kinds[detection.kind] = detection.confidence
            self._next_id += 1
            self._tracks.append(track)

        visible = [
            Vehicle(
                kind=track.kinds.most_common(1)[0][0],
                confidence=track.confidence,
                box=tuple(track.box.tolist()),
                track_id=track.id,
            )
            for track in self._tracks
            if track.seen_at == now
        ]
        return visible + [
            Vehicle(item.kind, item.confidence, item.box, reliable=False) for item in weak_left
        ]

    @staticmethod
    def _associate(
        tracks: list[_Track], detections: list[Detection], minimum: float, now: float
    ) -> tuple[list[tuple[_Track, Detection]], list[_Track], list[Detection]]:
        if not tracks or not detections:
            return [], tracks, detections
        predicted = np.array([track.predict(now) for track in tracks])
        scores = iou_matrix(predicted, np.array([item.box for item in detections]))
        rows, columns = linear_sum_assignment(-scores)
        matches = [(r, c) for r, c in zip(rows, columns, strict=True) if scores[r, c] >= minimum]
        used_tracks, used_items = {r for r, _ in matches}, {c for _, c in matches}
        return (
            [(tracks[r], detections[c]) for r, c in matches],
            [track for i, track in enumerate(tracks) if i not in used_tracks],
            [item for i, item in enumerate(detections) if i not in used_items],
        )
