"""Sends saved calibrations (the `Calibration` JSON of the contract) to the running API.

python -m scripts.push_calibration                       # everything in private/calibration
python -m scripts.push_calibration path/to/zone-a.json
"""

import argparse
import json
import sys
from pathlib import Path

import httpx

from app.config import REPO_ROOT, get_config


def main() -> int:
    parser = argparse.ArgumentParser(description="Carga calibraciones guardadas en la API.")
    parser.add_argument("files", nargs="*", type=Path)
    files = parser.parse_args().files or sorted((REPO_ROOT / "private/calibration").glob("*.json"))
    if not files:
        print("No hay calibraciones que cargar.")
        return 1
    failed = False
    with httpx.Client(base_url=get_config().api_url, timeout=5, trust_env=False) as http:
        for path in files:
            try:
                body = json.loads(path.read_text(encoding="utf-8"))
                response = http.put(f"/api/v1/calibrations/{body['cameraId']}", json=body)
                answer = response.json()
                if response.is_error:
                    raise ValueError(answer.get("detail", response.status_code))
                print(f"{path.name}: {answer['cameraId']} queda en la versión {answer['version']}.")
            except httpx.TransportError:
                print(
                    "La API no responde. Iníciala con infrastructure/dev-api.ps1.", file=sys.stderr
                )
                return 1
            except (OSError, ValueError, KeyError) as error:
                print(f"{path.name}: no se pudo cargar: {error}", file=sys.stderr)
                failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
