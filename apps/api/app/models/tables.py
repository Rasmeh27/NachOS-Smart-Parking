from datetime import datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, UTCDateTime


def new_id() -> str:
    return str(uuid4())


class CameraRow(Base):
    __tablename__ = "cameras"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    # never: no signal yet; ok: receiving; lost: it was receiving and stopped
    signal: Mapped[str] = mapped_column(String(8), default="never")
    signal_since: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class ZoneRow(Base):
    __tablename__ = "zones"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    camera_id: Mapped[str | None] = mapped_column(ForeignKey("cameras.id"))
    position: Mapped[int] = mapped_column(Integer)


class SpotRow(Base):
    __tablename__ = "spots"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    code: Mapped[str] = mapped_column(String(32))
    zone_id: Mapped[str] = mapped_column(ForeignKey("zones.id"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    # False when the spot disappears from site.json: its history is kept
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    zone: Mapped[ZoneRow] = relationship(lazy="joined")
    state: Mapped["SpotStateRow"] = relationship(back_populates="spot", lazy="joined")


class SpotStateRow(Base):
    """Vision state and manual override live side by side, so releasing one reveals the other."""

    __tablename__ = "spot_states"

    spot_id: Mapped[str] = mapped_column(ForeignKey("spots.id"), primary_key=True)
    status: Mapped[str] = mapped_column(String(16), default="UNKNOWN")
    status_reason: Mapped[str | None] = mapped_column(String(32), default="no_signal_yet")
    source: Mapped[str] = mapped_column(String(8), default="system")
    detection_confidence: Mapped[float | None] = mapped_column(Float)
    state_confidence: Mapped[float | None] = mapped_column(Float)
    vehicle_class: Mapped[str | None] = mapped_column(String(16))
    available_since: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_update: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_observation_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # last time the state was a confirmed AVAILABLE or OCCUPIED
    last_confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    interval_id: Mapped[int | None] = mapped_column(Integer)
    manual_status: Mapped[str | None] = mapped_column(String(16))
    manual_note: Mapped[str | None] = mapped_column(String(280))
    manual_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    spot: Mapped[SpotRow] = relationship(back_populates="state", lazy="joined")


class SessionRow(Base):
    __tablename__ = "sessions"
    __table_args__ = (
        Index(
            "uq_sessions_one_open_per_spot",
            "spot_id",
            unique=True,
            sqlite_where=text("ended_at IS NULL"),
            postgresql_where=text("ended_at IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    spot_id: Mapped[str] = mapped_column(ForeignKey("spots.id"), index=True)
    zone_id: Mapped[str] = mapped_column(ForeignKey("zones.id"), index=True)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    arrival_known: Mapped[bool] = mapped_column(Boolean)
    end_reason: Mapped[str | None] = mapped_column(String(16))
    vehicle_class: Mapped[str | None] = mapped_column(String(16))
    last_confirmed_at: Mapped[datetime] = mapped_column(UTCDateTime)


class IntervalRow(Base):
    """Observed time. `ended_at` advances with every observation, so a crash never adds time."""

    __tablename__ = "observation_intervals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    spot_id: Mapped[str] = mapped_column(ForeignKey("spots.id"), index=True)
    occupied: Mapped[bool] = mapped_column(Boolean)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    ended_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)


class EventRow(Base):
    __tablename__ = "events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    type: Mapped[str] = mapped_column(String(24), index=True)
    spot_id: Mapped[str | None] = mapped_column(ForeignKey("spots.id"), index=True)
    zone_id: Mapped[str | None] = mapped_column(ForeignKey("zones.id"), index=True)
    message: Mapped[str] = mapped_column(Text)


class AlertRow(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        Index(
            "uq_alerts_one_active_per_key",
            "key",
            unique=True,
            sqlite_where=text("condition_active"),
            postgresql_where=text("condition_active"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    key: Mapped[str] = mapped_column(String(160))
    type: Mapped[str] = mapped_column(String(16))
    spot_ids: Mapped[list[str]] = mapped_column(JSON)
    camera_id: Mapped[str | None] = mapped_column(ForeignKey("cameras.id"), index=True)
    status: Mapped[str] = mapped_column(String(12), index=True, default="open")
    review_state: Mapped[str] = mapped_column(String(16), default="possible")
    confidence: Mapped[float | None] = mapped_column(Float)
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime)
    # The physical condition is independent of what a person decided about the alert
    condition_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_seen_at: Mapped[datetime] = mapped_column(UTCDateTime)


class SettingsRow(Base):
    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    value: Mapped[dict[str, Any]] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime)


class CalibrationRow(Base):
    __tablename__ = "calibrations"

    camera_id: Mapped[str] = mapped_column(ForeignKey("cameras.id"), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime)
    frame: Mapped[dict[str, int] | None] = mapped_column(JSON(none_as_null=True))
    spots: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    privacy_masks: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
