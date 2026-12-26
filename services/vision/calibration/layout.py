"""Ground position of each spot, in metres, taken from the editable scenario (site.json)."""

import json
import logging
import math
from pathlib import Path

from occupancy.geometry import Point

logger = logging.getLogger(__name__)


def spot_corners(position: Point, rotation_deg: float, size: Point) -> list[Point]:
    """`rotation_deg` is the heading of the nose: 0 = north (-z), 90 = east (+x)."""
    heading = math.radians(rotation_deg)
    forward = (math.sin(heading), -math.cos(heading))
    side = (-forward[1], forward[0])
    half_width, half_length = size[0] / 2, size[1] / 2
    return [
        (
            position[0] + along * half_length * forward[0] + across * half_width * side[0],
            position[1] + along * half_length * forward[1] + across * half_width * side[1],
        )
        for along, across in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]


def load_layout(path: Path) -> dict[str, list[Point]]:
    try:
        site = json.loads(path.read_text(encoding="utf-8"))
        return {
            item["id"]: spot_corners(item["position"], item["rotationDeg"], item["size"])
            for item in site["spots"]
        }
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        logger.warning("Sin plano del estacionamiento (%s): %s", path, error)
        return {}
