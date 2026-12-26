"""Ties the pieces together and answers the questions of the HTTP layer."""

import logging
import threading
import time
from collections.abc import Callable
from datetime import datetime
from typing import Any

import httpx
import numpy as np

from app.config import VisionConfig
from app.ingest import IngestReporter
from app.pipeline import MSG_NO_SIGNAL, Analysis, Pipeline, build_assigner, utc_now
from app.schemas import (
    CameraRequest,
    CaptureRequest,
    DetectionOut,
    DetectionsOut,
    DetectorHealth,
    FrameSize,
    SourceInfo,
    SpotEvaluation,
    VisionStatus,
    iso_z,
)
from app.uploads import UploadStore
from calibration.client import CameraCalibration, ConfigSync
from calibration.layout import load_layout
from camera.capture import Capture
from camera.devices import CameraDevice, list_cameras
from camera.sources import FrameSource, ImageSource, UsbCameraSource, VideoFileSource
from detection.base import Detector, DetectorUnavailableError
from detection.yolox import open_detector
from occupancy.engine import SpotReport
from occupancy.geometry import Point
from occupancy.types import Evidence, Vehicle

logger = logging.getLogger(__name__)
FIRST_FRAME_WAIT_SEC = 2.0


class SourceNotFoundError(LookupError):
    pass


def _detections(vehicles: list[Vehicle], contacts: list[list[Point]]) -> list[DetectionOut]:
    # Without a calibration there is nothing to compare with and no footprint is computed.
    padded = contacts or [[] for _ in vehicles]
    return [
        DetectionOut(
            track_id=vehicle.track_id,
            class_=vehicle.kind,
            confidence=round(vehicle.confidence, 3),
            box=tuple(round(value, 5) for value in vehicle.box),
            contact=[(round(x, 5), round(y, 5)) for x, y in contact],
        )
        for vehicle, contact in zip(vehicles, padded, strict=True)
        if vehicle.reliable
    ]


