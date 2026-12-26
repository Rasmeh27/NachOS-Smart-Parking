"""State of the parking lot: every write goes through here, one at a time.

The API is meant to run as a single process. The lock keeps vision reports, manual changes and
the watchdog in order, and guarantees that a WebSocket snapshot never misses a later change.
"""

import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta

from sqlalchemy.orm import Session as DbSession

from app.core.clock import Clock
from app.core.database import Database
from app.core.geometry import polygon_problem
from app.models import (
    AlertRow,
    CalibrationRow,
    CameraRow,
    EventRow,
    IntervalRow,
    SessionRow,
    SettingsRow,
    SpotRow,
    SpotStateRow,
)
from app.repositories import records
from app.schemas import (
    Alert,
    Calibration,
    CalibrationInput,
    IngestAck,
    IngestAlert,
    IngestPayload,
    IngestSpot,
    Settings,
    Snapshot,
    SpotState,
    VisionStatus,
)
from app.services.errors import InvalidDataError, NotFoundError
from app.services.mappers import to_alert, to_calibration, to_event, to_session, to_spot_state
from app.websocket.hub import Client, Hub, encode

SPOT_REFRESH_SEC = 5
VISION_REFRESH_SEC = 2
CONFIDENCE_STEP = 0.05
MANUAL_LABELS = {
    "RESERVED": "reservado",
    "BLOCKED": "bloqueado",
    "OUT_OF_SERVICE": "fuera de servicio",
}


def _moved(before: float | None, after: float | None) -> bool:
    if before is None or after is None:
        return before is not after
    return abs(before - after) >= CONFIDENCE_STEP


class Unit:
    """One transaction plus the notifications that go out once it is committed."""

    def __init__(self, db: DbSession, now: datetime) -> None:
        self.db = db
        self.now = now
        self.open = records.open_sessions(db)
        self.outbox: list[Callable[[], tuple[str, object]]] = []

    def event(
        self, kind: str, message: str, *, spot: SpotRow | None = None, at: datetime | None = None
    ) -> None:
        row = EventRow(
            at=at or self.now,
            type=kind,
            spot_id=spot.id if spot else None,
            zone_id=spot.zone_id if spot else None,
            message=message,
        )
        self.db.add(row)
        self.outbox.append(lambda: ("event.created", to_event(row)))

    def session_changed(self, kind: str, row: SessionRow) -> None:
        self.outbox.append(lambda: (kind, to_session(row)))

    def alert_changed(self, kind: str, row: AlertRow) -> None:
        self.outbox.append(lambda: (kind, to_alert(row)))


