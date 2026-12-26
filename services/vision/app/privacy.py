"""Hides people and licence plates in the pictures that leave the service.

`auto` is best effort: it depends on the detector, which misses people and vehicles. Only the
masks drawn by hand are certain to be applied.
"""

from collections.abc import Sequence
from typing import Literal

import cv2
import numpy as np

from detection.base import Box
from occupancy.geometry import Point, box_polygon

PrivacyMode = Literal["off", "masks", "auto"]
PERSON_MARGIN = 0.12
PLATE_BAND = 0.5  # lower half of the vehicle, where the plates are


def pixelate(image: np.ndarray, polygon: Sequence[Point]) -> None:
    """Pixelates a normalised polygon in place."""
    height, width = image.shape[:2]
    points = np.array([(x * width, y * height) for x, y in polygon])
    points = np.rint(points).astype(np.int32)
    x, y, w, h = cv2.boundingRect(points)
    x1, y1 = max(0, x), max(0, y)
    x2, y2 = min(width, x + w), min(height, y + h)
    if x2 <= x1 or y2 <= y1:
        return
    block = max(12, round(max(width, height) / 70))
    region = image[y1:y2, x1:x2]
    small = cv2.resize(
        region,
        (max(1, (x2 - x1) // block), max(1, (y2 - y1) // block)),
        interpolation=cv2.INTER_AREA,
    )
    coarse = cv2.resize(small, (x2 - x1, y2 - y1), interpolation=cv2.INTER_NEAREST)
    mask = np.zeros(region.shape[:2], dtype=np.uint8)
    cv2.fillPoly(mask, [points - (x1, y1)], 255)
    region[mask > 0] = coarse[mask > 0]


def _grow(box: Box, margin: float) -> Box:
    x1, y1, x2, y2 = box
    dx, dy = margin * (x2 - x1), margin * (y2 - y1)
    return max(0.0, x1 - dx), max(0.0, y1 - dy), min(1.0, x2 + dx), min(1.0, y2 + dy)


def protect(
    image: np.ndarray,
    mode: PrivacyMode,
    masks: Sequence[Sequence[Point]],
    people: Sequence[Box] | None,
    vehicles: Sequence[Box] | None,
) -> np.ndarray:
    """`people` and `vehicles` are None when the detector has not seen this frame."""
    if mode == "off":
        return image
    result = image.copy()
    if mode == "auto" and (people is None or vehicles is None):
        pixelate(result, [(0, 0), (1, 0), (1, 1), (0, 1)])
        return result
    for mask in masks:
        pixelate(result, mask)
    if mode == "auto":
        for box in people or ():
            pixelate(result, box_polygon(_grow(box, PERSON_MARGIN)))
        for x1, y1, x2, y2 in vehicles or ():
            pixelate(result, box_polygon((x1, y2 - PLATE_BAND * (y2 - y1), x2, y2)))
    return result