class VisionService:
    def __init__(
        self,
        config: VisionConfig,
        *,
        http: httpx.Client | None = None,
        detector_factory: Callable[[], Detector] | None = None,
        cameras: Callable[..., list[CameraDevice]] = list_cameras,
        usb_source: Callable[..., FrameSource] = UsbCameraSource,
    ) -> None:
        self.config = config
        # trust_env=False: a corporate proxy must never see local traffic.
        self._http = http or httpx.Client(base_url=config.api_url, timeout=2.0, trust_env=False)
        self._factory = detector_factory or (
            lambda: open_detector(config.vision_model, config.vision_device)
        )
        self._cameras = cameras
        self._usb_source = usb_source
        self.uploads = UploadStore(config.vision_data_dir / "uploads")
        self.sync = ConfigSync(self._http, config.vision_data_dir)
        self._layout = load_layout(config.site_config)
        self._reporter = IngestReporter(self._http, self.ingest_payload, config.read_token)
        self._detector: Detector | None = None
        self._detector_error: str | None = None
        self._loader = threading.Thread(target=self._load_detector, name="detector", daemon=True)
        self._pipeline: Pipeline | None = None
        self._last_camera: str | None = None
        self._last_file: str | None = None
        self._lock = threading.Lock()
        self.closing = threading.Event()

    # --- life cycle

    def start(self) -> None:
        self._loader.start()
        self.sync.start()
        self._reporter.start()

    def close(self) -> None:
        self.closing.set()
        self.stop_capture()
        self._reporter.stop()
        self.sync.stop()
        self.uploads.clear()
        self._http.close()

    def _load_detector(self) -> None:
        try:
            detector = self._factory()
            self._detector = detector
            logger.info("Detector %s listo en %s", detector.info.model, detector.info.device)
        except DetectorUnavailableError as error:
            self._detector_error = str(error)
            logger.error("%s", error)
        except Exception as error:
            self._detector_error = f"No se pudo iniciar el detector: {error}"
            logger.exception("No se pudo iniciar el detector")

    # --- capture

    def cameras(self, probe: bool) -> list[CameraDevice]:
        pipeline = self._pipeline
        source = pipeline.capture.source if pipeline and pipeline.running else None
        return self._cameras(probe=probe, busy=getattr(source, "index", None))

    def start_capture(self, request: CaptureRequest) -> VisionStatus:
        with self._lock:
            source, file_id = self._source(request)
            self.sync.use_camera(request.camera_id)
            self._halt(keep_file=file_id)
            pipeline = Pipeline(
                request.camera_id,
                Capture(source),
                lambda: self._detector,
                self.sync,
                self._layout,
                max_fps=self.config.vision_inference_fps,
                on_change=self._reporter.notify,
            )
            self._pipeline = pipeline
            self._last_camera, self._last_file = request.camera_id, file_id
            pipeline.start()
        limit = time.monotonic() + FIRST_FRAME_WAIT_SEC
        while pipeline.capture.state == "connecting" and time.monotonic() < limit:
            time.sleep(0.02)
        self._reporter.notify()
        return self.status()

    def _source(self, request: CaptureRequest) -> tuple[FrameSource, str | None]:
        wanted = request.source
        if isinstance(wanted, CameraRequest):
            names = {device.index: device.name for device in self._cameras()}
            if names and wanted.index not in names:
                raise SourceNotFoundError(f"No hay ninguna cámara con el índice {wanted.index}.")
            label = names.get(wanted.index, f"Cámara {wanted.index}")
            source = self._usb_source(
                wanted.index, label, request.width, request.height, request.fps
            )
            return source, None
        upload = self.uploads.get(wanted.file_id)
        if upload is None or upload.kind != wanted.kind:
            raise SourceNotFoundError("El archivo ya no existe: vuelve a subirlo.")
        if upload.kind == "video":
            video = VideoFileSource(upload.path, upload.name, loop=request.loop, fps=request.fps)
            return video, upload.file_id
        return ImageSource(upload.path, upload.name, fps=request.fps), upload.file_id

    def stop_capture(self) -> VisionStatus:
        with self._lock:
            self._halt(keep_file=None)
        self._reporter.notify()
        return self.status()

    def _halt(self, keep_file: str | None) -> None:
        if self._pipeline is not None:
            self._pipeline.stop()
            self._pipeline = None
        if self._last_file is not None and self._last_file != keep_file:
            self.uploads.discard(self._last_file)
        self._last_file = None

    @property
    def pipeline(self) -> Pipeline | None:
        return self._pipeline

    @property
    def file_in_use(self) -> str | None:
        return self._last_file

    # --- answers

    def detector_health(self) -> DetectorHealth:
        detector = self._detector
        if detector is None:
            error = self._detector_error or "El detector se está cargando."
            return DetectorHealth(ready=False, model=None, device=None, error=error)
        info = detector.info
        return DetectorHealth(ready=True, model=info.model, device=info.device, error=None)

    def status(self) -> VisionStatus:
        health = self.detector_health()
        base = VisionStatus(device=health.device, model=health.model, error=self._detector_error)
        pipeline = self._pipeline
        if pipeline is None:
            return base
        latest, source = pipeline.capture.latest, pipeline.capture.source
        size = (latest.image.shape[1], latest.image.shape[0]) if latest else (None, None)
        stale = latest is not None and time.monotonic() - latest.monotonic > 2
        return base.model_copy(
            update={
                "running": pipeline.running,
                "camera_id": pipeline.camera_id,
                "source": SourceInfo(kind=source.kind, label=source.label),
                "width": size[0],
                "height": size[1],
                "fps_capture": _rounded(pipeline.capture.fps),
                "fps_inference": _rounded(pipeline.fps),
                "last_frame_at": latest.at if latest else None,
                "error": self._detector_error
                or pipeline.error
                or (MSG_NO_SIGNAL if stale else None),
            }
        )

    def ingest_payload(self) -> dict[str, Any]:
        pipeline, status = self._pipeline, self.status()
        now = utc_now()
        payload: dict[str, Any] = {
            "cameraId": self._last_camera or self.config.vision_default_camera,
            "sentAt": iso_z(now),
            "vision": status.model_dump(mode="json"),
            "spots": [],
            "alerts": [],
        }
        if pipeline is None or not status.running:
            return payload
        payload["cameraId"] = pipeline.camera_id
        payload["spots"] = [self._spot_report(report, now) for report in pipeline.reports]
        payload["alerts"] = [
            {
                "key": alert.key,
                "type": "MISPARKED",
                "spotIds": list(alert.spot_ids),
                "reviewState": alert.review_state,
                "confidence": min(1.0, max(0.0, alert.confidence)),
                "active": alert.active,
            }
            for alert in pipeline.alerts
        ]
        return payload

    @staticmethod
    def _spot_report(report: SpotReport, now: datetime) -> dict[str, Any]:
        return {
            "spotId": report.spot_id,
            "status": report.status,
            "statusReason": report.reason,
            "stateConfidence": report.state_confidence,
            "detectionConfidence": report.detection_confidence,
            "vehicleClass": report.vehicle_class,
            "since": iso_z(min(report.since, now)),
            "arrivalObserved": report.arrival_observed,
        }

    def detections(self) -> DetectionsOut:
        analysis = self._pipeline.analysis if self._pipeline else None
        if analysis is None:
            return DetectionsOut(at=utc_now(), frame=None, detections=[], spots=[])
        height, width = analysis.frame.image.shape[:2]
        return DetectionsOut(
            at=analysis.frame.at,
            frame=FrameSize(width=width, height=height),
            detections=_detections(analysis.vehicles, analysis.contacts),
            spots=[
                self._evaluation(report, analysis.evidence.get(report.spot_id))
                for report in analysis.reports
            ],
        )

    @staticmethod
    def _evaluation(report: SpotReport, evidence: Evidence | None) -> SpotEvaluation:
        return SpotEvaluation(
            spot_id=report.spot_id,
            raw_occupied=evidence.occupied if evidence else None,
            overlap=evidence.overlap if evidence else 0.0,
            track_id=evidence.track_id if evidence else None,
            status=report.status,
            status_reason=report.reason,
            state_confidence=report.state_confidence,
        )

    def analyse_image(self, image: np.ndarray, camera_id: str | None) -> DetectionsOut:
        """A single picture has no history: each spot is reported as this frame shows it."""
        detector = self._detector
        if detector is None:
            raise DetectorUnavailableError(
                self.detector_health().error or "Detector no disponible."
            )
        settings = self.sync.settings
        vehicles = [
            Vehicle(item.kind, item.confidence, item.box, reliable=reliable)
            for item in detector.detect(image)
            for reliable in [item.confidence >= settings.min_detection_confidence]
            if item.kind != "person" and (settings.detect_motorcycles or item.kind != "motorcycle")
        ]
        height, width = image.shape[:2]
        wanted = camera_id or self._last_camera or self.config.vision_default_camera
        calibration, _ = self.sync.load(wanted)
        contacts, spots = self._read_still(calibration, vehicles, (width, height))
        return DetectionsOut(
            at=utc_now(),
            frame=FrameSize(width=width, height=height),
            detections=_detections(vehicles, contacts),
            spots=spots,
        )

    def _read_still(
        self,
        calibration: CameraCalibration | None,
        vehicles: list[Vehicle],
        size: tuple[int, int],
    ) -> tuple[list[list[Point]], list[SpotEvaluation]]:
        if calibration is None or not calibration.spots:
            return [], []
        if not calibration.fits(*size):
            return [], [
                SpotEvaluation(
                    spot_id=name,
                    raw_occupied=None,
                    overlap=0.0,
                    track_id=None,
                    status="UNKNOWN",
                    status_reason="not_calibrated",
                    state_confidence=None,
                )
                for name in calibration.spots
            ]
        settings = self.sync.settings
        reading = build_assigner(calibration, self._layout, size).read(
            vehicles,
            min_overlap=settings.min_spot_overlap,
            misparked_overlap=settings.misparked_overlap,
        )
        states = {True: "OCCUPIED", False: "AVAILABLE", None: "UNKNOWN"}
        return reading.contacts, [
            SpotEvaluation(
                spot_id=name,
                raw_occupied=item.occupied,
                overlap=item.overlap,
                track_id=None,
                status=states[item.occupied],
                status_reason=item.reason,
                state_confidence=item.confidence if item.occupied is not None else None,
            )
            for name, item in reading.spots.items()
        ]


def _rounded(value: float | None) -> float | None:
    return None if value is None else round(value, 1)


__all__ = ["Analysis", "SourceNotFoundError", "VisionService"]
