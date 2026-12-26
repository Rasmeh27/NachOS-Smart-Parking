"""YOLOX (Apache-2.0) on ONNX Runtime, on CUDA when it really works and on CPU otherwise."""

import logging
import threading

import cv2
import numpy as np
import onnxruntime as ort

from detection.base import Detection, DetectorInfo, DetectorUnavailableError
from detection.models import MODELS, ModelFile

logger = logging.getLogger(__name__)

COCO = {0: "person", 2: "car", 3: "motorcycle", 5: "bus", 7: "truck"}
MIN_SCORE = 0.1
NMS_IOU = 0.45
CUDA = "CUDAExecutionProvider"
CPU = "CPUExecutionProvider"


def _letterbox(image: np.ndarray, size: int) -> tuple[np.ndarray, float]:
    ratio = min(size / image.shape[0], size / image.shape[1])
    height, width = int(image.shape[0] * ratio), int(image.shape[1] * ratio)
    canvas = np.full((size, size, 3), 114, dtype=np.uint8)
    canvas[:height, :width] = cv2.resize(image, (width, height), interpolation=cv2.INTER_LINEAR)
    # This export expects BGR in 0..255, without normalising.
    return canvas.transpose(2, 0, 1)[None].astype(np.float32), ratio


def _grid(size: int) -> tuple[np.ndarray, np.ndarray]:
    cells, strides = [], []
    for stride in (8, 16, 32):
        count = size // stride
        rows, columns = np.mgrid[0:count, 0:count]
        cells.append(np.stack((columns, rows), axis=2).reshape(-1, 2))
        strides.append(np.full((count * count, 1), stride))
    return np.concatenate(cells).astype(np.float32), np.concatenate(strides).astype(np.float32)


class YoloxDetector:
    def __init__(self, model: ModelFile, device: str = "auto") -> None:
        if not model.path.is_file():
            raise DetectorUnavailableError(
                f"Falta el modelo {model.name}. Ejecuta: python -m scripts.download_model"
            )
        self._model = model
        self._cells, self._strides = _grid(model.input_size)
        self._lock = threading.Lock()  # /analyze/image shares the session with the live loop
        self._session = self._open(device)

    @property
    def info(self) -> DetectorInfo:
        active = self._session.get_providers()[0]
        return DetectorInfo(self._model.name, "cuda" if active == CUDA else "cpu")

    def _open(self, device: str) -> ort.InferenceSession:
        if device != "cpu" and CUDA in ort.get_available_providers():
            try:
                ort.preload_dlls()  # CUDA and cuDNN come from the nvidia-* wheels
                session = self._session_on([(CUDA, {"cudnn_conv_algo_search": "HEURISTIC"}), CPU])
                self._warm_up(session)
                if session.get_providers()[0] == CUDA:
                    return session
            except Exception as error:  # ONNX Runtime raises several unrelated types
                logger.warning("CUDA no está disponible, se usa la CPU: %s", error)
        if device == "cuda":
            logger.warning("Se pidió CUDA pero el detector funciona en CPU.")
        try:
            session = self._session_on([CPU])
            self._warm_up(session)
        except Exception as error:
            raise DetectorUnavailableError(
                f"No se pudo cargar {self._model.name}: {error}"
            ) from error
        return session

    def _session_on(self, providers: list) -> ort.InferenceSession:
        options = ort.SessionOptions()
        options.log_severity_level = 3
        return ort.InferenceSession(str(self._model.path), options, providers=providers)

    def _warm_up(self, session: ort.InferenceSession) -> None:
        blank = np.zeros((1, 3, self._model.input_size, self._model.input_size), dtype=np.float32)
        session.run(None, {session.get_inputs()[0].name: blank})

    def detect(self, image: np.ndarray) -> list[Detection]:
        tensor, ratio = _letterbox(image, self._model.input_size)
        with self._lock:
            output = self._run(tensor)
        return self._decode(output, ratio, image.shape[1], image.shape[0])

    def _run(self, tensor: np.ndarray) -> np.ndarray:
        try:
            return self._session.run(None, {self._session.get_inputs()[0].name: tensor})[0][0]
        except Exception as error:
            if self.info.device == "cpu":
                raise
            logger.warning("La inferencia en CUDA falló, se continúa en CPU: %s", error)
            self._session = self._session_on([CPU])
            return self._session.run(None, {self._session.get_inputs()[0].name: tensor})[0][0]

    def _decode(self, output: np.ndarray, ratio: float, width: int, height: int) -> list[Detection]:
        classes = list(COCO)
        scores = output[:, 4:5] * output[:, 5:][:, classes]
        best, score = scores.argmax(axis=1), scores.max(axis=1)
        keep = score >= MIN_SCORE
        if not keep.any():
            return []
        output, best, score = output[keep], best[keep], score[keep]
        cells, strides = self._cells[keep], self._strides[keep]
        centre = (output[:, :2] + cells) * strides / ratio
        extent = np.exp(output[:, 2:4]) * strides / ratio
        corner = centre - extent / 2

        found = []
        person = np.array([COCO[classes[index]] == "person" for index in best])
        # Vehicle classes compete with each other: a jeep scores as car and as truck.
        for group in (person, ~person):
            index = np.flatnonzero(group)
            if len(index) == 0:
                continue
            boxes = np.hstack([corner[index], extent[index]])
            kept = cv2.dnn.NMSBoxes(boxes.tolist(), score[index].tolist(), MIN_SCORE, NMS_IOU)
            for item in index[np.asarray(kept, dtype=int).reshape(-1)]:
                x1, y1 = corner[item]
                x2, y2 = corner[item] + extent[item]
                box = (
                    float(np.clip(x1 / width, 0, 1)),
                    float(np.clip(y1 / height, 0, 1)),
                    float(np.clip(x2 / width, 0, 1)),
                    float(np.clip(y2 / height, 0, 1)),
                )
                if box[2] > box[0] and box[3] > box[1]:
                    found.append(Detection(COCO[classes[best[item]]], float(score[item]), box))
        return found


def open_detector(name: str = "auto", device: str = "auto") -> YoloxDetector:
    """`auto` prefers the accurate model on GPU and the light one on CPU."""
    if name != "auto":
        if name not in MODELS:
            raise DetectorUnavailableError(f"Modelo desconocido: {name}. Usa {', '.join(MODELS)}.")
        return YoloxDetector(MODELS[name], device)
    if (
        device != "cpu"
        and CUDA in ort.get_available_providers()
        and MODELS["yolox_m"].path.is_file()
    ):
        detector = YoloxDetector(MODELS["yolox_m"], device)
        if detector.info.device == "cuda" or not MODELS["yolox_s"].path.is_file():
            return detector
    preferred = "yolox_s" if MODELS["yolox_s"].path.is_file() else "yolox_m"
    return YoloxDetector(MODELS[preferred], device)
