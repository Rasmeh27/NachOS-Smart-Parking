"""Types of docs/API_CONTRACT.md."""

from typing import Annotated, Literal

from pydantic import ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.schemas.base import ApiModel, Ratio, UtcDatetime

SpotStatus = Literal["AVAILABLE", "OCCUPIED", "UNKNOWN", "RESERVED", "BLOCKED", "OUT_OF_SERVICE"]
StatusReason = Literal[
    "camera_disconnected",
    "no_signal_yet",
    "low_visibility",
    "occluded",
    "not_calibrated",
    "confirming",
    "stale_data",
    "manual",
]
VehicleClass = Literal["car", "truck", "bus", "motorcycle"]
EventType = Literal[
    "entry", "exit", "observed", "status_changed", "alert", "signal_lost", "signal_restored"
]
AlertStatus = Literal["open", "dismissed", "confirmed", "resolved"]
ReviewState = Literal["possible", "pending_review"]
Identifier = Annotated[str, Field(min_length=1, max_length=64)]


class SpotState(ApiModel):
    id: str
    code: str
    zone_id: str
    status: SpotStatus
    status_reason: StatusReason | None
    source: Literal["vision", "manual", "system", "demo"]
    camera_id: str | None
    occupied_since: UtcDatetime | None
    observed_since: UtcDatetime | None
    arrival_known: bool
    available_since: UtcDatetime | None
    last_update: UtcDatetime | None
    detection_confidence: float | None
    state_confidence: float | None
    vehicle_class: VehicleClass | None
    session_id: str | None


class Session(ApiModel):
    id: str
    spot_id: str
    zone_id: str
    started_at: UtcDatetime
    ended_at: UtcDatetime | None
    arrival_known: bool
    end_reason: Literal["departure", "signal_lost", "manual"] | None
    duration_sec: float | None
    vehicle_class: str | None
    origin: Literal["live"] = "live"


class ParkingEvent(ApiModel):
    id: str
    at: UtcDatetime
    type: EventType
    spot_id: str | None
    zone_id: str | None
    message: str
    origin: Literal["live"] = "live"


class Alert(ApiModel):
    id: str
    type: Literal["MISPARKED", "SIGNAL_LOST"]
    spot_ids: list[str]
    camera_id: str | None
    status: AlertStatus
    review_state: ReviewState
    confidence: float | None
    message: str
    created_at: UtcDatetime
    updated_at: UtcDatetime
    origin: Literal["live"] = "live"


class VisionSource(ApiModel):
    kind: Literal["camera", "video", "image"]
    label: Annotated[str, Field(max_length=200)]


class VisionStatus(ApiModel):
    connected: bool = False
    running: bool = False
    camera_id: str | None = None
    source: VisionSource | None = None
    width: int | None = None
    height: int | None = None
    fps_capture: float | None = None
    fps_inference: float | None = None
    device: Literal["cuda", "cpu"] | None = None
    model: str | None = None
    last_frame_at: UtcDatetime | None = None
    error: str | None = None


NormalizedPoint = tuple[float, float]


class SpotPolygon(ApiModel):
    spot_id: Identifier
    polygon: list[NormalizedPoint]


class MaskPolygon(ApiModel):
    id: Identifier
    polygon: list[NormalizedPoint]


class FrameSize(ApiModel):
    width: Annotated[int, Field(gt=0, le=16384)]
    height: Annotated[int, Field(gt=0, le=16384)]


class CalibrationInput(ApiModel):
    """`version` and `updatedAt` may arrive in a PUT, but the server decides them."""

    camera_id: str | None = None
    frame: FrameSize | None = None
    spots: Annotated[list[SpotPolygon], Field(max_length=200)]
    privacy_masks: Annotated[list[MaskPolygon], Field(max_length=100)] = []


class Calibration(ApiModel):
    camera_id: str
    version: int
    updated_at: UtcDatetime | None
    frame: FrameSize | None
    spots: list[SpotPolygon]
    privacy_masks: list[MaskPolygon]


class _StrictModel(ApiModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, serialize_by_alias=True, extra="forbid"
    )


