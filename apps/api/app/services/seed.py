import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CameraRow, SpotRow, SpotStateRow, ZoneRow


def seed_site(db: Session, path: Path) -> None:
    """Brings cameras, zones and spots up to date with site.json without touching the history."""
    site = json.loads(path.read_text(encoding="utf-8"))

    for item in site.get("cameras", []):
        camera = db.get(CameraRow, item["id"])
        if camera is None:
            camera = CameraRow(id=item["id"], name=item["name"], signal="never")
            db.add(camera)
        camera.name = item["name"]
    db.flush()

    for position, item in enumerate(site["zones"]):
        zone = db.get(ZoneRow, item["id"])
        if zone is None:
            zone = ZoneRow(id=item["id"], name=item["name"], position=position)
            db.add(zone)
        zone.name, zone.position, zone.camera_id = item["name"], position, item.get("cameraId")
    db.flush()

    present = set()
    for position, item in enumerate(site["spots"]):
        present.add(item["id"])
        spot = db.get(SpotRow, item["id"])
        if spot is None:
            spot = SpotRow(
                id=item["id"], code=item["id"], zone_id=item["zoneId"], position=position
            )
            db.add(spot)
            db.flush()
            db.add(SpotStateRow(spot_id=item["id"]))
        spot.code = item.get("code", item["id"])
        spot.zone_id, spot.position, spot.active = item["zoneId"], position, True

    for spot in db.scalars(select(SpotRow).where(SpotRow.active)):
        if spot.id not in present:
            spot.active = False
