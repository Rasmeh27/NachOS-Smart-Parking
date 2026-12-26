"""Measures the detector and the assignment methods on the private reference photos.

    python -m scripts.evaluate_photos                 # every model on every device
    python -m scripts.evaluate_photos --device cpu

It only prints numbers. It needs private/reference/*.webp and private/calibration/*.json, which
are never part of the repository, and does not write or send any image.
"""

import argparse
import json
import statistics
import sys
import time
from dataclasses import replace
from itertools import combinations
from pathlib import Path

import numpy as np

from calibration.client import CameraCalibration
from calibration.layout import load_layout
from camera.sources import decode_image
from detection.base import Detection, DetectorUnavailableError
from detection.models import MODELS
from detection.yolox import YoloxDetector
from occupancy.assignment import SpotAssigner
from occupancy.geometry import Box, area, box_polygon, overlap_area
from occupancy.types import Vehicle

REPO = Path(__file__).resolve().parents[3]
PHOTOS = {
    "zone-a": {"A-01": True, "A-02": True, "A-03": False, "A-04": True},
    # B-04 is almost entirely behind an awning: None = must not be called free with confidence
    "zone-b": {"B-01": True, "B-02": True, "B-03": True, "B-04": None},
}
RULES = {"min_overlap": 0.30, "misparked_overlap": 0.25}
THRESHOLD = 0.35
TRIALS = 200


def photo_path(name: str) -> Path:
    return REPO / "private" / "reference" / f"{name}.webp"


def calibration_path(name: str) -> Path:
    return REPO / "private" / "calibration" / f"{name}.json"


def load(name: str) -> tuple[np.ndarray, CameraCalibration]:
    image = decode_image(photo_path(name).read_bytes())
    calibration = json.loads(calibration_path(name).read_text(encoding="utf-8"))
    return image, CameraCalibration.from_json(calibration)


def to_vehicles(detections: list[Detection]) -> list[Vehicle]:
    return [
        Vehicle(item.kind, item.confidence, item.box, index, item.confidence >= THRESHOLD)
        for index, item in enumerate(detections)
        if item.kind in ("car", "truck", "bus")
    ]


def assigner_for(calibration: CameraCalibration, *, use_ground: bool) -> SpotAssigner:
    layout = load_layout(REPO / "config" / "residential-demo" / "site.json")
    return SpotAssigner(calibration.spots, layout, calibration.frame, use_ground=use_ground)


# --- methods under comparison: vehicles -> spots considered occupied


def box_cover(calibration: CameraCalibration, vehicles: list[Vehicle]) -> dict[str, bool | None]:
    """Naive reference: a spot is occupied if a box covers enough of its polygon."""
    return {
        name: any(
            overlap_area(points, box_polygon(vehicle.box)) / area(points) >= RULES["min_overlap"]
            for vehicle in vehicles
        )
        for name, points in calibration.spots.items()
    }


def box_iou(calibration: CameraCalibration, vehicles: list[Vehicle]) -> dict[str, bool | None]:
    def iou(points: list, box: Box) -> float:
        common = overlap_area(points, box_polygon(box))
        return common / (area(points) + area(box_polygon(box)) - common)

    return {
        name: any(iou(points, vehicle.box) >= RULES["min_overlap"] for vehicle in vehicles)
        for name, points in calibration.spots.items()
    }


def with_assigner(assigner: SpotAssigner, vehicles: list[Vehicle]) -> dict[str, bool | None]:
    return {name: item.occupied for name, item in assigner.read(vehicles, **RULES).spots.items()}


def jitter(vehicle: Vehicle, noise: np.random.Generator, amount: float) -> Vehicle:
    x1, y1, x2, y2 = vehicle.box
    dx, dy = amount * (x2 - x1), amount * (y2 - y1)
    a, b, c, d = noise.normal(0, 1, 4)
    return replace(vehicle, box=(x1 + a * dx, y1 + b * dy, x2 + c * dx, y2 + d * dy))


