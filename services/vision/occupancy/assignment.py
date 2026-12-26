"""Decides which vehicle stands on which spot in a single frame.

Two ways of measuring how much of a vehicle is on a spot:

* ground: the vehicle is placed as a solid on the ground plane and the areas are compared in
  metres. Needs the layout of the spots and at least two four-sided polygons.
* band: the lower part of the box stands for the tyres. Works with any calibration, but it is
  only an approximation when the vehicle is seen at an angle.

docs/VISION.md has the measurements behind the constants.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from statistics import median

import numpy as np
from scipy.optimize import linear_sum_assignment

from occupancy.geometry import (
    Box,
    Point,
    area,
    box_polygon,
    centroid,
    contains,
    overlap_area,
)
from occupancy.ground import GroundPlane
from occupancy.types import Evidence, FrameReading, MisparkedCandidate, Vehicle

BAND_HEIGHT = 0.5
BAND_INSET = 0.08
MIN_BAND_AGREEMENT = 0.10
MAX_PLACEMENT_ERROR = 0.10
# Share of the spot that has to be drawn (visible) to call it empty. Without the ground plane the
# reference is the typical spot, and perspective alone already makes the far ones smaller.
LOW_VISIBILITY_GROUND = 0.5
LOW_VISIBILITY_TYPICAL = 0.4
HIDDEN_BY_VEHICLES = 0.6
# Seen from the side, the lower band of a well parked vehicle already leans over the next spot.
BAND_MISPARKED_MARGIN = 0.10
FORBIDDEN = 1e6


@dataclass(frozen=True)
class _Measure:
    overlaps: dict[str, float]  # share of the vehicle standing on each spot
    contact: list[Point]
    on_ground: bool


def band_of(box: Box) -> list[Point]:
    x1, y1, x2, y2 = box
    inset = BAND_INSET * (x2 - x1)
    return box_polygon((x1 + inset, y2 - BAND_HEIGHT * (y2 - y1), x2 - inset, y2))


def _share(polygon: Sequence[Point], footprint: Sequence[Point]) -> float:
    smallest = min(area(polygon), area(footprint))
    return overlap_area(polygon, footprint) / smallest if smallest > 0 else 0.0


def _touches_frame(box: Box) -> bool:
    return min(box) <= 0.004 or max(box) >= 0.996


class SpotAssigner:
    def __init__(
        self,
        polygons: Mapping[str, Sequence[Point]],
        layout: Mapping[str, Sequence[Point]],
        frame: tuple[int, int],
        *,
        use_ground: bool = True,
    ) -> None:
        self.polygons = {name: list(points) for name, points in polygons.items()}
        known = {name: points for name, points in layout.items() if name in self.polygons}
        self.plane = GroundPlane.fit(self.polygons, known, frame) if use_ground else None
        self.visibility = self._visible_shares()
        self._expected = {
            name: self.plane.expected_box(name) if self.plane and name in self.plane.spots else None
            for name in self.polygons
        }

    def _visible_shares(self) -> dict[str, float]:
        """How much of each spot was drawn. The guide asks to draw only what can be seen."""
        areas = {name: area(points) for name, points in self.polygons.items()}
        typical = median(areas.values()) if areas else 0.0
        shares = {}
        for name, drawn in areas.items():
            full = typical
            if self.plane and name in self.plane.spots:
                full = area(self.plane.project(self.plane.spots[name]))
            shares[name] = min(1.0, drawn / full) if full > 0 else 0.0
        return shares

    def is_low_visibility(self, spot_id: str) -> bool:
        measured = self.plane is not None and spot_id in self.plane.spots
        limit = LOW_VISIBILITY_GROUND if measured else LOW_VISIBILITY_TYPICAL
        return self.visibility[spot_id] < limit

    # --- measuring

    def _measure(self, vehicle: Vehicle) -> _Measure:
        band = band_of(vehicle.box)
        shares = {name: _share(points, band) for name, points in self.polygons.items()}
        overlaps, contact, on_ground = shares, band, False
        nearest = max(shares, key=shares.__getitem__, default=None)
        if self.plane and nearest in self.plane.spots and shares[nearest] >= MIN_BAND_AGREEMENT:
            placement = self.plane.place(vehicle.box, vehicle.kind, nearest)
            if placement and placement.plausible and placement.error <= MAX_PLACEMENT_ERROR:
                full = area(placement.footprint)
                overlaps = {
                    name: overlap_area(self.plane.spots[name].tolist(), placement.footprint) / full
                    if name in self.plane.spots
                    else share
                    for name, share in shares.items()
                }
                contact, on_ground = self.plane.project(placement.footprint), True
        return _Measure(overlaps, contact, on_ground)

    def _match(
        self, vehicles: Sequence[Vehicle], measures: Sequence[_Measure], min_overlap: float
    ) -> dict[int, str]:
        """Best global one-to-one pairing: a vehicle never fills two spots."""
        names = list(self.polygons)
        if not vehicles or not names:
            return {}
        cost = np.full((len(vehicles), len(names)), FORBIDDEN)
        for row, (vehicle, measure) in enumerate(zip(vehicles, measures, strict=True)):
            middle = centroid(measure.contact)
            for column, name in enumerate(names):
                overlap = measure.overlaps[name]
                if overlap >= min_overlap:
                    inside = contains(self.polygons[name], middle)
                    cost[row, column] = -(0.7 * overlap + 0.2 * inside + 0.1 * vehicle.confidence)
        rows, columns = linear_sum_assignment(cost)
        return {
            int(row): names[column]
            for row, column in zip(rows, columns, strict=True)
            if cost[row, column] < 0
        }

    # --- reading a frame

    def read(
        self, vehicles: Sequence[Vehicle], *, min_overlap: float, misparked_overlap: float
    ) -> FrameReading:
        measures = [self._measure(vehicle) for vehicle in vehicles]
        solid = [index for index, vehicle in enumerate(vehicles) if vehicle.reliable]
        faint = [index for index, vehicle in enumerate(vehicles) if not vehicle.reliable]

        def match(indexes: list[int]) -> dict[str, int]:
            pairs = self._match(
                [vehicles[i] for i in indexes], [measures[i] for i in indexes], min_overlap
            )
            return {name: indexes[row] for row, name in pairs.items()}

        owner, suspect = match(solid), match(faint)
        spots = {}
        for name in self.polygons:
            if name in owner:
                index = owner[name]
                spots[name] = self._occupied(name, vehicles[index], measures[index])
            else:
                others = [i for i in solid if owner.get(name) != i]
                spots[name] = self._not_occupied(
                    name, vehicles, measures, others, suspect.get(name), misparked_overlap
                )
        return FrameReading(
            spots=spots,
            misparked=self._misparked(vehicles, measures, owner, misparked_overlap),
            contacts=[measure.contact for measure in measures],
        )

    def _occupied(self, name: str, vehicle: Vehicle, measure: _Measure) -> Evidence:
        overlap = measure.overlaps[name]
        confidence = 0.5 * vehicle.confidence + 0.5 * min(1.0, overlap / 0.6)
        if not measure.on_ground:
            confidence *= 0.9
        if self.is_low_visibility(name):
            confidence *= 0.6
        return Evidence(
            occupied=True,
            confidence=round(confidence, 3),
            overlap=round(overlap, 3),
            detection_confidence=round(vehicle.confidence, 3),
            vehicle_class=vehicle.kind,
            track_id=vehicle.track_id,
        )

    def _not_occupied(
        self,
        name: str,
        vehicles: Sequence[Vehicle],
        measures: Sequence[_Measure],
        others: Sequence[int],
        suspect: int | None,
        misparked_overlap: float,
    ) -> Evidence:
        """No vehicle was matched. That only means "free" if the spot can really be seen."""
        overlap = round(max((measures[i].overlaps[name] for i in others), default=0.0), 3)
        if self.is_low_visibility(name):
            return Evidence(None, "low_visibility", overlap=overlap)
        if suspect is not None:
            return Evidence(
                None,
                "low_visibility",
                overlap=round(measures[suspect].overlaps[name], 3),
                detection_confidence=round(vehicles[suspect].confidence, 3),
            )
        hidden = self._hidden_share(name, [vehicles[i].box for i in others])
        if hidden >= HIDDEN_BY_VEHICLES or overlap >= misparked_overlap:
            return Evidence(None, "occluded", overlap=overlap)
        return Evidence(False, confidence=round(0.95 * (1 - 0.5 * hidden), 3), overlap=overlap)

    def _hidden_share(self, name: str, boxes: Sequence[Box]) -> float:
        """How much of a car parked here would be behind the other vehicles."""
        expected = self._expected[name]
        target = box_polygon(expected) if expected else self.polygons[name]
        full = area(target)
        # The largest single cover: adding overlapping boxes up would count areas twice.
        return max((overlap_area(target, box_polygon(box)) / full for box in boxes), default=0.0)

    def _misparked(
        self,
        vehicles: Sequence[Vehicle],
        measures: Sequence[_Measure],
        owner: Mapping[str, int],
        threshold: float,
    ) -> list[MisparkedCandidate]:
        found: dict[str, MisparkedCandidate] = {}
        for primary, index in owner.items():
            vehicle, measure = vehicles[index], measures[index]
            for other, invaded in measure.overlaps.items():
                if other == primary or invaded < threshold:
                    continue
                if not measure.on_ground:
                    # `overlaps` is relative to the smaller shape; what matters here is the vehicle.
                    band = area(measure.contact)
                    invaded = overlap_area(self.polygons[other], measure.contact) / band
                    if invaded < threshold + BAND_MISPARKED_MARGIN:
                        continue
                clear = (
                    measure.on_ground
                    and not _touches_frame(vehicle.box)
                    and not self.is_low_visibility(primary)
                    and not self.is_low_visibility(other)
                )
                candidate = MisparkedCandidate(
                    spot_ids=(primary, other),
                    review_state="possible" if clear else "pending_review",
                    confidence=round(vehicle.confidence * min(1.0, invaded / 0.5), 3),
                )
                known = found.get(candidate.key)
                if known is None or candidate.confidence > known.confidence:
                    found[candidate.key] = candidate
        return list(found.values())
