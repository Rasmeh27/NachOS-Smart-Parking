"""Plane geometry in pure Python. Polygons are sequences of (x, y)."""

from collections.abc import Sequence

Point = tuple[float, float]
Polygon = Sequence[Point]
Box = tuple[float, float, float, float]


def signed_area(polygon: Polygon) -> float:
    total = 0.0
    for index, (x1, y1) in enumerate(polygon):
        x2, y2 = polygon[(index + 1) % len(polygon)]
        total += x1 * y2 - x2 * y1
    return total / 2


def area(polygon: Polygon) -> float:
    return abs(signed_area(polygon)) if len(polygon) >= 3 else 0.0


def centroid(polygon: Polygon) -> Point:
    signed = signed_area(polygon)
    if signed == 0:
        return (
            sum(x for x, _ in polygon) / len(polygon),
            sum(y for _, y in polygon) / len(polygon),
        )
    cx = cy = 0.0
    for index, (x1, y1) in enumerate(polygon):
        x2, y2 = polygon[(index + 1) % len(polygon)]
        cross = x1 * y2 - x2 * y1
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    return cx / (6 * signed), cy / (6 * signed)


def contains(polygon: Polygon, point: Point) -> bool:
    x, y = point
    inside = False
    for index, (x1, y1) in enumerate(polygon):
        x2, y2 = polygon[(index + 1) % len(polygon)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def clip(subject: Polygon, window: Polygon) -> list[Point]:
    """Sutherland-Hodgman. `window` must be convex; `subject` can have any shape."""
    if signed_area(window) < 0:
        window = list(reversed(window))
    output = list(subject)
    for index, (ax, ay) in enumerate(window):
        if not output:
            break
        bx, by = window[(index + 1) % len(window)]

        def side(point: Point, ax=ax, ay=ay, bx=bx, by=by) -> float:
            return (bx - ax) * (point[1] - ay) - (by - ay) * (point[0] - ax)

        source, output = output, []
        previous = source[-1]
        before = side(previous)
        for current in source:
            now = side(current)
            if (before >= 0) != (now >= 0):
                ratio = before / (before - now)
                output.append(
                    (
                        previous[0] + ratio * (current[0] - previous[0]),
                        previous[1] + ratio * (current[1] - previous[1]),
                    )
                )
            if now >= 0:
                output.append(current)
            previous, before = current, now
    return output


def overlap_area(subject: Polygon, window: Polygon) -> float:
    return area(clip(subject, window))


def box_polygon(box: Box) -> list[Point]:
    x1, y1, x2, y2 = box
    return [(x1, y1), (x2, y1), (x2, y2), (x1, y2)]


def bounds(polygon: Polygon) -> Box:
    xs, ys = [x for x, _ in polygon], [y for _, y in polygon]
    return min(xs), min(ys), max(xs), max(ys)
