from app.models import AlertRow, CalibrationRow, EventRow, SessionRow, SpotStateRow
from app.schemas import Alert, Calibration, ParkingEvent, Session, SpotState


def to_spot_state(row: SpotStateRow, session: SessionRow | None) -> SpotState:
    """The session stays visible while the signal is lost: it is still open, just not confirmed."""
    manual = row.manual_status is not None
    updates = [at for at in (row.last_update, row.manual_at) if at is not None]
    return SpotState(
        id=row.spot.id,
        code=row.spot.code,
        zone_id=row.spot.zone_id,
        status=row.manual_status or row.status,
        status_reason="manual" if manual else row.status_reason,
        source="manual" if manual else row.source,
        camera_id=row.spot.zone.camera_id,
        occupied_since=session.started_at if session and session.arrival_known else None,
        observed_since=session.started_at if session and not session.arrival_known else None,
        arrival_known=bool(session and session.arrival_known),
        available_since=row.available_since,
        last_update=max(updates, default=None),
        detection_confidence=row.detection_confidence,
        state_confidence=row.state_confidence,
        vehicle_class=row.vehicle_class,
        session_id=session.id if session else None,
    )


def duration_of(row: SessionRow) -> float | None:
    if row.ended_at is None:
        return None
    return round((row.ended_at - row.started_at).total_seconds(), 3)


def to_session(row: SessionRow) -> Session:
    return Session(
        id=row.id,
        spot_id=row.spot_id,
        zone_id=row.zone_id,
        started_at=row.started_at,
        ended_at=row.ended_at,
        arrival_known=row.arrival_known,
        end_reason=row.end_reason,
        duration_sec=duration_of(row),
        vehicle_class=row.vehicle_class,
    )


def to_event(row: EventRow) -> ParkingEvent:
    return ParkingEvent(
        id=row.id,
        at=row.at,
        type=row.type,
        spot_id=row.spot_id,
        zone_id=row.zone_id,
        message=row.message,
    )


def to_alert(row: AlertRow) -> Alert:
    return Alert(
        id=row.id,
        type=row.type,
        spot_ids=row.spot_ids,
        camera_id=row.camera_id,
        status=row.status,
        review_state=row.review_state,
        confidence=row.confidence,
        message=row.message,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def to_calibration(camera_id: str, row: CalibrationRow | None) -> Calibration:
    if row is None:
        return Calibration(
            camera_id=camera_id, version=0, updated_at=None, frame=None, spots=[], privacy_masks=[]
        )
    return Calibration(
        camera_id=camera_id,
        version=row.version,
        updated_at=row.updated_at,
        frame=row.frame,
        spots=row.spots,
        privacy_masks=row.privacy_masks,
    )
