import cv2
import numpy as np

from occupancy.engine import SpotReport
from occupancy.geometry import Point, centroid
from occupancy.types import Vehicle

COLOURS = {"AVAILABLE": (120, 200, 60), "OCCUPIED": (60, 90, 235), "UNKNOWN": (170, 170, 170)}
LABELS = {"AVAILABLE": "LIBRE", "OCCUPIED": "OCUPADO", "UNKNOWN": "SIN DATO"}
VEHICLE = (240, 180, 40)


def draw_overlay(
    image: np.ndarray,
    polygons: dict[str, list[Point]],
    reports: list[SpotReport],
    vehicles: list[Vehicle],
    contacts: list[list[Point]],
) -> np.ndarray:
    result = image.copy()
    height, width = result.shape[:2]
    line = max(1, round(max(width, height) / 600))
    scale = max(0.4, max(width, height) / 1800)

    def pixels(points: list[Point]) -> np.ndarray:
        return np.rint(np.array(points) * (width, height)).astype(np.int32)

    def label(text: str, at: tuple[int, int], colour: tuple[int, int, int]) -> None:
        (w, h), base = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, scale, line)
        x, y = max(0, min(at[0], width - w)), max(h + base, min(at[1], height - base))
        cv2.rectangle(result, (x - 2, y - h - base), (x + w + 2, y + base), (25, 25, 25), -1)
        cv2.putText(
            result, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, scale, colour, line, cv2.LINE_AA
        )

    tint = result.copy()
    known = [report for report in reports if report.spot_id in polygons]
    for report in known:
        cv2.fillPoly(tint, [pixels(polygons[report.spot_id])], COLOURS[report.status])
    cv2.addWeighted(tint, 0.25, result, 0.75, 0, dst=result)
    for report in known:
        points = pixels(polygons[report.spot_id])
        cv2.polylines(result, [points], True, COLOURS[report.status], line * 2, cv2.LINE_AA)

    for vehicle, contact in zip(vehicles, contacts, strict=False):
        x1, y1, x2, y2 = vehicle.box
        colour = VEHICLE if vehicle.reliable else (110, 110, 110)
        corner, opposite = pixels([(x1, y1), (x2, y2)])
        cv2.rectangle(result, tuple(corner.tolist()), tuple(opposite.tolist()), colour, line)
        cv2.polylines(result, [pixels(contact)], True, (255, 255, 255), line, cv2.LINE_AA)
        identity = f"#{vehicle.track_id} " if vehicle.track_id is not None else ""
        label(f"{identity}{vehicle.kind} {vehicle.confidence:.2f}", tuple(corner.tolist()), colour)

    for report in known:
        x, y = pixels([centroid(polygons[report.spot_id])])[0].tolist()
        confidence = (
            f" {report.state_confidence:.2f}" if report.state_confidence is not None else ""
        )
        text = f"{report.spot_id} {LABELS[report.status]}{confidence}"
        label(text, (x - round(60 * scale), y), COLOURS[report.status])
    return result
