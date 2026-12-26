"""Synthetic parking lot seen by an ideal camera, so that the right answer is known exactly."""

import numpy as np

from calibration.layout import spot_corners
from occupancy.geometry import Box, Point

FRAME = (1280, 720)
FOCAL = 900.0
SPOTS = ("A-01", "A-02", "A-03", "A-04")
PITCH = 2.6
LAYOUT = {
    name: spot_corners((index * PITCH, 0.0), 0.0, (PITCH, 5.0)) for index, name in enumerate(SPOTS)
}


class Camera:
    """Looks down on the row from the front, from a balcony."""

    def __init__(self, position=(1.0, 9.5, 9.0), target=(3.9, 0.0, 0.0)) -> None:
        # Scene axes: x = east, z = south, height upwards.
        origin, aim = np.array(position, dtype=float), np.array(target, dtype=float)
        forward = (aim - origin) / np.linalg.norm(aim - origin)
        right = np.cross(forward, [0.0, 1.0, 0.0])
        right /= np.linalg.norm(right)
        down = np.cross(forward, right)
        self._origin = origin
        self._axes = np.stack([right, down, forward])

    def project(self, x: float, z: float, height: float = 0.0) -> Point:
        local = self._axes @ (np.array([x, height, z]) - self._origin)
        return (
            float((FOCAL * local[0] / local[2] + FRAME[0] / 2) / FRAME[0]),
            float((FOCAL * local[1] / local[2] + FRAME[1] / 2) / FRAME[1]),
        )

    def polygon(self, name: str) -> list[Point]:
        return [self.project(x, z) for x, z in LAYOUT[name]]

    def polygons(self) -> dict[str, list[Point]]:
        return {name: self.polygon(name) for name in SPOTS}

    def vehicle(self, x: float, z: float = 0.0, *, length=4.4, width=1.8, height=1.55) -> Box:
        """Bounding box of a parked vehicle whose centre is at (x, z)."""
        points = [
            self.project(x + sx * width / 2, z + sz * length / 2, level)
            for sx in (-1, 1)
            for sz in (-1, 1)
            for level in (0.0, 0.55 * height)
        ] + [
            self.project(x + sx * width * 0.4, z + sz * length * 0.3, height)
            for sx in (-1, 1)
            for sz in (-1, 1)
        ]
        xs, ys = zip(*points, strict=True)
        return min(xs), min(ys), max(xs), max(ys)

    def parked(self, name: str, **size: float) -> Box:
        return self.vehicle(SPOTS.index(name) * PITCH, **size)
