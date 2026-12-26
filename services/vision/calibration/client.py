"""Calibration and settings come from the API. A local copy lets the service work without it."""

import json
import logging
import threading
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import httpx

from occupancy.geometry import Point

logger = logging.getLogger(__name__)
POLL_SEC = 3.0
ASPECT_TOLERANCE = 0.02
Origin = Literal["api", "cache", "none"]


@dataclass(frozen=True)
class CameraCalibration:
    camera_id: str
    version: int
    frame: tuple[int, int] | None
    spots: dict[str, list[Point]]
    masks: list[list[Point]]

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> "CameraCalibration":
        def points(raw: Sequence[Sequence[float]]) -> list[Point]:
            return [(float(x), float(y)) for x, y in raw]

        frame = data.get("frame")
        return cls(
            camera_id=data["cameraId"],
            version=int(data["version"]),
            frame=(int(frame["width"]), int(frame["height"])) if frame else None,
            spots={item["spotId"]: points(item["polygon"]) for item in data["spots"]},
            masks=[points(item["polygon"]) for item in data.get("privacyMasks", [])],
        )

    def fits(self, width: int, height: int) -> bool:
        """The polygons only make sense while the framing keeps its proportions."""
        if self.frame is None:
            return True
        reference = self.frame[0] / self.frame[1]
        return abs((width / height) / reference - 1) <= ASPECT_TOLERANCE


@dataclass(frozen=True)
class RemoteSettings:
    occupy_confirm_sec: float = 3
    release_confirm_sec: float = 5
    stale_after_sec: float = 10
    min_detection_confidence: float = 0.35
    min_spot_overlap: float = 0.30
    misparked_overlap: float = 0.25
    misparked_confirm_sec: float = 6
    detect_motorcycles: bool = False

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> "RemoteSettings":
        engine = data["engine"]
        return cls(
            occupy_confirm_sec=float(engine["occupyConfirmSec"]),
            release_confirm_sec=float(engine["releaseConfirmSec"]),
            stale_after_sec=float(engine["staleAfterSec"]),
            min_detection_confidence=float(engine["minDetectionConfidence"]),
            min_spot_overlap=float(engine["minSpotOverlap"]),
            misparked_overlap=float(engine["misparkedOverlap"]),
            misparked_confirm_sec=float(engine["misparkedConfirmSec"]),
            detect_motorcycles=bool(engine["detectMotorcycles"]),
        )


class UnknownCameraError(LookupError):
    pass


class ConfigSync:
    """Keeps the settings and the calibration of the active camera up to date in background."""

    def __init__(self, http: httpx.Client, cache_dir: Path, *, interval: float = POLL_SEC) -> None:
        self._http = http
        self._cache_dir = cache_dir
        self._interval = interval
        self._lock = threading.Lock()
        self._camera_id: str | None = None
        self._calibration: CameraCalibration | None = None
        self._settings = self._cached("settings", RemoteSettings.from_json) or RemoteSettings()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def settings(self) -> RemoteSettings:
        return self._settings

    @property
    def calibration(self) -> CameraCalibration | None:
        return self._calibration

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="config-sync", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(5)

    def use_camera(self, camera_id: str) -> None:
        calibration, _ = self.load(camera_id)
        with self._lock:
            self._camera_id, self._calibration = camera_id, calibration
        self.refresh_settings()

    def load(self, camera_id: str) -> tuple[CameraCalibration | None, Origin]:
        """Raises UnknownCameraError only when the API answers that the camera does not exist."""
        name = f"calibration-{camera_id}"
        try:
            response = self._http.get(f"/api/v1/calibrations/{camera_id}")
            if response.status_code == 404:
                raise UnknownCameraError(camera_id)
            data = response.raise_for_status().json()
            calibration = CameraCalibration.from_json(data)
            self._store(name, data)
            return calibration, "api"
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            logger.debug("Calibración no disponible en la API: %s", error)
        cached = self._cached(name, CameraCalibration.from_json)
        return cached, "cache" if cached else "none"

    def reload(self) -> tuple[CameraCalibration | None, Origin]:
        with self._lock:
            camera_id = self._camera_id
        if camera_id is None:
            return None, "none"
        calibration, origin = self.load(camera_id)
        with self._lock:
            if self._camera_id == camera_id:
                self._calibration = calibration
        return calibration, origin

    def refresh_settings(self) -> None:
        try:
            data = self._http.get("/api/v1/settings").raise_for_status().json()
            self._settings = RemoteSettings.from_json(data)
            self._store("settings", data)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            logger.debug("Ajustes no disponibles en la API: %s", error)

    def _run(self) -> None:
        while not self._stop.is_set():
            self.refresh_settings()
            try:
                self.reload()
            except UnknownCameraError as error:
                logger.warning("La API ya no reconoce la cámara %s.", error)
            self._stop.wait(self._interval)

    def _store(self, name: str, data: dict[str, Any]) -> None:
        path = self._cache_dir / f"{name}.json"
        text = json.dumps(data, ensure_ascii=False)
        try:
            if path.is_file() and path.read_text(encoding="utf-8") == text:
                return
            self._cache_dir.mkdir(parents=True, exist_ok=True)
            partial = path.with_suffix(".tmp")
            partial.write_text(text, encoding="utf-8")
            partial.replace(path)
        except OSError as error:
            logger.warning("No se pudo guardar la copia local %s: %s", name, error)

    def _cached[Item](self, name: str, build: "type[Item] | Any") -> Item | None:
        try:
            return build(json.loads((self._cache_dir / f"{name}.json").read_text(encoding="utf-8")))
        except (OSError, ValueError, KeyError, TypeError):
            return None
