"""One running capture: newest frame -> detector -> tracker -> spots -> stable states."""

import logging
import threading
import time
from collections import deque
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime

from calibration.client import CameraCalibration, ConfigSync, RemoteSettings
from camera.capture import Capture, Frame
from detection.base import Box, Detector
from occupancy.assignment import SpotAssigner
from occupancy.engine import AlertReport, EngineConfig, OccupancyEngine, SpotReport
from occupancy.geometry import Point
from occupancy.types import Evidence, FrameReading, Vehicle
from tracking.tracker import VehicleTracker

logger = logging.getLogger(__name__)
IDLE_CHECK_SEC = 0.5

MSG_NOT_CALIBRATED = "La cámara no tiene espacios calibrados."
MSG_ASPECT = "El encuadre cambió de proporción desde la calibración: vuelve a calibrar."
MSG_NO_SIGNAL = "Sin imagen de la cámara."


def utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class Analysis:
    """Everything known about one processed frame. Immutable, so any thread can read it."""

    frame: Frame
    vehicles: list[Vehicle]
    contacts: list[list[Point]]
    people: list[Box]
    evidence: dict[str, Evidence]
    reports: list[SpotReport]
    polygons: dict[str, list[Point]]


@dataclass
class _Scene:
    calibration: CameraCalibration | None = None
    size: tuple[int, int] = (0, 0)
    assigner: SpotAssigner | None = None
    problem: str | None = None
    spot_ids: list[str] = field(default_factory=list)


def engine_config(settings: RemoteSettings) -> EngineConfig:
    return EngineConfig(
        occupy_confirm_sec=settings.occupy_confirm_sec,
        release_confirm_sec=settings.release_confirm_sec,
        stale_after_sec=settings.stale_after_sec,
        misparked_confirm_sec=settings.misparked_confirm_sec,
    )


def build_assigner(
    calibration: CameraCalibration, layout: Mapping[str, Sequence[Point]], size: tuple[int, int]
) -> SpotAssigner:
    # The homography is fitted in the frame used to calibrate, whose proportions are known.
    return SpotAssigner(calibration.spots, layout, calibration.frame or size)


