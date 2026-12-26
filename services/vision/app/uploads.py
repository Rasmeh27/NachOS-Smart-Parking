"""Files uploaded for tests. They live only in data/uploads and are deleted after being used."""

import logging
import shutil
import tempfile
import threading
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Literal

import cv2

from camera.sources import decode_image

logger = logging.getLogger(__name__)
MAX_IMAGE_BYTES = 25 * 1024 * 1024
MAX_VIDEO_BYTES = 500 * 1024 * 1024
MAX_STORED = 5


class UploadError(ValueError):
    pass


@dataclass(frozen=True)
class Upload:
    file_id: str
    kind: Literal["video", "image"]
    name: str
    path: Path


def sniff(head: bytes) -> tuple[Literal["video", "image"], str] | None:
    """The type comes from the content: the name sent by the client is not trusted."""
    if head.startswith(b"\xff\xd8\xff"):
        return "image", ".jpg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image", ".png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image", ".webp"
    if head[:4] == b"RIFF" and head[8:12] == b"AVI ":
        return "video", ".avi"
    if head[4:8] == b"ftyp":
        return "video", ".mp4"
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        return "video", ".mkv"
    return None


def _display_name(name: str | None) -> str:
    base = Path((name or "archivo").replace("\\", "/")).name
    return "".join(char for char in base if char.isprintable())[:80] or "archivo"


def _readable_video(path: Path) -> bool:
    capture = cv2.VideoCapture(str(path))
    try:
        return capture.isOpened() and capture.read()[0]
    finally:
        capture.release()


class UploadStore:
    def __init__(self, folder: Path) -> None:
        self._folder = folder
        self._items: dict[str, Upload] = {}
        self._lock = threading.Lock()
        folder.mkdir(parents=True, exist_ok=True)
        self.clear()
        # Large multipart bodies spill to a temporary file: keep that inside the private folder too.
        tempfile.tempdir = str(folder)

    def save(self, stream: BinaryIO, name: str | None) -> Upload:
        head = stream.read(16)
        detected = sniff(head)
        if detected is None:
            raise UploadError("Formato no admitido. Usa JPG, PNG, WebP, MP4, MOV, AVI, MKV o WebM.")
        kind, suffix = detected
        limit = MAX_IMAGE_BYTES if kind == "image" else MAX_VIDEO_BYTES
        stream.seek(0, 2)
        if stream.tell() > limit:
            raise UploadError(f"El archivo supera el máximo de {limit // (1024 * 1024)} MB.")
        stream.seek(0)

        file_id = uuid.uuid4().hex
        path = self._folder / f"{file_id}{suffix}"
        try:
            with path.open("xb") as handle:
                shutil.copyfileobj(stream, handle, 1 << 20)
            readable = (
                decode_image(path.read_bytes()) is not None
                if kind == "image"
                else _readable_video(path)
            )
            if not readable:
                raise UploadError("El archivo está dañado o usa un códec que no se puede leer.")
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        item = Upload(file_id, kind, _display_name(name), path)
        with self._lock:
            self._items[file_id] = item
        return item

    def get(self, file_id: str) -> Upload | None:
        with self._lock:
            return self._items.get(file_id)

    def discard(self, file_id: str) -> None:
        with self._lock:
            item = self._items.pop(file_id, None)
        if item is not None:
            self._remove(item.path)

    def trim(self, keep: str | None) -> None:
        with self._lock:
            extra = [key for key in self._items if key != keep][
                : max(0, len(self._items) - MAX_STORED)
            ]
        for file_id in extra:
            self.discard(file_id)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
        for path in self._folder.iterdir():
            if path.is_file():
                self._remove(path)

    @staticmethod
    def _remove(path: Path) -> None:
        try:
            path.unlink(missing_ok=True)
        except OSError as error:
            logger.warning("No se pudo borrar %s: %s", path.name, error)
