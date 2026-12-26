import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app import __version__
from app.api.routes import router
from app.core.clock import Clock, SystemClock
from app.core.config import AppConfig, get_config
from app.core.database import Database, migrate
from app.core.security import OriginGuard, load_or_create_token
from app.services.errors import DomainError
from app.services.parking import ParkingService
from app.services.seed import seed_site
from app.services.stats import StatsService
from app.websocket.hub import Hub
from app.websocket.routes import router as websocket_router

logger = logging.getLogger(__name__)


def _open_database(config: AppConfig) -> Database:
    url = config.sqlalchemy_url
    try:
        if config.auto_migrate:
            migrate(url)
        database = Database(url)
        with database.session() as db:
            seed_site(db, config.site_config)
        return database
    except OperationalError as error:
        # Falling back to SQLite silently would split the history between two databases.
        logger.error(
            "No se pudo usar la base de datos configurada en DATABASE_URL. Inicia PostgreSQL con "
            "«docker compose up -d» o quita DATABASE_URL para usar SQLite. Detalle: %s",
            error.orig,
        )
        raise


async def _watch(parking: ParkingService, interval: float) -> None:
    while True:
        await asyncio.sleep(interval)
        try:
            await run_in_threadpool(parking.watchdog)
        except Exception:
            logger.exception("Falló la revisión periódica")


def create_app(config: AppConfig | None = None, clock: Clock | None = None) -> FastAPI:
    config = config or get_config()
    clock = clock or SystemClock()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        database = await run_in_threadpool(_open_database, config)
        hub = Hub()
        state = app.state
        state.config, state.clock, state.database, state.hub = config, clock, database, hub
        state.ingest_token = load_or_create_token(config.ingest_token, config.ingest_token_file)
        state.parking = ParkingService(database, clock, hub)
        state.stats = StatsService(database, config.tz)
        await run_in_threadpool(state.parking.watchdog)
        watcher = None
        if config.watchdog_interval_sec > 0:
            watcher = asyncio.create_task(_watch(state.parking, config.watchdog_interval_sec))
        logger.info("API lista con %s", database.dialect)
        yield
        if watcher:
            watcher.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await watcher
        database.dispose()

    app = FastAPI(
        title="NachOS Smart Parking - API",
        version=__version__,
        lifespan=lifespan,
        telemetry={"auto_configure": False},  # local first: nothing is exported
    )

    @app.exception_handler(DomainError)
    async def domain_error(_: Request, error: DomainError) -> JSONResponse:
        return JSONResponse({"detail": error.message}, status_code=error.status_code)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, error: RequestValidationError) -> JSONResponse:
        problems = [
            {"field": ".".join(str(part) for part in item["loc"][1:]), "message": item["msg"]}
            for item in error.errors()
        ]
        named = ", ".join(dict.fromkeys(item["field"] for item in problems if item["field"]))
        return JSONResponse(
            {
                "detail": f"Datos no válidos: {named or 'cuerpo de la petición'}.",
                "errors": problems,
            },
            status_code=422,
        )

    app.include_router(router)
    app.include_router(websocket_router)
    app.add_middleware(OriginGuard, allowed=config.cors_origins)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_methods=["GET", "PUT", "PATCH", "POST"],
        allow_headers=["Content-Type"],
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.allowed_hosts)
    return app
