from collections.abc import Callable

import numpy as np

from detection.base import Detection, DetectorInfo


class FakeDetector:
    """Scripted detector for tests: a fixed list or a function of the image."""

    def __init__(
        self, answer: list[Detection] | Callable[[np.ndarray], list[Detection]] | None = None
    ) -> None:
        self.answer = answer or []
        self.calls = 0

    @property
    def info(self) -> DetectorInfo:
        return DetectorInfo(model="fake", device="cpu")

    def detect(self, image: np.ndarray) -> list[Detection]:
        self.calls += 1
        return self.answer(image) if callable(self.answer) else list(self.answer)
