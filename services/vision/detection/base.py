from dataclasses import dataclass
from typing import Literal, Protocol

import numpy as np

Box = tuple[float, float, float, float]
VEHICLES = ("car", "truck", "bus", "motorcycle")


@dataclass(frozen=True)
class Detection:
    """`kind` is one of VEHICLES or "person" (used only to protect privacy). Box in 0..1."""

    kind: str
    confidence: float
    box: Box


@dataclass(frozen=True)
class DetectorInfo:
    model: str
    device: Literal["cuda", "cpu"]  # the one really in use, not the one requested


class Detector(Protocol):
    """Anything that finds vehicles in a BGR image. It must report detections from score 0.1."""

    @property
    def info(self) -> DetectorInfo: ...

    def detect(self, image: np.ndarray) -> list[Detection]: ...


class DetectorUnavailableError(RuntimeError):
    pass
