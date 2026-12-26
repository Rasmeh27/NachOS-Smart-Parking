"""Ground plane recovered from the calibrated spots.

Knowing the size and layout of the spots (site.json) and where they are seen (calibration), the
homography ground -> image follows. Assuming square pixels and a centred principal point, the
homography also yields the vertical direction, so a vehicle can be placed on the ground as a solid
with height instead of a flat rectangle. That is what separates a tall vehicle that merely covers
the neighbouring spot in the picture from one that really stands on it.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from occupancy.geometry import Box, Point, signed_area

MIN_QUADS = 2
MAX_REPROJECTION = 0.03  # fraction of the frame diagonal

# length, width and height in metres, with the tolerance allowed when fitting
SIZES: dict[str, tuple[np.ndarray, np.ndarray]] = {
    "car": (np.array([4.4, 1.8, 1.55]), np.array([0.50, 0.12, 0.20])),
    "truck": (np.array([4.7, 1.9, 1.75]), np.array([0.55, 0.12, 0.20])),
    "bus": (np.array([7.0, 2.2, 2.6]), np.array([1.20, 0.20, 0.40])),
    "motorcycle": (np.array([2.1, 0.8, 1.2]), np.array([0.20, 0.10, 0.20])),
}
# body up to the waistline and a shorter, narrower cabin: closer to a car than a plain box
_BODY = np.array([[sx * 0.5, sy * 0.5, z] for z in (0.0, 0.55) for sx in (-1, 1) for sy in (-1, 1)])
_CABIN = np.array([[sx * 0.30, sy * 0.40, 1.0] for sx in (-1, 1) for sy in (-1, 1)])
_SHAPE = np.vstack([_BODY, _CABIN])


@dataclass(frozen=True)
class Placement:
    """Vehicle on the ground, in metres."""

    footprint: list[Point]
    error: float  # worst box edge mismatch, relative to the box size
    plausible: bool  # the solid that explains the box has the size of a real vehicle


def _homography(ground: np.ndarray, image: np.ndarray) -> np.ndarray | None:
    def normaliser(points: np.ndarray) -> np.ndarray:
        centre = points.mean(axis=0)
        scale = np.sqrt(2) / max(np.linalg.norm(points - centre, axis=1).mean(), 1e-9)
        return np.array([[scale, 0, -scale * centre[0]], [0, scale, -scale * centre[1]], [0, 0, 1]])

    to_g, to_i = normaliser(ground), normaliser(image)
    g = np.column_stack([ground, np.ones(len(ground))]) @ to_g.T
    p = np.column_stack([image, np.ones(len(image))]) @ to_i.T
    zeros = np.zeros_like(g)
    rows = np.vstack(
        [
            np.hstack([g, zeros, -p[:, :1] * g]),
            np.hstack([zeros, g, -p[:, 1:2] * g]),
        ]
    )
    try:
        solution = np.linalg.svd(rows)[2][-1].reshape(3, 3)
        matrix = np.linalg.inv(to_i) @ solution @ to_g
    except np.linalg.LinAlgError:
        return None
    # Points in front of the camera must keep a positive depth.
    depth = np.column_stack([ground, np.ones(len(ground))]) @ matrix[2]
    if np.all(depth < 0):
        matrix, depth = -matrix, -depth
    return matrix if np.all(depth > 1e-12) else None


def _project(matrix: np.ndarray, points: np.ndarray) -> np.ndarray:
    homogeneous = np.column_stack([points, np.ones(len(points))]) @ matrix.T
    return homogeneous[:, :2] / homogeneous[:, 2:3]


class GroundPlane:
    def __init__(
        self, camera: np.ndarray, spots: dict[str, np.ndarray], size: tuple[int, int], error: float
    ) -> None:
        self._camera = camera  # 3x4: metres (x, y, height) -> pixels
        self.spots = spots
        self.size = size
        self.error = error  # RMS reprojection, fraction of the diagonal

    @classmethod
    def fit(
        cls,
        polygons: Mapping[str, Sequence[Point]],
        layout: Mapping[str, Sequence[Point]],
        size: tuple[int, int],
    ) -> "GroundPlane | None":
        """`polygons` normalised to 0..1; `layout` with the four corners of each spot in metres."""
        width, height = size
        names = [name for name, points in polygons.items() if len(points) == 4 and name in layout]
        if len(names) < MIN_QUADS:
            return None
        image, ground = {}, {}
        for name in names:
            quad = [(x * width, y * height) for x, y in polygons[name]]
            corners = list(layout[name])
            if (signed_area(quad) > 0) != (signed_area(corners) > 0):
                quad.reverse()
            image[name], ground[name] = np.array(quad), np.array(corners, dtype=float)

        best: tuple[float, np.ndarray] | None = None
        for seed in names:
            for turn in range(4):
                matrix = _homography(ground[seed], np.roll(image[seed], turn, axis=0))
                if matrix is None:
                    continue
                matched = []
                for name in names:
                    guess = _project(matrix, ground[name])
                    turns = [np.roll(image[name], k, axis=0) for k in range(4)]
                    matched.append(min(turns, key=lambda t, g=guess: float(((t - g) ** 2).sum())))
                all_ground = np.vstack([ground[name] for name in names])
                all_image = np.vstack(matched)
                refined = _homography(all_ground, all_image)
                if refined is None:
                    continue
                squared = ((_project(refined, all_ground) - all_image) ** 2).sum(axis=1).mean()
                error = float(np.sqrt(squared)) / float(np.hypot(width, height))
                if best is None or error < best[0]:
                    best = (error, refined)
        if best is None or best[0] > MAX_REPROJECTION:
            return None
        camera = cls._with_height(best[1], size)
        if camera is None:
            return None
        spots = {name: np.array(corners, dtype=float) for name, corners in layout.items()}
        return cls(camera, spots, size, best[0])

    @staticmethod
    def _with_height(matrix: np.ndarray, size: tuple[int, int]) -> np.ndarray | None:
        width, height = size
        centre = np.array([[1, 0, -width / 2], [0, 1, -height / 2], [0, 0, 1]])
        h = centre @ matrix
        # Orthogonality and equal length of the ground axes give two equations for 1/f^2.
        a = np.array(
            [
                h[0, 0] * h[0, 1] + h[1, 0] * h[1, 1],
                h[0, 0] ** 2 + h[1, 0] ** 2 - h[0, 1] ** 2 - h[1, 1] ** 2,
            ]
        )
        b = -np.array([h[2, 0] * h[2, 1], h[2, 0] ** 2 - h[2, 1] ** 2])
        inverse_square = float(a @ b) / float(a @ a) if a @ a > 0 else 0.0
        reach = float(max(size))
        focal = 1 / np.sqrt(inverse_square) if inverse_square > 0 else reach
        focal = float(np.clip(focal, 0.5 * reach, 4 * reach))  # 90 to 14 degrees of view

        pose = np.diag([1 / focal, 1 / focal, 1]) @ h
        scale = (np.linalg.norm(pose[:, 0]) + np.linalg.norm(pose[:, 1])) / 2
        if scale <= 0:
            return None
        pose /= scale
        u, _, vt = np.linalg.svd(np.column_stack([pose[:, 0], pose[:, 1]]), full_matrices=False)
        axes = u @ vt
        up = np.cross(axes[:, 0], axes[:, 1])
        # Vector from the ground to the camera, seen in camera coordinates: up points towards it.
        if up @ -pose[:, 2] < 0:
            up = -up
        intrinsic = np.linalg.inv(centre) @ np.diag([focal, focal, 1])
        return intrinsic @ np.column_stack([pose[:, 0], pose[:, 1], up, pose[:, 2]])

    def project(self, points: Sequence[Point] | np.ndarray) -> list[Point]:
        """Ground metres -> normalised image coordinates."""
        flat = np.column_stack([np.asarray(points, dtype=float), np.zeros(len(points))])
        pixels = _project(self._camera, flat)
        return [(float(x) / self.size[0], float(y) / self.size[1]) for x, y in pixels]

    def _box_of(self, centre: np.ndarray, size: np.ndarray, axis: np.ndarray) -> np.ndarray | None:
        side = np.array([-axis[1], axis[0]])
        local = _SHAPE * size
        ground = centre + local[:, :1] * axis + local[:, 1:2] * side
        solid = np.column_stack([ground, local[:, 2], np.ones(len(local))]) @ self._camera.T
        if np.any(solid[:, 2] <= 1e-9):
            return None
        pixels = solid[:, :2] / solid[:, 2:3]
        return np.concatenate([pixels.min(axis=0), pixels.max(axis=0)])

    def expected_box(self, spot: str) -> Box | None:
        """Box that a car parked in the middle of `spot` would have, normalised."""
        axis = self._axis(spot)
        pixels = self._box_of(self.spots[spot].mean(axis=0), SIZES["car"][0], axis)
        if pixels is None:
            return None
        width, height = self.size
        x1, y1, x2, y2 = (pixels / np.array([width, height, width, height])).tolist()
        return x1, y1, x2, y2

    def _axis(self, spot: str) -> np.ndarray:
        edges = np.roll(self.spots[spot], -1, axis=0) - self.spots[spot]
        axis = edges[int(np.argmax(np.linalg.norm(edges, axis=1)))]
        return axis / np.linalg.norm(axis)

    def place(self, box: Box, kind: str, spot: str) -> Placement | None:
        """Finds where a vehicle parked in the direction of `spot` would produce this box."""
        axis = self._axis(spot)
        mean, tolerance = SIZES.get(kind, SIZES["car"])

        width, height = self.size
        target = np.array([box[0] * width, box[1] * height, box[2] * width, box[3] * height])
        extent = np.array([target[2] - target[0], target[3] - target[1]] * 2)
        # An edge cut by the frame says nothing about where the vehicle ends.
        cut = np.array([box[0] <= 0.004, box[1] <= 0.004, box[2] >= 0.996, box[3] >= 0.996])
        weight = np.where(cut, 0.0, 1 / (0.03 * extent))

        state = np.concatenate([self.spots[spot].mean(axis=0), mean])

        def residual(values: np.ndarray) -> np.ndarray | None:
            guess = self._box_of(values[:2], values[2:], axis)
            if guess is None:
                return None
            return np.concatenate([(guess - target) * weight, (values[2:] - mean) / tolerance])

        current = residual(state)
        if current is None:
            return None
        damping = 1e-2
        for _ in range(12):
            jacobian = np.empty((len(current), 5))
            for index in range(5):
                step = state.copy()
                step[index] += 1e-3
                moved = residual(step)
                if moved is None:
                    return None
                jacobian[:, index] = (moved - current) / 1e-3
            normal = jacobian.T @ jacobian
            change = np.linalg.solve(
                normal + damping * np.diag(np.diag(normal) + 1e-9), -jacobian.T @ current
            )
            candidate = residual(state + change)
            if candidate is not None and candidate @ candidate < current @ current:
                state, current = state + change, candidate
                damping = max(damping / 5, 1e-6)
                if np.abs(change[:2]).max() < 1e-3:
                    break
            else:
                damping *= 10
        half_l, half_w = state[2] / 2 * axis, state[3] / 2 * np.array([-axis[1], axis[0]])
        rectangle = [
            state[:2] + a * half_l + b * half_w for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ]
        return Placement(
            footprint=[(float(x), float(y)) for x, y in rectangle],
            error=float(np.abs(current[:4] * 0.03).max()),
            plausible=bool(np.all((state[2:] > 0.55 * mean) & (state[2:] < 1.6 * mean))),
        )
