import asyncio
import contextlib

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool

from app.core.clock import Clock, iso_z
from app.core.security import origin_allowed
from app.websocket.hub import Client, encode

router = APIRouter()
PING_SECONDS = 15


async def _send(socket: WebSocket, client: Client, snapshot: str, clock: Clock) -> None:
    await socket.send_text(snapshot)
    while True:
        try:
            text = await asyncio.wait_for(client.queue.get(), timeout=PING_SECONDS)
        except TimeoutError:
            text = encode("ping", {"at": iso_z(clock.now())})
        if text is None:
            await socket.close(code=1013)
            return
        await socket.send_text(text)


async def _drain(socket: WebSocket) -> None:
    """The channel is one-way: reading only serves to notice the disconnection."""
    while True:
        await socket.receive()
        if socket.client_state.name == "DISCONNECTED":
            return


@router.websocket("/ws")
async def updates(socket: WebSocket) -> None:
    state = socket.app.state
    if not origin_allowed(socket.headers, state.config.cors_origins):
        await socket.close(code=1008)
        return
    await socket.accept()
    client = Client(asyncio.get_running_loop())
    try:
        snapshot = await run_in_threadpool(state.parking.subscribe, client)
        tasks = {
            asyncio.create_task(_send(socket, client, snapshot, state.clock)),
            asyncio.create_task(_drain(socket)),
        }
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        for task in (*done, *pending):
            with contextlib.suppress(WebSocketDisconnect, asyncio.CancelledError, RuntimeError):
                await task
    finally:
        state.hub.remove(client)
