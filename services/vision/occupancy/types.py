from dataclasses import dataclass, field
from typing import Literal

from occupancy.geometry import Box, Point

VehicleClass = Literal["car", "truck", "bus", "motorcycle"]
Status = Literal["AVAILABLE", "OCCUPIED", "UNKNOWN"]
Reason = Literal[
    "camera_disconnected",
    "no_signal_yet",
    "low_visibility",
    "occluded",
    "not_calibrated",
    "confirming",
    "stale_data",
]
ReviewState = Literal["possible", "pending_review"]


@dataclass(frozen=True)
class Vehicle:
    """A vehicle seen in one frame. The box is normalised to 0..1."""

    kind: str
    confidence: float
    box: Box
    track_id: int | None = None
    # False for detections below the confidence threshold that no track supports
    reliable: bool = True


@dataclass(frozen=True)
class Evidence:
    """What a single frame says about a spot. `occupied` is None when it cannot be told."""

    occupied: bool | None
    reason: Reason | None = None
    confidence: float = 0.0  # strength of the evidence, not of the detector
    overlap: float = 0.0
    detection_confidence: float | None = None
    vehicle_class: str | None = None
    track_id: int | None = None


@dataclass(frozen=True)
class MisparkedCandidate:
    spot_ids: tuple[str, str]
    review_state: ReviewState
    confidence: float

    @property
    def key(self) -> str:
        return "misparked:" + "+".join(sorted(self.spot_ids))


@dataclass(frozen=True)
class FrameReading:
    spots: dict[str, Evidence]
    misparked: list[MisparkedCandidate] = field(default_factory=list)
    contacts: list[list[Point]] = field(default_factory=list)  # one per vehicle, same order
