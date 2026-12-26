"""Pretrained models that the service accepts, with the hash of each file."""

from dataclasses import dataclass
from pathlib import Path

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
RELEASE = "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0"


@dataclass(frozen=True)
class ModelFile:
    name: str
    sha256: str
    size: int
    input_size: int = 640

    @property
    def path(self) -> Path:
        return MODELS_DIR / f"{self.name}.onnx"

    @property
    def url(self) -> str:
        return f"{RELEASE}/{self.name}.onnx"


MODELS = {
    model.name: model
    for model in (
        ModelFile(
            "yolox_m",
            "21ff6cfdeb53b013bac2249599e55f00bff3cfdfdab37ed7a4620818c1d15b3f",
            101_259_744,
        ),
        ModelFile(
            "yolox_s",
            "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063",
            35_858_002,
        ),
    )
}
