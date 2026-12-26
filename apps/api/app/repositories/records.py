from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import ColumnElement, Select, func, or_, select
from sqlalchemy.orm import Session

from app.models import AlertRow, EventRow, IntervalRow, SessionRow, SpotRow, SpotStateRow, ZoneRow


def spot_states(db: Session, camera_id: str | None = None) -> list[SpotStateRow]:
    query = (
        select(SpotStateRow)
        .join(SpotStateRow.spot)
        .join(SpotRow.zone)
        .where(SpotRow.active)
        .order_by(ZoneRow.position, SpotRow.position)
    )
    if camera_id is not None:
        query = query.where(ZoneRow.camera_id == camera_id)
    return list(db.scalars(query))


def open_sessions(db: Session) -> dict[str, SessionRow]:
    rows = db.scalars(select(SessionRow).where(SessionRow.ended_at.is_(None)))
    return {row.spot_id: row for row in rows}


def active_alert(db: Session, key: str) -> AlertRow | None:
    return db.scalar(select(AlertRow).where(AlertRow.key == key, AlertRow.condition_active))


def active_alerts(db: Session, kind: str) -> Sequence[AlertRow]:
    return db.scalars(
        select(AlertRow).where(AlertRow.type == kind, AlertRow.condition_active)
    ).all()


def visible_alerts(db: Session) -> Sequence[AlertRow]:
    confirmed = (AlertRow.status == "confirmed") & AlertRow.condition_active
    return db.scalars(
        select(AlertRow)
        .where(or_(AlertRow.status == "open", confirmed))
        .order_by(AlertRow.created_at.desc())
    ).all()


def _page[Row](
    db: Session, query: Select[tuple[Row]], order: ColumnElement, limit: int, offset: int
) -> tuple[Sequence[Row], int]:
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    return db.scalars(query.order_by(order).limit(limit).offset(offset)).all(), total


def find_sessions(
    db: Session,
    *,
    since: datetime | None,
    until: datetime | None,
    zone_id: str | None,
    spot_id: str | None,
    active: bool | None,
    limit: int,
    offset: int,
) -> tuple[Sequence[SessionRow], int]:
    query = select(SessionRow)
    if since is not None:
        query = query.where(or_(SessionRow.ended_at.is_(None), SessionRow.ended_at >= since))
    if until is not None:
        query = query.where(SessionRow.started_at < until)
    if zone_id is not None:
        query = query.where(SessionRow.zone_id == zone_id)
    if spot_id is not None:
        query = query.where(SessionRow.spot_id == spot_id)
    if active is not None:
        ended = SessionRow.ended_at
        query = query.where(ended.is_(None) if active else ended.is_not(None))
    return _page(db, query, SessionRow.started_at.desc(), limit, offset)


def find_events(
    db: Session,
    *,
    since: datetime | None,
    until: datetime | None,
    zone_id: str | None,
    spot_id: str | None,
    kind: str | None,
    limit: int,
    offset: int,
) -> tuple[Sequence[EventRow], int]:
    query = select(EventRow)
    if since is not None:
        query = query.where(EventRow.at >= since)
    if until is not None:
        query = query.where(EventRow.at < until)
    if zone_id is not None:
        query = query.where(EventRow.zone_id == zone_id)
    if spot_id is not None:
        query = query.where(EventRow.spot_id == spot_id)
    if kind is not None:
        query = query.where(EventRow.type == kind)
    return _page(db, query, EventRow.at.desc(), limit, offset)


def find_alerts(
    db: Session,
    *,
    status: str | None,
    since: datetime | None,
    until: datetime | None,
    limit: int,
    offset: int,
) -> tuple[Sequence[AlertRow], int]:
    query = select(AlertRow)
    if status is not None:
        query = query.where(AlertRow.status == status)
    if since is not None:
        query = query.where(AlertRow.created_at >= since)
    if until is not None:
        query = query.where(AlertRow.created_at < until)
    return _page(db, query, AlertRow.created_at.desc(), limit, offset)


def sessions_overlapping(db: Session, since: datetime, until: datetime) -> Sequence[SessionRow]:
    return db.scalars(
        select(SessionRow).where(
            SessionRow.started_at < until,
            or_(SessionRow.ended_at.is_(None), SessionRow.ended_at >= since),
        )
    ).all()


def intervals_overlapping(db: Session, since: datetime, until: datetime) -> Sequence[IntervalRow]:
    return db.scalars(
        select(IntervalRow).where(IntervalRow.started_at < until, IntervalRow.ended_at > since)
    ).all()


def alerts_created(db: Session, since: datetime, until: datetime) -> Sequence[AlertRow]:
    return db.scalars(
        select(AlertRow).where(AlertRow.created_at >= since, AlertRow.created_at < until)
    ).all()
