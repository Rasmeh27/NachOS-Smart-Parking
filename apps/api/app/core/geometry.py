from collections.abc import Sequence
from itertools import combinations

Point = tuple[float, float]
MIN_AREA = 1e-5


def signed_area(polygon: Sequence[Point]) -> float:
    pairs = zip(polygon, [*polygon[1:], polygon[0]], strict=True)
    return sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in pairs) / 2


def _cross(o: Point, a: Point, b: Point) -> float:
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _on_segment(a: Point, b: Point, p: Point) -> bool:
    return min(a[0], b[0]) <= p[0] <= max(a[0], b[0]) and min(a[1], b[1]) <= p[1] <= max(a[1], b[1])


def _segments_touch(a: Point, b: Point, c: Point, d: Point) -> bool:
    d1, d2, d3, d4 = _cross(c, d, a), _cross(c, d, b), _cross(a, b, c), _cross(a, b, d)
    if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)) and all((d1, d2, d3, d4)):
        return True
    return (
        (d1 == 0 and _on_segment(c, d, a))
        or (d2 == 0 and _on_segment(c, d, b))
        or (d3 == 0 and _on_segment(a, b, c))
        or (d4 == 0 and _on_segment(a, b, d))
    )


def is_simple(polygon: Sequence[Point]) -> bool:
    count = len(polygon)
    if count < 3 or len(set(polygon)) != count:
        return False
    edges = [(polygon[i], polygon[(i + 1) % count]) for i in range(count)]
    for (i, first), (j, second) in combinations(enumerate(edges), 2):
        if j - i == 1 or (i == 0 and j == count - 1):
            # Neighbouring edges share a vertex; they only clash when one folds back on the other.
            shared, a, b = (
                (first[1], first[0], second[1]) if j - i == 1 else (first[0], first[1], second[0])
            )
            dot = (a[0] - shared[0]) * (b[0] - shared[0]) + (a[1] - shared[1]) * (b[1] - shared[1])
            if _cross(shared, a, b) == 0 and dot > 0:
                return False
        elif _segments_touch(*first, *second):
            return False
    return True


def polygon_problem(polygon: Sequence[Point]) -> str | None:
    """Spanish description of what is wrong with the polygon, or None if it is usable."""
    if len(polygon) < 3:
        return "necesita al menos 3 puntos"
    if len(polygon) > 40:
        return "admite 40 puntos como máximo"
    if any(not (0 <= x <= 1 and 0 <= y <= 1) for x, y in polygon):
        return "tiene puntos fuera del encuadre (coordenadas de 0 a 1)"
    if not is_simple(polygon):
        return "se cruza consigo mismo o repite puntos"
    if abs(signed_area(polygon)) < MIN_AREA:
        return "es demasiado pequeño"
    return None
