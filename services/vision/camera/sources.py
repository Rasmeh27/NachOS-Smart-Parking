"""Where the frames come from. Every source has the same small interface."""

import time
from pathlib import Path
from typing import Literal, Protocol

import cv2
import numpy as np

SourceKind = Literal["camera", "video", "image"]
DEFAULT_CAMERA_FPS = 15.0
IMAGE_FPS = 5.0


class SourceError(RuntimeError):
    """The source cannot deliver frames now; a camera may recover later."""


class EndOfSourceError(SourceError):
    """A video reached its end and there is nothing to retry."""


class FrameSource(Protocol):
    kind: SourceKind
    label: str
    reconnects: bool

    def open(self) -> None: ...
    def read(self) -> np.ndarray: ...
    def close(self) -> None: ...


class UsbCameraSource:
    kind: SourceKind = "camera"
    reconnects = True

    def __init__(
        self,
        index: int,
        label: str,
        width: int | None = None,
        height: int | None = None,
        fps: float | None = None,
    ) -> None:
        self.index = index
        self.label = label
        self._width, self._height = width, height
        self._fps = fps or DEFAULT_CAMERA_FPS
        self._capture: cv2.VideoCapture | None = None

    def open(self) -> None:
        # DirectShow only: with another backend the same index could be a different camera.
        capture = cv2.VideoCapture(self.index, cv2.CAP_DSHOW)
        if not capture.isOpened():
            capture.release()
            raise SourceError(f"No se pudo abrir la cámara «{self.label}».")
        if self._width and self._height:
            capture.set(cv2.CAP_PROP_FRAME_WIDTH, self._width)
            capture.set(cv2.CAP_PROP_FRAME_HEIGHT, self._height)
        capture.set(cv2.CAP_PROP_FPS, self._fps)
        capture.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        self._capture = capture

    def read(self) -> np.ndarray:
        ok, frame = self._capture.read() if self._capture else (False, None)
        if not ok or frame is None:
            raise SourceError(f"La cámara «{self.label}» dejó de enviar imagen.")
        return frame

    def close(self) -> None:
        if self._capture is not None:
            self._capture.release()
            self._capture = None


class VideoFileSource:
    kind: SourceKind = "video"
    reconnects = False

    def __init__(self, path: Path, label: str, *, loop: bool = False, fps: float | None = None):
        self.path = path
        self.label = label
        self._loop = loop
        self._limit = fps
        self._capture: cv2.VideoCapture | None = None
        self._interval = 1 / 25
        self._next = 0.0

    def open(self) -> None:
        capture = cv2.VideoCapture(str(self.path))
        if not capture.isOpened():
            capture.release()
            raise EndOfSourceError(f"No se pudo leer el video «{self.label}».")
        native = capture.get(cv2.CAP_PROP_FPS)
        self._interval = 1 / native if 1 <= native <= 240 else 1 / 25
        self._capture = capture
        self._next = time.monotonic()

    def read(self) -> np.ndarray:
        """Plays at real speed: the occupancy timers measure real seconds."""
        if self._capture is None:
            raise EndOfSourceError(f"El video «{self.label}» no está abierto.")
        skip = max(0, round(1 / (self._limit * self._interval)) - 1) if self._limit else 0
        for _ in range(skip):
            self._capture.grab()
        ok, frame = self._capture.read()
        if not ok and self._loop:
            self._capture.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, frame = self._capture.read()
        if not ok:
            raise EndOfSourceError(f"Terminó el video «{self.label}».")
        self._next += self._interval * (skip + 1)
        delay = self._next - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        else:
            self._next = time.monotonic()
        return frame

    def close(self) -> None:
        if self._capture is not None:
            self._capture.release()
            self._capture = None


class ImageSource:
    """A still picture repeated as if it were a camera looking at a motionless scene."""

    kind: SourceKind = "image"
    reconnects = False

    def __init__(self, path: Path, label: str, *, fps: float | None = None) -> None:
        self.path = path
        self.label = label
        self._interval = 1 / min(fps or IMAGE_FPS, 30)
        self._image: np.ndarray | None = None

    def open(self) -> None:
        self._image = decode_image(self.path.read_bytes())
        if self._image is None:
            raise EndOfSourceError(f"No se pudo leer la imagen «{self.label}».")

    def read(self) -> np.ndarray:
        time.sleep(self._interval)
        if self._image is None:
            raise EndOfSourceError(f"La imagen «{self.label}» no está abierta.")
        return self._image

    def close(self) -> None:
        self._image = None


def decode_image(data: bytes) -> np.ndarray | None:
    try:
        return cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    except cv2.error:
        return None
