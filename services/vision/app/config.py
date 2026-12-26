import os
import secrets
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

VISION_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = VISION_ROOT.parents[1]


class VisionConfig(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    vision_host: str = "127.0.0.1"
    vision_port: int = 8010
    vision_model: str = "auto"
    vision_device: Literal["auto", "cuda", "cpu"] = "auto"
    vision_inference_fps: Annotated[float, Field(gt=0, le=60)] = 8
    vision_default_camera: str = "cam-01"
    vision_data_dir: Path = VISION_ROOT / "data"

    api_url: str = "http://127.0.0.1:8000"
    ingest_token: str | None = None
    ingest_token_file: Path = VISION_ROOT / "data" / "ingest-token"
    site_config: Path = REPO_ROOT / "config" / "residential-demo" / "site.json"

    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        ]
    )
    allowed_hosts: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["127.0.0.1", "localhost"]
    )

    @field_validator("cors_origins", "allowed_hosts", mode="before")
    @classmethod
    def _split(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip().rstrip("/") for item in value.split(",") if item.strip()]
        return value

    @field_validator("ingest_token", mode="before")
    @classmethod
    def _blank_is_unset(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value

    def read_token(self) -> str:
        """Same rule as the API: whichever service starts first creates the shared token."""
        if self.ingest_token:
            return self.ingest_token
        path = self.ingest_token_file
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            return path.read_text(encoding="ascii").strip()
        token = secrets.token_urlsafe(32)
        with os.fdopen(descriptor, "w", encoding="ascii") as handle:
            handle.write(token)
        return token


@lru_cache
def get_config() -> VisionConfig:
    return VisionConfig()
