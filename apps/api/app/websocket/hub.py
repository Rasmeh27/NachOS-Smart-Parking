import asyncio
import json
import threading
from typing import Any

from pydantic import BaseModel

QUEUE_LIMIT = 500


def encode(kind: str, data: BaseModel | dict[str, Any]) -> str:
    body = data.model_dump(mode="json") if isinstance(data, BaseModel) else data
    return json.dumps({"type": kind, "data": body}, ensure_ascii=False, separators=(",", ":"))


class Client:
    """Outgoing queue of one socket. Only the event loop touches it."""

    def __init__(self, loop: asyncio.AbstractEventLoop) -> None:
        self.loop = loop
        self.queue: asyncio.Queue[str | None] = asyncio.Queue()
        self.overflowed = False

    def offer(self, text: str) -> None:
        if self.overflowed:
            return
        if self.queue.qsize() >= QUEUE_LIMIT:
            # A consumer this slow must reconnect and start again from a snapshot.
            self.overflowed = True
            self.queue.put_nowait(None)
            return
        self.queue.put_nowait(text)


class Hub:
    def __init__(self) -> None:
        self._clients: set[Client] = set()
        self._lock = threading.Lock()

    def add(self, client: Client) -> None:
        with self._lock:
            self._clients.add(client)

    def remove(self, client: Client) -> None:
        with self._lock:
            self._clients.discard(client)

    def publish(self, kind: str, data: BaseModel | dict[str, Any]) -> None:
        with self._lock:
            clients = list(self._clients)
        if not clients:
            return
        text = encode(kind, data)
        for client in clients:
            try:
                client.loop.call_soon_threadsafe(client.offer, text)
            except RuntimeError:  # its event loop has already closed
                self.remove(client)
