from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.config import get_settings


def load_flood_spots_geojson(data_dir: Path | None = None) -> list[dict[str, Any]]:
    """Read approximate BMC chronic waterlogging spots snapped to arterial corridors."""
    target = (data_dir or get_settings().data_dir) / "flood_spots.geojson"
    raw = json.loads(target.read_text(encoding="utf-8"))
    out: list[dict[str, Any]] = []
    for feat in raw.get("features", []):
        props = dict(feat["properties"])
        lng, lat = feat["geometry"]["coordinates"]
        props["lat"] = float(lat)
        props["lng"] = float(lng)
        props["flooded"] = False
        props["geo_provenance"] = "real"
        props["penalty_provenance"] = "assumption"
        out.append(props)
    return out