class Pipeline:
    def __init__(
        self,
        camera_id: str,
        capture: Capture,
        detector: Callable[[], Detector | None],
        sync: ConfigSync,
        layout: Mapping[str, Sequence[Point]],
        *,
        max_fps: float,
        on_change: Callable[[], None] = lambda: None,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self.camera_id = camera_id
        self.capture = capture
        self._detector = detector
        self._sync = sync
        self._layout = layout
        self._interval = 1 / max_fps
        self._on_change = on_change
        self._tracker = VehicleTracker()
        self._engine = OccupancyEngine([], engine_config(sync.settings), clock)
        self._scene = _Scene()
        self._analysis: Analysis | None = None
        self._analysed = threading.Condition()
        self._reports: list[SpotReport] = []
        self._alerts: list[AlertReport] = []
        self._times: deque[float] = deque(maxlen=30)
        self._error: str | None = None
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="inference", daemon=True)

    def start(self) -> None:
        self.capture.start()
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self.capture.stop()
        with self._analysed:
            self._analysed.notify_all()
        if self._thread.is_alive():
            self._thread.join(5)

    # --- what other threads read

    @property
    def analysis(self) -> Analysis | None:
        return self._analysis

    @property
    def reports(self) -> list[SpotReport]:
        return self._reports

    @property
    def alerts(self) -> list[AlertReport]:
        return self._alerts

    @property
    def running(self) -> bool:
        return self.capture.active and not self._stop.is_set()

    @property
    def masks(self) -> list[list[Point]]:
        calibration = self._sync.calibration
        return calibration.masks if calibration else []

    @property
    def error(self) -> str | None:
        return self.capture.error or self._error or self._scene.problem

    @property
    def fps(self) -> float | None:
        times = list(self._times)
        if len(times) < 2 or time.monotonic() - times[-1] > 5:
            return None
        return (len(times) - 1) / max(times[-1] - times[0], 1e-6)

    def wait_analysis(self, number: int, timeout: float) -> Analysis | None:
        with self._analysed:
            self._analysed.wait_for(
                lambda: (
                    self._stop.is_set() or (self._analysis and self._analysis.frame.number > number)
                ),
                timeout,
            )
            latest = self._analysis
        return latest if latest and latest.frame.number > number else None

    # --- inference loop

    def _run(self) -> None:
        number = 0
        while not self._stop.is_set():
            frame = self.capture.wait_newer(number, IDLE_CHECK_SEC)
            if self._stop.is_set():
                break
            started = time.monotonic()
            try:
                self._engine.config = engine_config(self._sync.settings)
                detector = self._detector()
                if frame is not None and detector is not None:
                    number = frame.number
                    self._process(frame, detector)
                    self._error = None
                self._expire()
            except Exception as error:  # the loop must survive a bad frame
                logger.exception("Falló el análisis de un fotograma")
                self._error = f"Falló el análisis de la imagen: {error}"
            self._publish_state()
            self._stop.wait(max(0.0, started + self._interval - time.monotonic()))

    def _process(self, frame: Frame, detector: Detector) -> None:
        settings = self._sync.settings
        self._prepare_scene(frame)
        detections = detector.detect(frame.image)
        people = [item.box for item in detections if item.kind == "person"]
        wanted = [
            item
            for item in detections
            if item.kind != "person" and (settings.detect_motorcycles or item.kind != "motorcycle")
        ]
        vehicles = self._tracker.update(wanted, settings.min_detection_confidence, frame.monotonic)
        reading = FrameReading(spots={})
        if self._scene.assigner is not None:
            reading = self._scene.assigner.read(
                vehicles,
                min_overlap=settings.min_spot_overlap,
                misparked_overlap=settings.misparked_overlap,
            )
            self._engine.observe(reading)
        self._times.append(time.monotonic())
        with self._analysed:
            self._analysis = Analysis(
                frame=frame,
                vehicles=vehicles,
                contacts=reading.contacts,
                people=people,
                evidence=reading.spots,
                reports=self._scene_reports(),
                polygons=self._scene.assigner.polygons if self._scene.assigner else {},
            )
            self._analysed.notify_all()

    def _prepare_scene(self, frame: Frame) -> None:
        height, width = frame.image.shape[:2]
        calibration = self._sync.calibration
        scene = self._scene
        if scene.calibration == calibration and scene.size == (width, height):
            return
        scene = _Scene(calibration, (width, height), problem=MSG_NOT_CALIBRATED)
        if calibration is not None and calibration.spots:
            scene.spot_ids = list(calibration.spots)
            if calibration.fits(width, height):
                scene.assigner = build_assigner(calibration, self._layout, (width, height))
                scene.problem = None
            else:
                scene.problem = MSG_ASPECT
        self._engine.set_spots(scene.spot_ids if scene.assigner else [])
        self._scene = scene

    def _expire(self) -> None:
        latest = self.capture.latest
        limit = self._sync.settings.stale_after_sec
        blind = latest is None or time.monotonic() - latest.monotonic > limit
        if not self.capture.active or blind:
            self._engine.signal_lost()
        self._engine.tick()

    def _scene_reports(self) -> list[SpotReport]:
        if self._scene.assigner is not None or not self._scene.spot_ids:
            return self._engine.reports()
        # The polygons no longer match the picture: asserting anything would be guessing.
        now = utc_now()
        return [
            SpotReport(name, "UNKNOWN", "not_calibrated", now, False, None, None, None, None, None)
            for name in self._scene.spot_ids
        ]

    def _publish_state(self) -> None:
        reports, alerts = self._scene_reports(), self._engine.alerts()

        def summary(items: list[SpotReport], notices: list[AlertReport]) -> object:
            return (
                [(item.spot_id, item.status, item.reason) for item in items],
                [(item.key, item.active, item.review_state) for item in notices],
            )

        changed = summary(reports, alerts) != summary(self._reports, self._alerts)
        self._reports, self._alerts = reports, alerts
        if changed:
            self._on_change()
