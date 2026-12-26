import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from contextlib import asynccontextmanager
from typing import Annotated
from urllib.parse import urlsplit

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.formparsers import MultiPartParser
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.config import get_config
from app.overlay import draw_overlay
from app.pipeline import Pipeline
from app.privacy import PrivacyMode, protect
from app.schemas import (
    CameraInfo,
    CaptureRequest,
    DetectionsOut,
    Health,
    ReloadResult,
    UploadInfo,
    VisionStatus,
)
from app.service import SourceNotFoundError, VisionService
from app.uploads import MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, UploadError
from calibration.client import UnknownCameraError
from camera.sources import decode_image
from detection.base import DetectorUnavailableError

STREAM_FPS = 12
STREAM_MAX_SIDE = 1280
BOUNDARY = "frame"
FORM_OVERHEAD = 64 * 1024
BODY_LIMITS = {"/uploads": MAX_VIDEO_BYTES, "/analyze/image": MAX_IMAGE_BYTES}

# Pictures for /analyze/image must stay in memory: nothing below this size touches the disk.
MultiPartParser.spool_max_size = MAX_IMAGE_BYTES + FORM_OVERHEAD


def _picture(pipeline: Pipeline, number: int, overlay: bool, privacy: PrivacyMode, timeout: float):
    """(frame, image) newer than `number`. Boxes are only drawn on the frame they belong to."""
    if overlay or privacy == "auto":
        analysis = pipeline.wait_analysis(number, timeout)
        if analysis is None:
            return None
        frame = analysis.frame
        boxes = [vehicle.box for vehicle in analysis.vehicles]
        image = protect(frame.image, privacy, pipeline.masks, analysis.people, boxes)
        if overlay:
            image = draw_overlay(
                image, analysis.polygons, analysis.reports, analysis.vehicles, analysis.contacts
            )
        return frame, image
    frame = pipeline.capture.wait_newer(number, timeout)
    if frame is None:
        return None
    return frame, protect(frame.image, privacy, pipeline.masks, None, None)


def _jpeg(image: np.ndarray, quality: int, max_side: int | None = None) -> bytes:
    longest = max(image.shape[:2])
    if max_side and longest > max_side:
        ratio = max_side / longest
        image = cv2.resize(image, None, fx=ratio, fy=ratio, interpolation=cv2.INTER_AREA)
    ok, data = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise RuntimeError("No se pudo codificar la imagen")
    return data.tobytes()


def _origin_allowed(request: Request, allowed: list[str]) -> bool:
    """CORS only hides responses. This keeps other web pages from using the camera at all."""
    source = request.headers.get("origin") or request.headers.get("referer")
    if source is None:
        return request.headers.get("sec-fetch-site") != "cross-site"
    parts = urlsplit(source)
    return f"{parts.scheme}://{parts.netloc}" in allowed or parts.netloc == request.headers.get(
        "host"
    )