def compare(name: str, calibration: CameraCalibration, vehicles: list[Vehicle]) -> None:
    """Removes every subset of vehicles: the right answer for the remaining ones is known."""
    ground = assigner_for(calibration, use_ground=True)
    band = assigner_for(calibration, use_ground=False)
    owners = {
        item.track_id: spot
        for spot, item in ground.read(vehicles, **RULES).spots.items()
        if item.occupied
    }
    assigned = [vehicle for vehicle in vehicles if vehicle.track_id in owners]
    methods = {
        "cobertura de la caja": lambda items: box_cover(calibration, items),
        "IoU caja-polígono": lambda items: box_iou(calibration, items),
        "A. banda inferior": lambda items: with_assigner(band, items),
        "B. plano del suelo": lambda items: with_assigner(ground, items),
    }
    error = f"{100 * ground.plane.error:.2f} %" if ground.plane else "sin plano"
    print(f"\n  Asignación en {name} (reproyección del plano: {error} de la diagonal)")
    print(
        f"  {'método':<22}{'ruido':>6}{'aciertos':>10}{'falsos':>8}{'perdidos':>10}{'sin dato':>10}"
    )
    for amount in (0.0, 0.03, 0.06):
        for label, method in methods.items():
            noise = np.random.default_rng(7)
            right = false = missed = unknown = 0
            for _ in range(1 if amount == 0 else TRIALS // 8):
                for count in range(len(assigned) + 1):
                    for subset in combinations(assigned, count):
                        present = {owners[vehicle.track_id] for vehicle in subset}
                        answer = method([jitter(item, noise, amount) for item in subset])
                        for spot, occupied in answer.items():
                            if occupied is None:
                                unknown += 1
                            elif occupied == (spot in present):
                                right += 1
                            elif occupied:
                                false += 1
                            else:
                                missed += 1
            total = right + false + missed + unknown
            shares = [100 * value / total for value in (right, false, missed, unknown)]
            print(
                f"  {label:<22}{100 * amount:>5.0f}%{shares[0]:>9.1f}%{shares[1]:>7.1f}%"
                f"{shares[2]:>9.1f}%{shares[3]:>9.1f}%"
            )


def careless_calibration(
    calibration: CameraCalibration, vehicles: list[Vehicle], expected: dict[str, bool | None]
) -> None:
    """Moves every corner of the calibration, as if it had been drawn without care."""
    width, height = calibration.frame
    print("  Calibración descuidada (error típico de cada esquina, en % del lado mayor)")
    print(f"  {'método':<22}{'error':>6}{'aciertos':>10}{'falsos':>8}{'perdidos':>10}{'plano':>11}")
    known = {spot: wanted for spot, wanted in expected.items() if wanted is not None}
    for amount in (0.01, 0.02, 0.03):
        scale = amount * max(width, height) * np.array([1 / width, 1 / height])
        for label, use_ground in (("A. banda inferior", False), ("B. plano del suelo", True)):
            noise = np.random.default_rng(11)
            right = false = missed = total = planes = 0
            for _ in range(TRIALS // 2):
                spots = {}
                for name, points in calibration.spots.items():
                    moved = points + noise.normal(0, scale, (len(points), 2))
                    spots[name] = [tuple(point) for point in np.clip(moved, 0, 1)]
                assigner = assigner_for(replace(calibration, spots=spots), use_ground=use_ground)
                planes += assigner.plane is not None
                answer = with_assigner(assigner, vehicles)
                for spot, wanted in known.items():
                    total += 1
                    right += answer[spot] is wanted
                    false += answer[spot] is True and not wanted
                    missed += answer[spot] is False and wanted
            shares = [100 * value / total for value in (right, false, missed)]
            fitted = f"{100 * planes / (TRIALS // 2):.0f}%" if use_ground else "-"
            print(
                f"  {label:<22}{100 * amount:>5.0f}%{shares[0]:>9.1f}%{shares[1]:>7.1f}%"
                f"{shares[2]:>9.1f}%{fitted:>11}"
            )


def latency(detector: YoloxDetector, image: np.ndarray, runs: int = 30) -> tuple[float, float]:
    times = []
    for _ in range(runs + 3):
        started = time.perf_counter()
        detector.detect(image)
        times.append(1000 * (time.perf_counter() - started))
    kept = sorted(times[3:])
    return statistics.median(kept), kept[int(0.95 * len(kept)) - 1]


def report(detector: YoloxDetector, *, methods: bool) -> bool:
    info, correct = detector.info, True
    for name, expected in PHOTOS.items():
        image, calibration = load(name)
        middle, high = latency(detector, image)
        vehicles = to_vehicles(detector.detect(image))
        print(f"\n{name} · {info.model} en {info.device}: {middle:.1f} ms (p95 {high:.1f} ms)")
        assigner = assigner_for(calibration, use_ground=True)
        started = time.perf_counter()
        reading = assigner.read(vehicles, **RULES)
        spent = 1000 * (time.perf_counter() - started)
        for spot, wanted in expected.items():
            item = reading.spots[spot]
            shown = {True: "ocupado", False: "libre", None: "sin dato"}[item.occupied]
            fine = item.occupied is not False if wanted is None else item.occupied == wanted
            correct &= fine
            seen = f"{item.vehicle_class} {item.detection_confidence:.2f}" if item.occupied else "-"
            print(
                f"  {spot}: {shown:<9} detector {seen:<11} estado {item.confidence:.2f}"
                f"  solape {item.overlap:.2f}  visible {100 * assigner.visibility[spot]:.0f} %"
                f"  {'ok' if fine else 'ERROR'}"
            )
        extra = len([v for v in vehicles if v.reliable]) - sum(
            1 for item in reading.spots.values() if item.occupied
        )
        print(
            f"  sin espacio: {extra} · mal estacionados: {len(reading.misparked)} · {spent:.1f} ms"
        )
        if methods:
            reliable = [vehicle for vehicle in vehicles if vehicle.reliable]
            compare(name, calibration, reliable)
            careless_calibration(calibration, reliable, expected)
    return correct


def main() -> int:
    parser = argparse.ArgumentParser(description="Mide la detección en las fotos privadas.")
    parser.add_argument("--device", choices=["cuda", "cpu"], help="por defecto, los dos")
    parser.add_argument("--model", choices=list(MODELS), help="por defecto, los dos")
    options = parser.parse_args()
    missing = [
        path
        for name in PHOTOS
        for path in (photo_path(name), calibration_path(name))
        if not path.is_file()
    ]
    if missing:
        print(f"Falta material privado: {', '.join(path.name for path in missing)}")
        return 1
    correct = True
    for device in [options.device] if options.device else ["cuda", "cpu"]:
        for model in [options.model] if options.model else list(MODELS):
            try:
                detector = YoloxDetector(MODELS[model], device)
            except DetectorUnavailableError as error:
                print(error)
                return 1
            if detector.info.device != device:
                print(f"\n{model}: {device} no está disponible.")
                continue
            correct &= report(detector, methods=model == "yolox_m" and device != "cpu")
    return 0 if correct else 2


if __name__ == "__main__":
    sys.exit(main())
