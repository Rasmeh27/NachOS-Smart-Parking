"""Downloads the pretrained models and checks them against the pinned SHA-256.

    python -m scripts.download_model            # yolox_m and yolox_s
    python -m scripts.download_model yolox_s    # only one

The files are only stored: nothing in them is executed.
"""

import argparse
import hashlib
import sys
import urllib.request
from pathlib import Path

from detection.models import MODELS, MODELS_DIR, ModelFile

CHUNK = 1 << 20


def digest(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def fetch(model: ModelFile) -> None:
    if model.path.is_file() and digest(model.path) == model.sha256:
        print(f"{model.name}: ya estaba descargado y verificado.")
        return
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    partial = model.path.with_suffix(".part")
    checksum, received = hashlib.sha256(), 0
    print(f"{model.name}: descargando {model.size / 1e6:.0f} MB de {model.url}")
    try:
        request = urllib.request.Request(model.url, headers={"User-Agent": "python-urllib"})
        with urllib.request.urlopen(request, timeout=60) as response, partial.open("wb") as handle:
            while chunk := response.read(CHUNK):
                received += len(chunk)
                if received > model.size:
                    raise ValueError("el archivo es más grande de lo esperado")
                checksum.update(chunk)
                handle.write(chunk)
        if checksum.hexdigest() != model.sha256:
            raise ValueError("el SHA-256 no coincide; no se instala")
        partial.replace(model.path)
    finally:
        partial.unlink(missing_ok=True)
    print(f"{model.name}: verificado en {model.path}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Descarga los modelos YOLOX (Apache-2.0).")
    parser.add_argument("models", nargs="*", help="yolox_m, yolox_s (por defecto, los dos)")
    names = parser.parse_args().models or list(MODELS)
    unknown = [name for name in names if name not in MODELS]
    if unknown:
        parser.error(f"modelo desconocido: {', '.join(unknown)}")
    failed = False
    for name in names:
        try:
            fetch(MODELS[name])
        except (OSError, ValueError) as error:
            print(f"{name}: no se pudo descargar: {error}", file=sys.stderr)
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