class ParkingService:
    def __init__(self, database: Database, clock: Clock, hub: Hub) -> None:
        self._database = database
        self._clock = clock
        self._hub = hub
        self._lock = threading.RLock()
        self._vision = VisionStatus()
        self._vision_at: datetime | None = None
        self._vision_sent: tuple[VisionStatus, datetime] | None = None
        self._spots_sent: dict[str, tuple[SpotState, datetime]] = {}
        with database.session() as db:
            row = db.get(SettingsRow, 1)
            self._settings = Settings.model_validate(row.value) if row else Settings()
        # A new client receives these in its snapshot: only later changes are worth sending.
        now = clock.now()
        self._spots_sent.update({spot.id: (spot, now) for spot in self.spots()})

    # --- transactions and notifications

    @contextmanager
    def _unit(self) -> Iterator[Unit]:
        with self._lock:
            with self._database.session() as db:
                unit = Unit(db, self._clock.now())
                yield unit
                db.flush()
                spots = [
                    to_spot_state(row, unit.open.get(row.spot_id))
                    for row in records.spot_states(db)
                ]
            for build in unit.outbox:
                self._hub.publish(*build())
            self._publish_spots(spots, unit.now)

    def _publish_spots(self, spots: list[SpotState], now: datetime) -> None:
        for spot in spots:
            previous = self._spots_sent.get(spot.id)
            if previous is not None and not self._worth_sending(*previous, spot, now):
                continue
            self._spots_sent[spot.id] = (spot, now)
            self._hub.publish("spot.updated", spot)

    @staticmethod
    def _worth_sending(
        before: SpotState, sent_at: datetime, after: SpotState, now: datetime
    ) -> bool:
        noisy = {"last_update", "detection_confidence", "state_confidence"}
        if before.model_dump(exclude=noisy) != after.model_dump(exclude=noisy):
            return True
        if _moved(before.state_confidence, after.state_confidence):
            return True
        if _moved(before.detection_confidence, after.detection_confidence):
            return True
        refreshed = before.last_update != after.last_update
        return refreshed and now - sent_at >= timedelta(seconds=SPOT_REFRESH_SEC)

    # --- reads

    @property
    def settings(self) -> Settings:
        return self._settings

    @property
    def _stale_after(self) -> timedelta:
        return timedelta(seconds=self._settings.engine.stale_after_sec)

    def vision_status(self) -> VisionStatus:
        with self._lock:
            now = self._clock.now()
            if self._vision_at is None or now - self._vision_at > self._stale_after:
                return VisionStatus(connected=False)
            return self._vision.model_copy(update={"connected": True})

    def spots(self) -> list[SpotState]:
        with self._lock, self._database.session() as db:
            sessions = records.open_sessions(db)
            return [
                to_spot_state(row, sessions.get(row.spot_id)) for row in records.spot_states(db)
            ]

    def subscribe(self, client: Client) -> str:
        with self._lock:
            with self._database.session() as db:
                alerts = [to_alert(row) for row in records.visible_alerts(db)]
            snapshot = Snapshot(
                spots=self.spots(),
                alerts=alerts,
                vision=self.vision_status(),
                settings=self._settings,
            )
            self._hub.add(client)
        return encode("snapshot", snapshot)

    # --- settings and calibration

    def update_settings(self, settings: Settings) -> Settings:
        with self._unit() as unit:
            row = unit.db.get(SettingsRow, 1)
            if row is None:
                row = SettingsRow(id=1)
                unit.db.add(row)
            row.value, row.updated_at = settings.model_dump(mode="json"), unit.now
            self._settings = settings
            unit.outbox.append(lambda: ("settings.updated", settings))
        return settings

    def calibrations(self) -> list[Calibration]:
        with self._database.session() as db:
            cameras = db.query(CameraRow).order_by(CameraRow.id).all()
            return [to_calibration(item.id, db.get(CalibrationRow, item.id)) for item in cameras]

    def calibration(self, camera_id: str) -> Calibration:
        with self._database.session() as db:
            self._camera(db, camera_id)
            return to_calibration(camera_id, db.get(CalibrationRow, camera_id))

    def save_calibration(self, camera_id: str, body: CalibrationInput) -> Calibration:
        with self._unit() as unit:
            self._camera(unit.db, camera_id)
            if body.camera_id not in (None, camera_id):
                raise InvalidDataError("La calibración pertenece a otra cámara.")
            known = {row.spot_id for row in records.spot_states(unit.db, camera_id)}
            self._validate_calibration(body, known)
            row = unit.db.get(CalibrationRow, camera_id)
            if row is None:
                row = CalibrationRow(camera_id=camera_id, version=0)
                unit.db.add(row)
            row.version += 1
            row.updated_at = unit.now
            row.frame = body.frame.model_dump(mode="json") if body.frame else None
            row.spots = [item.model_dump(mode="json") for item in body.spots]
            row.privacy_masks = [item.model_dump(mode="json") for item in body.privacy_masks]
            return to_calibration(camera_id, row)

    @staticmethod
    def _validate_calibration(body: CalibrationInput, known: set[str]) -> None:
        shapes = [("El espacio", item.spot_id, item.polygon) for item in body.spots]
        masks = [("La máscara", item.id, item.polygon) for item in body.privacy_masks]
        for group in (shapes, masks):
            names = [name for _, name, _ in group]
            repeated = next((name for name in names if names.count(name) > 1), None)
            if repeated is not None:
                raise InvalidDataError(f"{group[0][0]} {repeated} aparece más de una vez.")
        for _, name, _ in shapes:
            if name not in known:
                raise InvalidDataError(f"El espacio {name} no pertenece a esta cámara.")
        for label, name, polygon in shapes + masks:
            problem = polygon_problem(polygon)
            if problem is not None:
                raise InvalidDataError(f"{label} {name} no es válido: el polígono {problem}.")

    @staticmethod
    def _camera(db: DbSession, camera_id: str) -> CameraRow:
        camera = db.get(CameraRow, camera_id)
        if camera is None:
            raise NotFoundError(f"No existe la cámara {camera_id}.")
        return camera

    # --- manual changes

    def set_manual_status(self, spot_id: str, status: str, note: str | None) -> SpotState:
        with self._unit() as unit:
            row = unit.db.get(SpotStateRow, spot_id)
            if row is None or not row.spot.active:
                raise NotFoundError(f"No existe el espacio {spot_id}.")
            row.manual_at = unit.now
            if status == "AUTO":
                if row.manual_status is not None:
                    unit.event(
                        "status_changed",
                        f"{row.spot.code} vuelve al control de la visión.",
                        spot=row.spot,
                    )
                row.manual_status = row.manual_note = None
            else:
                detail = f": {note}" if note else "."
                unit.event(
                    "status_changed",
                    f"{row.spot.code} marcado como {MANUAL_LABELS[status]}{detail}",
                    spot=row.spot,
                )
                row.manual_status, row.manual_note = status, note
            return to_spot_state(row, unit.open.get(spot_id))

    def set_alert_status(self, alert_id: str, status: str) -> Alert:
        with self._unit() as unit:
            row = unit.db.get(AlertRow, alert_id)
            if row is None:
                raise NotFoundError("No existe la alerta.")
            if row.status != status:
                row.status, row.updated_at = status, unit.now
                unit.alert_changed("alert.updated", row)
            return to_alert(row)

    # --- reports from the vision service

    def ingest(self, payload: IngestPayload) -> IngestAck:
        with self._unit() as unit:
            camera = self._camera(unit.db, payload.camera_id)
            self._receive_vision(payload.vision, unit.now)

            # There is a single capture: looking through one camera means leaving the others.
            for other in unit.db.query(CameraRow).filter(CameraRow.signal == "ok"):
                if other.id != camera.id or not payload.vision.running:
                    deliberate = payload.vision.error is None
                    self._lose_signal(unit, other, "camera_disconnected", deliberate=deliberate)
            if payload.vision.running or payload.vision.error is None:
                # A camera that is no longer in use is not a camera that failed.
                self._clear_signal_alerts(unit, keep=camera if payload.vision.running else None)
            if not payload.vision.running:
                return IngestAck()

            self._receive_frame(unit, camera, payload)
            states = {row.spot_id: row for row in records.spot_states(unit.db, camera.id)}
            ignored = []
            for report in payload.spots:
                state = states.pop(report.spot_id, None)
                if state is None:
                    ignored.append(report.spot_id)
                    continue
                self._observe(unit, state, report)
            self._mark_uncalibrated(unit, camera, list(states.values()))
            for alert in payload.alerts:
                self._receive_alert(unit, camera, alert)
            return IngestAck(ignored_spots=ignored)

    def _receive_vision(self, vision: VisionStatus, now: datetime) -> None:
        self._vision, self._vision_at = vision, now
        self._publish_vision(now)

    def _publish_vision(self, now: datetime) -> None:
        current = self.vision_status()
        if self._vision_sent is not None:
            before, sent_at = self._vision_sent
            noisy = {"fps_capture", "fps_inference", "last_frame_at"}
            unchanged = before.model_dump(exclude=noisy) == current.model_dump(exclude=noisy)
            recent = now - sent_at < timedelta(seconds=VISION_REFRESH_SEC)
            if unchanged and (recent or before == current):
                return
        self._vision_sent = (current, now)
        self._hub.publish("vision.status", current)

    def _receive_frame(self, unit: Unit, camera: CameraRow, payload: IngestPayload) -> None:
        frame_at = payload.vision.last_frame_at
        if frame_at is None and any(item.status != "UNKNOWN" for item in payload.spots):
            frame_at = unit.now
        if frame_at is None:
            return
        frame_at = min(frame_at, unit.now)
        if unit.now - frame_at > self._stale_after:
            if camera.signal == "ok":
                self._lose_signal(unit, camera, "camera_disconnected", deliberate=False)
            return
        camera.last_heartbeat_at = frame_at
        if camera.signal == "ok":
            return
        if camera.signal == "lost":
            unit.event("signal_restored", f"{camera.name}: señal recuperada.")
        camera.signal, camera.signal_since = "ok", unit.now
        self._clear_alert(unit, f"signal:{camera.id}")

    def _observe(self, unit: Unit, state: SpotStateRow, report: IngestSpot) -> None:
        now, session = unit.now, unit.open.get(state.spot_id)
        since = min(report.since, now)
        before, seen_before = state.status, state.last_confirmed_at is not None

        state.status, state.status_reason = report.status, report.status_reason
        state.source = "vision"
        state.state_confidence = report.state_confidence
        state.detection_confidence = report.detection_confidence
        state.last_observation_at = state.last_update = now

        if report.status == "UNKNOWN":
            state.vehicle_class = state.available_since = state.interval_id = None
            state.status_reason = report.status_reason or "low_visibility"
            return

        confirmed = report.status_reason != "confirming"
        self._extend_interval(unit, state, report.status == "OCCUPIED", before, since)
        if report.status == "OCCUPIED":
            state.vehicle_class, state.available_since = report.vehicle_class, None
            if session and report.arrival_observed and since > session.last_confirmed_at:
                # The API was not listening when the previous vehicle left and this one arrived.
                self._end_session(unit, state, session, "signal_lost", session.last_confirmed_at)
                session = None
            if session is None:
                session = self._start_session(unit, state, report, since, seen_before)
            if confirmed:
                session.last_confirmed_at = now
                session.vehicle_class = report.vehicle_class or session.vehicle_class
        else:
            state.vehicle_class = None
            if before != "AVAILABLE":
                state.available_since = since
            if session and before == "OCCUPIED":
                self._end_session(unit, state, session, "departure", max(since, session.started_at))
            elif session:
                self._end_session(unit, state, session, "signal_lost", session.last_confirmed_at)
        if confirmed:
            state.last_confirmed_at = now

    def _start_session(
        self,
        unit: Unit,
        state: SpotStateRow,
        report: IngestSpot,
        since: datetime,
        seen_before: bool,
    ) -> SessionRow:
        row = SessionRow(
            spot_id=state.spot_id,
            zone_id=state.spot.zone_id,
            started_at=since,
            arrival_known=report.arrival_observed,
            vehicle_class=report.vehicle_class,
            last_confirmed_at=unit.now,
        )
        unit.db.add(row)
        unit.db.flush()
        unit.open[state.spot_id] = row
        unit.session_changed("session.started", row)
        code = state.spot.code
        if report.arrival_observed:
            unit.event("entry", f"Entró un vehículo en {code}.", spot=state.spot, at=since)
        elif seen_before:
            unit.event(
                "observed",
                f"{code} apareció ocupado al recuperar la señal; hora de llegada desconocida.",
                spot=state.spot,
            )
        else:
            unit.event(
                "observed",
                f"{code} ya estaba ocupado al empezar a observar; hora de llegada desconocida.",
                spot=state.spot,
            )
        return row

    def _end_session(
        self, unit: Unit, state: SpotStateRow, session: SessionRow, reason: str, ended_at: datetime
    ) -> None:
        session.ended_at, session.end_reason = max(ended_at, session.started_at), reason
        unit.open.pop(state.spot_id, None)
        unit.db.flush()
        unit.session_changed("session.ended", session)
        code = state.spot.code
        if reason == "departure":
            unit.event(
                "exit", f"Salió el vehículo de {code}.", spot=state.spot, at=session.ended_at
            )
        else:
            unit.event(
                "observed",
                f"El vehículo de {code} se fue mientras no había observación; "
                "hora de salida desconocida.",
                spot=state.spot,
            )

    def _extend_interval(
        self, unit: Unit, state: SpotStateRow, occupied: bool, before: str, since: datetime
    ) -> None:
        now = unit.now
        current = unit.db.get(IntervalRow, state.interval_id) if state.interval_id else None
        if current is not None and current.occupied == occupied:
            current.ended_at = now
            return
        start = since
        if current is not None:
            start = max(since, current.started_at)
            current.ended_at = start
        elif state.last_confirmed_at is not None and since <= state.last_confirmed_at:
            start = now  # the state carries over a blind gap, which does not count as observed
        row = IntervalRow(spot_id=state.spot_id, occupied=occupied, started_at=start, ended_at=now)
        unit.db.add(row)
        unit.db.flush()
        state.interval_id = row.id

    def _mark_uncalibrated(self, unit: Unit, camera: CameraRow, silent: list[SpotStateRow]) -> None:
        calibration = unit.db.get(CalibrationRow, camera.id)
        calibrated = {item["spotId"] for item in calibration.spots} if calibration else set()
        for state in silent:
            if state.spot_id not in calibrated and state.status_reason != "not_calibrated":
                self._forget(state, "not_calibrated", unit.now)

    @staticmethod
    def _forget(state: SpotStateRow, reason: str, now: datetime) -> None:
        """Without evidence the only honest answer is UNKNOWN. The open session is kept."""
        state.status, state.status_reason, state.source = "UNKNOWN", reason, "system"
        state.detection_confidence = state.state_confidence = None
        state.vehicle_class = state.available_since = state.interval_id = None
        state.last_update = now

    # --- signal

    def _lose_signal(self, unit: Unit, camera: CameraRow, reason: str, *, deliberate: bool) -> None:
        camera.signal, camera.signal_since = "lost", unit.now
        for state in records.spot_states(unit.db, camera.id):
            if state.last_observation_at is not None and state.status_reason != "not_calibrated":
                self._forget(state, reason, unit.now)
        if deliberate:
            unit.event("signal_lost", f"{camera.name}: captura detenida.")
            return
        unit.event("signal_lost", f"{camera.name}: se perdió la señal.")
        self._raise_alert(
            unit,
            key=f"signal:{camera.id}",
            kind="SIGNAL_LOST",
            camera=camera,
            spot_ids=[state.spot_id for state in records.spot_states(unit.db, camera.id)],
            review_state="possible",
            confidence=None,
            message=f"{camera.name} sin señal. Sus espacios quedan en estado desconocido.",
        )

    def _clear_signal_alerts(self, unit: Unit, keep: CameraRow | None) -> None:
        for alert in records.active_alerts(unit.db, "SIGNAL_LOST"):
            if keep is None or alert.camera_id != keep.id:
                self._clear_alert(unit, alert.key)

    def watchdog(self) -> None:
        """Without news nothing can be asserted: stale states become UNKNOWN."""
        with self._unit() as unit:
            limit = unit.now - self._stale_after
            silent = self._vision_at is None or self._vision_at < limit
            for camera in unit.db.query(CameraRow).filter(CameraRow.signal == "ok"):
                if camera.last_heartbeat_at is None or camera.last_heartbeat_at < limit:
                    reason = "stale_data" if silent else "camera_disconnected"
                    self._lose_signal(unit, camera, reason, deliberate=False)
            for state in records.spot_states(unit.db):
                observed = state.last_observation_at
                if state.status != "UNKNOWN" and (observed is None or observed < limit):
                    self._forget(state, "stale_data", unit.now)
            self._expire_alerts(unit)
            self._publish_vision(unit.now)

    # --- alerts

    def _receive_alert(self, unit: Unit, camera: CameraRow, report: IngestAlert) -> None:
        key = f"{camera.id}:{report.key}"
        if not report.active:
            self._clear_alert(unit, key)
            return
        names = " y ".join(report.spot_ids)
        if report.review_state == "possible":
            message = f"Posible vehículo mal estacionado entre {names}."
        else:
            message = (
                f"Un vehículo podría invadir {names}. "
                "La parte visible no basta para asegurarlo: requiere revisión."
            )
        self._raise_alert(
            unit,
            key=key,
            kind=report.type,
            camera=camera,
            spot_ids=report.spot_ids,
            review_state=report.review_state,
            confidence=report.confidence,
            message=message,
        )

    def _raise_alert(
        self,
        unit: Unit,
        *,
        key: str,
        kind: str,
        camera: CameraRow,
        spot_ids: list[str],
        review_state: str,
        confidence: float | None,
        message: str,
    ) -> None:
        row = records.active_alert(unit.db, key)
        if row is None:
            row = AlertRow(
                key=key,
                type=kind,
                spot_ids=spot_ids,
                camera_id=camera.id,
                status="open",
                review_state=review_state,
                confidence=confidence,
                message=message,
                created_at=unit.now,
                updated_at=unit.now,
                condition_active=True,
                last_seen_at=unit.now,
            )
            unit.db.add(row)
            unit.db.flush()
            unit.alert_changed("alert.created", row)
            if kind != "SIGNAL_LOST":
                spot = unit.db.get(SpotRow, spot_ids[0])
                unit.event("alert", message, spot=spot)
            return
        # Same condition as before: a person's decision about it stands.
        row.last_seen_at = unit.now
        if row.review_state != review_state or _moved(row.confidence, confidence):
            row.review_state, row.confidence, row.message = review_state, confidence, message
            row.updated_at = unit.now
            unit.alert_changed("alert.updated", row)

    @staticmethod
    def _clear_alert(unit: Unit, key: str) -> None:
        row = records.active_alert(unit.db, key)
        if row is None:
            return
        row.condition_active = False
        if row.status == "open":
            row.status, row.updated_at = "resolved", unit.now
            unit.alert_changed("alert.updated", row)

    def _expire_alerts(self, unit: Unit) -> None:
        """Closes conditions that a restarted vision service no longer knows about."""
        engine = self._settings.engine
        grace = timedelta(seconds=engine.stale_after_sec + engine.misparked_confirm_sec)
        for alert in records.active_alerts(unit.db, "MISPARKED"):
            camera = unit.db.get(CameraRow, alert.camera_id)
            if camera is None or camera.signal != "ok" or camera.signal_since is None:
                continue  # nobody is looking, so nothing proves that the condition ended
            if unit.now - max(alert.last_seen_at, camera.signal_since) > grace:
                self._clear_alert(unit, alert.key)
