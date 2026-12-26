"""Types of docs/API_CONTRACT.md that this service sends or receives."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer
from pydantic.alias_generators import to_camel


def iso_z(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


UtcDatetime = Annotated[datetime, PlainSerializer(iso_z, return_type=str, when_used="json")]


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, serialize_by_alias=True
    )


class SourceInfo(ApiModel):
    kind: Literal["camera", "video", "image"]
    label: str


class VisionStatus(ApiModel):
    connected: bool = True
    running: bool = False
    camera_id: str | None = None
    source: SourceInfo | None = None
    width: int | None = None
    height: int | None = None
    fps_capture: float | None = None
    fps_inference: float | None = None
    device: Literal["cuda", "cpu"] | None = None
    model: str | None = None
    last_frame_at: UtcDatetime | None = None
    error: str | None = None


class DetectorHealth(ApiModel):
    ready: bool
    model: str | None
    device: Literal["cuda", "cpu"] | None
    error: str | None


class Health(ApiModel):
    status: Literal["ok", "degraded"]
    detector: DetectorHealth


class CameraInfo(ApiModel):
    index: int
    name: str
    backend: str


class CameraRequest(ApiModel):
    kind: Literal["camera"]
    index: Annotated[int, Field(ge=0, le=63)]


class FileRequest(ApiModel):
    kind: Literal["video", "image"]
    file_id: Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]


class CaptureRequest(ApiModel):
    camera_id: Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[\w.-]+$")]
    source: Annotated[CameraRequest | FileRequest, Field(discriminator="kind")]
    width: Annotated[int, Field(ge=160, le=7680)] | None = None
    height: Annotated[int, Field(ge=120, le=4320)] | None = None
    fps: Annotated[float, Field(gt=0, le=120)] | None = None
    loop: bool = False


class UploadInfo(ApiModel):
    file_id: str
    kind: Literal["video", "image"]
    name: str


class FrameSize(ApiModel):
    width: int
    height: int


class DetectionOut(ApiModel):
    track_id: int | None
    class_: Annotated[str, Field(alias="class")]
    confidence: float
    box: tuple[float, float, float, float]
    contact: list[tuple[float, float]]


class SpotEvaluation(ApiModel):
    spot_id: str
    raw_occupied: bool | None
    overlap: float
    track_id: int | None
    status: str
    status_reason: str | None
    state_confidence: float | None


class DetectionsOut(ApiModel):
    at: UtcDatetime
    frame: FrameSize | None
    detections: list[DetectionOut]
    spots: list[SpotEvaluation]


class ReloadResult(ApiModel):
    camera_id: str
    version: int | None
    origin: Literal["api", "cache", "none"]
