from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.config import get_settings


def load_osm_hospitals_snapshot(data_dir: Path | None = None) -> list[dict[str, Any]]:
    """Read frozen offline OSM + illustrative scenario hospital snapshot."""
    target = (data_dir or get_settings().data_dir) / "osm_snapshot.json"
    raw = json.loads(target.read_text(encoding="utf-8"))
    hospitals: list[dict[str, Any]] = list(raw.get("hospitals", []))
    return hospitals