class EngineSettings(_StrictModel):
    occupy_confirm_sec: Annotated[float, Field(ge=0, le=300)] = 3
    release_confirm_sec: Annotated[float, Field(ge=0, le=300)] = 5
    stale_after_sec: Annotated[float, Field(ge=2, le=600)] = 10
    min_detection_confidence: Annotated[float, Field(ge=0.05, le=0.95)] = 0.35
    min_spot_overlap: Annotated[float, Field(ge=0.05, le=0.95)] = 0.30
    misparked_overlap: Annotated[float, Field(ge=0.05, le=0.95)] = 0.25
    misparked_confirm_sec: Annotated[float, Field(ge=0, le=600)] = 6
    detect_motorcycles: bool = False


class BillingSettings(_StrictModel):
    enabled: bool = False
    currency: Literal["DOP"] = "DOP"
    rate_per_hour: Annotated[float, Field(ge=0, le=1_000_000)] = 50
    grace_minutes: Annotated[float, Field(ge=0, le=1440)] = 15


class Settings(_StrictModel):
    engine: EngineSettings = Field(default_factory=EngineSettings)
    billing: BillingSettings = Field(default_factory=BillingSettings)


class HourlyStat(ApiModel):
    hour: int
    entries: int
    avg_occupied: float


class DailyStat(ApiModel):
    date: str
    entries: int
    occupancy_pct: float | None


class ZoneStat(ApiModel):
    zone_id: str
    entries: int
    avg_duration_sec: float | None
    occupancy_pct: float | None


class TurnoverStat(ApiModel):
    spot_id: str
    zone_id: str
    sessions: int
    avg_duration_sec: float | None


class AlertStat(ApiModel):
    total: int
    open: int
    dismissed: int
    confirmed: int


class Stats(ApiModel):
    from_: Annotated[UtcDatetime, Field(alias="from")]
    to: UtcDatetime
    zone_id: str | None
    origin: Literal["live"] = "live"
    entries: int
    exits: int
    active_sessions: int
    avg_duration_sec: float | None
    occupancy_pct: float | None
    hourly: list[HourlyStat]
    daily: list[DailyStat]
    by_zone: list[ZoneStat]
    turnover: list[TurnoverStat]
    alerts: AlertStat


class Page[Item](ApiModel):
    items: list[Item]
    total: int


class SpotStatusPatch(ApiModel):
    status: Literal["RESERVED", "BLOCKED", "OUT_OF_SERVICE", "AUTO"]
    note: Annotated[str, Field(max_length=280)] | None = None


class AlertPatch(ApiModel):
    status: Literal["dismissed", "confirmed", "resolved"]


class IngestSpot(ApiModel):
    spot_id: Identifier
    status: Literal["AVAILABLE", "OCCUPIED", "UNKNOWN"]
    status_reason: StatusReason | None = None
    state_confidence: Ratio | None = None
    detection_confidence: Ratio | None = None
    vehicle_class: VehicleClass | None = None
    since: UtcDatetime
    arrival_observed: bool


class IngestAlert(ApiModel):
    key: Annotated[str, Field(min_length=1, max_length=120)]
    type: Literal["MISPARKED"]
    spot_ids: Annotated[list[Identifier], Field(min_length=1, max_length=8)]
    review_state: ReviewState
    confidence: Ratio
    active: bool


class IngestPayload(ApiModel):
    camera_id: Identifier
    sent_at: UtcDatetime
    vision: VisionStatus
    spots: Annotated[list[IngestSpot], Field(max_length=200)]
    alerts: Annotated[list[IngestAlert], Field(max_length=200)] = []


class IngestAck(ApiModel):
    accepted: bool = True
    ignored_spots: list[str] = []


class Health(ApiModel):
    status: Literal["ok", "degraded"]
    version: str
    database: Literal["postgresql", "sqlite", "unavailable"]
    vision: VisionStatus
    time: UtcDatetime


class Snapshot(ApiModel):
    spots: list[SpotState]
    alerts: list[Alert]
    vision: VisionStatus
    settings: Settings
