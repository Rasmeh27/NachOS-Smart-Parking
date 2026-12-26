from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request

from app.core.clock import Clock
from app.core.config import AppConfig
from app.core.database import Database
from app.core.security import token_matches
from app.services.parking import ParkingService
from app.services.stats import StatsService


def get_parking(request: Request) -> ParkingService:
    return request.app.state.parking


def get_stats(request: Request) -> StatsService:
    return request.app.state.stats


def get_database(request: Request) -> Database:
    return request.app.state.database


def get_clock(request: Request) -> Clock:
    return request.app.state.clock


def get_app_config(request: Request) -> AppConfig:
    return request.app.state.config


def require_ingest_token(
    request: Request, x_ingest_token: Annotated[str | None, Header()] = None
) -> None:
    if not token_matches(x_ingest_token, request.app.state.ingest_token):
        raise HTTPException(401, "Token de ingesta no válido.")


ParkingDep = Annotated[ParkingService, Depends(get_parking)]
StatsDep = Annotated[StatsService, Depends(get_stats)]
DatabaseDep = Annotated[Database, Depends(get_database)]
ClockDep = Annotated[Clock, Depends(get_clock)]
ConfigDep = Annotated[AppConfig, Depends(get_app_config)]
