"""HTTP routes of docs/API_CONTRACT.md. The rules live in app/services."""

import logging
from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app import __version__
from app.api.deps import ClockDep, DatabaseDep, ParkingDep, StatsDep, require_ingest_token
from app.repositories import records
from app.schemas import (
    Alert,
    AlertPatch,
    Calibration,
    CalibrationInput,
    Health,
    IngestAck,
    IngestPayload,
    Page,
    ParkingEvent,
    Session,
    Settings,
    SpotState,
    SpotStatusPatch,
    Stats,
    UtcDatetime,
)
from app.schemas.contract import AlertStatus, EventType
from app.services.errors import InvalidDataError
from app.services.mappers import to_alert, to_event, to_session
from app.services.stats import default_range

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1")
MAX_STATS_RANGE = timedelta(days=400)

From = Annotated[UtcDatetime | None, Query(alias="from")]
To = Annotated[UtcDatetime | None, Query(alias="to")]
ZoneId = Annotated[str | None, Query(alias="zoneId", max_length=64)]
SpotId = Annotated[str | None, Query(alias="spotId", max_length=64)]
Limit = Annotated[int, Query(ge=1, le=500)]
Offset = Annotated[int, Query(ge=0)]


def _check_range(since: datetime | None, until: datetime | None) -> None:
    if since is not None and until is not None and since >= until:
        raise InvalidDataError("La fecha inicial debe ser anterior a la final.")


@router.get("/health")
def health(parking: ParkingDep, database: DatabaseDep, clock: ClockDep) -> Health:
    engine = database.dialect
    try:
        with database.session() as db:
            db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        logger.exception("La base de datos no responde")
        engine = "unavailable"
    return Health(
        status="degraded" if engine == "unavailable" else "ok",
        version=__version__,
        database=engine,
        vision=parking.vision_status(),
        time=clock.now(),
    )


@router.get("/spots")
def list_spots(parking: ParkingDep) -> list[SpotState]:
    return parking.spots()


@router.patch("/spots/{spot_id}/status")
def set_spot_status(spot_id: str, body: SpotStatusPatch, parking: ParkingDep) -> SpotState:
    return parking.set_manual_status(spot_id, body.status, body.note)


@router.get("/sessions")
def list_sessions(
    database: DatabaseDep,
    since: From = None,
    until: To = None,
    zone_id: ZoneId = None,
    spot_id: SpotId = None,
    active: bool | None = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> Page[Session]:
    _check_range(since, until)
    with database.session() as db:
        rows, total = records.find_sessions(
            db,
            since=since,
            until=until,
            zone_id=zone_id,
            spot_id=spot_id,
            active=active,
            limit=limit,
            offset=offset,
        )
        return Page(items=[to_session(row) for row in rows], total=total)


@router.get("/events")
def list_events(
    database: DatabaseDep,
    since: From = None,
    until: To = None,
    zone_id: ZoneId = None,
    spot_id: SpotId = None,
    kind: Annotated[EventType | None, Query(alias="type")] = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> Page[ParkingEvent]:
    _check_range(since, until)
    with database.session() as db:
        rows, total = records.find_events(
            db,
            since=since,
            until=until,
            zone_id=zone_id,
            spot_id=spot_id,
            kind=kind,
            limit=limit,
            offset=offset,
        )
        return Page(items=[to_event(row) for row in rows], total=total)


@router.get("/alerts")
def list_alerts(
    database: DatabaseDep,
    status: AlertStatus | None = None,
    since: From = None,
    until: To = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> Page[Alert]:
    _check_range(since, until)
    with database.session() as db:
        rows, total = records.find_alerts(
            db, status=status, since=since, until=until, limit=limit, offset=offset
        )
        return Page(items=[to_alert(row) for row in rows], total=total)


@router.patch("/alerts/{alert_id}")
def set_alert_status(alert_id: str, body: AlertPatch, parking: ParkingDep) -> Alert:
    return parking.set_alert_status(alert_id, body.status)


@router.get("/stats")
def get_stats(
    stats: StatsDep,
    clock: ClockDep,
    since: From = None,
    until: To = None,
    zone_id: ZoneId = None,
) -> Stats:
    """Without dates: the last seven days."""
    now = clock.now()
    default_start, default_end = default_range(now)
    end = until or default_end
    start = since or min(default_start, end - timedelta(days=7))
    _check_range(start, end)
    if end - start > MAX_STATS_RANGE:
        raise InvalidDataError("El período no puede superar los 400 días.")
    return stats.compute(start, end, zone_id, now)


@router.get("/settings")
def get_settings(parking: ParkingDep) -> Settings:
    return parking.settings


@router.put("/settings")
def put_settings(body: Settings, parking: ParkingDep) -> Settings:
    return parking.update_settings(body)


@router.get("/calibrations")
def list_calibrations(parking: ParkingDep) -> list[Calibration]:
    return parking.calibrations()


@router.get("/calibrations/{camera_id}")
def get_calibration(camera_id: str, parking: ParkingDep) -> Calibration:
    return parking.calibration(camera_id)


@router.put("/calibrations/{camera_id}")
def put_calibration(camera_id: str, body: CalibrationInput, parking: ParkingDep) -> Calibration:
    return parking.save_calibration(camera_id, body)


@router.post("/ingest/observations", dependencies=[Depends(require_ingest_token)])
def ingest_observations(body: IngestPayload, parking: ParkingDep) -> IngestAck:
    return parking.ingest(body)