def create_app(service: VisionService | None = None) -> FastAPI:
    vision = service or VisionService(get_config())
    config = vision.config

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        vision.start()
        yield
        await run_in_threadpool(vision.close)

    app = FastAPI(
        title="NachOS Smart Parking - Visión",
        version="0.1.0",
        lifespan=lifespan,
        telemetry={"auto_configure": False},  # local first: nothing is exported
    )

    @app.middleware("http")
    async def guard(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if not _origin_allowed(request, config.cors_origins):
            return JSONResponse({"detail": "Origen no permitido."}, status_code=403)
        limit = BODY_LIMITS.get(request.url.path)
        if limit is not None and request.method == "POST":
            length = request.headers.get("content-length", "")
            if not length.isdigit():
                return JSONResponse({"detail": "Falta el tamaño del archivo."}, status_code=411)
            if int(length) > limit + FORM_OVERHEAD:
                megabytes = limit // (1024 * 1024)
                return JSONResponse(
                    {"detail": f"El archivo supera el máximo de {megabytes} MB."}, status_code=413
                )
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
        expose_headers=["X-Frame-Width", "X-Frame-Height"],
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.allowed_hosts)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, error: RequestValidationError) -> JSONResponse:
        fields = [".".join(str(part) for part in item["loc"][1:]) for item in error.errors()]
        named = ", ".join(field for field in fields if field) or "cuerpo"
        return JSONResponse({"detail": f"Datos no válidos: {named}."}, status_code=422)

    @app.exception_handler(UnknownCameraError)
    async def unknown_camera(_: Request, error: UnknownCameraError) -> JSONResponse:
        return JSONResponse({"detail": f"No existe la cámara {error}."}, status_code=404)

    @app.exception_handler(SourceNotFoundError)
    async def unknown_source(_: Request, error: SourceNotFoundError) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status_code=404)

    @app.exception_handler(UploadError)
    async def bad_upload(_: Request, error: UploadError) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status_code=422)

    @app.exception_handler(DetectorUnavailableError)
    async def no_detector(_: Request, error: DetectorUnavailableError) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status_code=503)

    @app.get("/health")
    def health() -> Health:
        detector = vision.detector_health()
        return Health(status="ok" if detector.ready else "degraded", detector=detector)

    @app.get("/cameras/available")
    def cameras_available(probe: bool = False) -> list[CameraInfo]:
        return [
            CameraInfo(index=device.index, name=device.name, backend=device.backend)
            for device in vision.cameras(probe)
        ]

    @app.get("/status")
    def status() -> VisionStatus:
        return vision.status()

    @app.post("/capture/start")
    def capture_start(body: CaptureRequest) -> VisionStatus:
        return vision.start_capture(body)

    @app.post("/capture/stop")
    def capture_stop() -> VisionStatus:
        return vision.stop_capture()

    @app.post("/uploads")
    def upload(file: Annotated[UploadFile, File()]) -> UploadInfo:
        item = vision.uploads.save(file.file, file.filename)
        vision.uploads.trim(keep=vision.file_in_use)
        return UploadInfo(file_id=item.file_id, kind=item.kind, name=item.name)

    @app.get("/snapshot.jpg")
    def snapshot(overlay: bool = False, privacy: PrivacyMode = "auto") -> Response:
        pipeline = _running(vision)
        taken = _picture(pipeline, 0, overlay, privacy, timeout=3)
        stale_after = vision.sync.settings.stale_after_sec
        if taken is None or time.monotonic() - taken[0].monotonic > stale_after:
            raise HTTPException(503, "No hay una imagen reciente.")
        frame, image = taken
        height, width = frame.image.shape[:2]
        return Response(
            _jpeg(image, 88),
            media_type="image/jpeg",
            headers={
                "X-Frame-Width": str(width),
                "X-Frame-Height": str(height),
                "Cache-Control": "no-store",
            },
        )

    @app.get("/stream.mjpeg")
    def stream(overlay: bool = False, privacy: PrivacyMode = "auto") -> StreamingResponse:
        pipeline = _running(vision)

        def frames() -> Iterator[bytes]:
            number, due = 0, 0.0
            while pipeline.running and not vision.closing.is_set():
                time.sleep(max(0.0, due - time.monotonic()))
                due = time.monotonic() + 1 / STREAM_FPS
                taken = _picture(pipeline, number, overlay, privacy, timeout=0.5)
                if taken is None:
                    continue
                frame, image = taken
                number = frame.number
                data = _jpeg(image, 78, STREAM_MAX_SIDE)
                head = (
                    f"--{BOUNDARY}\r\nContent-Type: image/jpeg\r\n"
                    f"Content-Length: {len(data)}\r\n\r\n"
                )
                yield head.encode() + data + b"\r\n"

        return StreamingResponse(
            frames(),
            media_type=f"multipart/x-mixed-replace; boundary={BOUNDARY}",
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/detections")
    def detections() -> DetectionsOut:
        return vision.detections()

    @app.post("/analyze/image")
    def analyze_image(
        file: Annotated[UploadFile, File()],
        camera_id: Annotated[str | None, Query(alias="cameraId", pattern=r"^[\w.-]{1,64}$")] = None,
    ) -> DetectionsOut:
        image = decode_image(file.file.read())
        if image is None:
            raise UploadError("No se pudo leer la imagen.")
        return vision.analyse_image(image, camera_id)

    @app.post("/calibration/reload")
    def calibration_reload() -> ReloadResult:
        calibration, origin = vision.sync.reload()
        camera_id = calibration.camera_id if calibration else config.vision_default_camera
        return ReloadResult(
            camera_id=camera_id,
            version=calibration.version if calibration else None,
            origin=origin,
        )

    return app


def _running(vision: VisionService) -> Pipeline:
    pipeline = vision.pipeline
    if pipeline is None or not pipeline.running:
        raise HTTPException(409, "No hay ninguna captura activa.")
    return pipeline


def setup_logging() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
