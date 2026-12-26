"""Reports the current state to the API from its own thread.

Every message carries the whole current state, not a list of changes. If one is lost, the next
one corrects it, so there is no queue to keep and nothing ever waits for the network.
"""

import logging
import threading
from collections.abc import Callable
from typing import Any

import httpx

logger = logging.getLogger(__name__)
HEARTBEAT_SEC = 1.0
MAX_BACKOFF_SEC = 5.0


class IngestReporter:
    def __init__(
        self,
        http: httpx.Client,
        build: Callable[[], dict[str, Any]],
        token: Callable[[], str],
        *,
        heartbeat: float = HEARTBEAT_SEC,
    ) -> None:
        self._http = http
        self._build = build
        self._read_token = token
        self._heartbeat = heartbeat
        self._token: str | None = None
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="ingest", daemon=True)
        self.last_error: str | None = None

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        self._thread.join(5)

    def notify(self) -> None:
        self._wake.set()

    def send_once(self) -> bool:
        try:
            if self._token is None:
                self._token = self._read_token()
            response = self._http.post(
                "/api/v1/ingest/observations",
                json=self._build(),
                headers={"X-Ingest-Token": self._token},
            )
            if response.status_code == 401:
                self._token = None  # it may have been regenerated
            response.raise_for_status()
        except httpx.HTTPStatusError as error:
            code = error.response.status_code
            self._failed(f"la API respondió {code}: {error.response.text[:200]}")
            return False
        except (httpx.HTTPError, OSError) as error:
            self._failed(f"no hay conexión con la API ({type(error).__name__})")
            return False
        except Exception as error:  # a malformed state must not end the thread
            logger.exception("No se pudo preparar el informe")
            self._failed(str(error))
            return False
        if self.last_error is not None:
            logger.info("Conexión con la API restablecida.")
        self.last_error = None
        return True

    def _failed(self, message: str) -> None:
        if message != self.last_error:
            logger.warning("No se pudo informar a la API: %s", message)
        self.last_error = message

    def _run(self) -> None:
        wait = self._heartbeat
        while not self._stop.is_set():
            self._wake.clear()
            if self.send_once():
                wait = self._heartbeat
                self._wake.wait(wait)
            else:
                wait = min(wait * 2, MAX_BACKOFF_SEC)
                self._stop.wait(wait)
