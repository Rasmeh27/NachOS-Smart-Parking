"""Capture thread. It keeps only the newest frame, so a slow detector never builds up delay."""

import logging
import threading
import time
from collections import deque
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

import cv2
import numpy as np

from camera.sources import EndOfSourceError, FrameSource, SourceError

logger = logging.getLogger(__name__)
FIRST_RETRY_SEC = 0.5
LAST_RETRY_SEC = 10.0
CaptureState = Literal["connecting", "streaming", "reconnecting", "ended", "stopped"]


@dataclass(frozen=True)
class Frame:
    number: int
    image: np.ndarray
    at: datetime
    monotonic: float


class Capture:
    def __init__(self, source: FrameSource, *, first_retry: float = FIRST_RETRY_SEC) -> None:
        self.source = source
        self.state: CaptureState = "connecting"
        self.error: str | None = None
        self._first_retry = first_retry
        self._latest: Frame | None = None
        self._count = 0
        self._times: deque[float] = deque(maxlen=60)
        self._arrived = threading.Condition()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="capture", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        with self._arrived:
            self._arrived.notify_all()
        if self._thread.is_alive():
            self._thread.join(timeout)
        self.state = "stopped"

    @property
    def latest(self) -> Frame | None:
        return self._latest

    @property
    def active(self) -> bool:
        return self.state in ("connecting", "streaming", "reconnecting")

    @property
    def fps(self) -> float | None:
        times = list(self._times)
        if len(times) < 2 or time.monotonic() - times[-1] > 2:
            return None
        return (len(times) - 1) / max(times[-1] - times[0], 1e-6)

    def wait_newer(self, number: int, timeout: float) -> Frame | None:
        """Newest frame after `number`, or None if none arrives in time."""
        with self._arrived:
            self._arrived.wait_for(
                lambda: self._stop.is_set() or (self._latest and self._latest.number > number),
                timeout,
            )
            latest = self._latest
        return latest if latest and latest.number > number and not self._stop.is_set() else None

    def _publish(self, image: np.ndarray) -> None:
        now = time.monotonic()
        self._count += 1
        self._times.append(now)
        with self._arrived:
            self._latest = Frame(self._count, image, datetime.now(UTC), now)
            self._arrived.notify_all()

    def _run(self) -> None:
        wait = self._first_retry
        while not self._stop.is_set():
            try:
                self.source.open()
                while not self._stop.is_set():
                    self._publish(self.source.read())
                    self.state, self.error, wait = "streaming", None, self._first_retry
            except EndOfSourceError as error:
                self.state, self.error = "ended", str(error)
                break
            except (SourceError, OSError, cv2.error) as error:
                self.error = str(error)
                if not self.source.reconnects:
                    self.state = "ended"
                    break
                self.state = "reconnecting"
                logger.warning("%s Se reintenta en %.1f s.", error, wait)
            finally:
                self.source.close()
            self._stop.wait(wait)
            wait = min(wait * 2, LAST_RETRY_SEC)
