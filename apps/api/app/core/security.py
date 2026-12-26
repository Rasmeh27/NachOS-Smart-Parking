import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send


def load_or_create_token(configured: str | None, path: Path) -> str:
    """The vision service runs the same logic, so whichever starts first creates the token."""
    if configured:
        return configured
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        token = path.read_text(encoding="ascii").strip()
        if token:
            return token
        raise RuntimeError(f"El archivo de token está vacío: {path}. Bórralo y reinicia.") from None
    token = secrets.token_urlsafe(32)
    with os.fdopen(descriptor, "w", encoding="ascii") as handle:
        handle.write(token)
    return token


def token_matches(received: str | None, expected: str) -> bool:
    return secrets.compare_digest((received or "").encode(), expected.encode())


def _origin_of(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}" if parts.scheme and parts.netloc else url


def origin_allowed(headers: Headers, allowed: list[str]) -> bool:
    """CORS only hides responses; this stops foreign pages from triggering requests at all."""
    source = headers.get("origin") or headers.get("referer")
    if source is None:
        return headers.get("sec-fetch-site") != "cross-site"
    origin = _origin_of(source)
    return origin in allowed or urlsplit(origin).netloc == headers.get("host")


class OriginGuard:
    def __init__(self, app: ASGIApp, allowed: list[str]) -> None:
        self.app = app
        self.allowed = allowed

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and not origin_allowed(Headers(scope=scope), self.allowed):
            response = JSONResponse({"detail": "Origen no permitido."}, status_code=403)
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)
