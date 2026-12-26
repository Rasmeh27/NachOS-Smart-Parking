"""Initial schema"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.core.database import UTCDateTime

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cameras",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("signal", sa.String(8), nullable=False),
        sa.Column("signal_since", UTCDateTime()),
        sa.Column("last_heartbeat_at", UTCDateTime()),
    )
    op.create_table(
        "zones",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("camera_id", sa.String(64), sa.ForeignKey("cameras.id")),
        sa.Column("position", sa.Integer(), nullable=False),
    )
    op.create_table(
        "spots",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("zone_id", sa.String(32), sa.ForeignKey("zones.id"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_spots_zone_id", "spots", ["zone_id"])
    op.create_table(
        "spot_states",
        sa.Column("spot_id", sa.String(32), sa.ForeignKey("spots.id"), primary_key=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("status_reason", sa.String(32)),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("detection_confidence", sa.Float()),
        sa.Column("state_confidence", sa.Float()),
        sa.Column("vehicle_class", sa.String(16)),
        sa.Column("available_since", UTCDateTime()),
        sa.Column("last_update", UTCDateTime()),
        sa.Column("last_observation_at", UTCDateTime()),
        sa.Column("last_confirmed_at", UTCDateTime()),
        sa.Column("interval_id", sa.Integer()),
        sa.Column("manual_status", sa.String(16)),
        sa.Column("manual_note", sa.String(280)),
        sa.Column("manual_at", UTCDateTime()),
    )
    op.create_table(
        "sessions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("spot_id", sa.String(32), sa.ForeignKey("spots.id"), nullable=False),
        sa.Column("zone_id", sa.String(32), sa.ForeignKey("zones.id"), nullable=False),
        sa.Column("started_at", UTCDateTime(), nullable=False),
        sa.Column("ended_at", UTCDateTime()),
        sa.Column("arrival_known", sa.Boolean(), nullable=False),
        sa.Column("end_reason", sa.String(16)),
        sa.Column("vehicle_class", sa.String(16)),
        sa.Column("last_confirmed_at", UTCDateTime(), nullable=False),
    )
    for column in ("spot_id", "zone_id", "started_at", "ended_at"):
        op.create_index(f"ix_sessions_{column}", "sessions", [column])
    op.create_index(
        "uq_sessions_one_open_per_spot",
        "sessions",
        ["spot_id"],
        unique=True,
        sqlite_where=sa.text("ended_at IS NULL"),
        postgresql_where=sa.text("ended_at IS NULL"),
    )
    op.create_table(
        "observation_intervals",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("spot_id", sa.String(32), sa.ForeignKey("spots.id"), nullable=False),
        sa.Column("occupied", sa.Boolean(), nullable=False),
        sa.Column("started_at", UTCDateTime(), nullable=False),
        sa.Column("ended_at", UTCDateTime(), nullable=False),
    )
    for column in ("spot_id", "started_at", "ended_at"):
        op.create_index(f"ix_observation_intervals_{column}", "observation_intervals", [column])
    op.create_table(
        "events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("at", UTCDateTime(), nullable=False),
        sa.Column("type", sa.String(24), nullable=False),
        sa.Column("spot_id", sa.String(32), sa.ForeignKey("spots.id")),
        sa.Column("zone_id", sa.String(32), sa.ForeignKey("zones.id")),
        sa.Column("message", sa.Text(), nullable=False),
    )
    for column in ("at", "type", "spot_id", "zone_id"):
        op.create_index(f"ix_events_{column}", "events", [column])
    op.create_table(
        "alerts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("key", sa.String(160), nullable=False),
        sa.Column("type", sa.String(16), nullable=False),
        sa.Column("spot_ids", sa.JSON(), nullable=False),
        sa.Column("camera_id", sa.String(64), sa.ForeignKey("cameras.id")),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("review_state", sa.String(16), nullable=False),
        sa.Column("confidence", sa.Float()),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
        sa.Column("condition_active", sa.Boolean(), nullable=False),
        sa.Column("last_seen_at", UTCDateTime(), nullable=False),
    )
    for column in ("camera_id", "status", "created_at"):
        op.create_index(f"ix_alerts_{column}", "alerts", [column])
    op.create_index(
        "uq_alerts_one_active_per_key",
        "alerts",
        ["key"],
        unique=True,
        sqlite_where=sa.text("condition_active"),
        postgresql_where=sa.text("condition_active"),
    )
    op.create_table(
        "settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
    )
    op.create_table(
        "calibrations",
        sa.Column("camera_id", sa.String(64), sa.ForeignKey("cameras.id"), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
        sa.Column("frame", sa.JSON()),
        sa.Column("spots", sa.JSON(), nullable=False),
        sa.Column("privacy_masks", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    for table in (
        "calibrations",
        "settings",
        "alerts",
        "events",
        "observation_intervals",
        "sessions",
        "spot_states",
        "spots",
        "zones",
        "cameras",
    ):
        op.drop_table(table)
