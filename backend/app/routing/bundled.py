from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.routing.junctions import RouteJunction


class BundledRouteCatalog:
    """Offline bundled corridor geometries and junctions (never requires internet)."""

    def __init__(self, data_dir: Path | None = None) -> None:
        base = data_dir or get_settings().data_dir
        path = base / "routes" / "mumbai_routes.json"
        raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        self._routes: dict[str, dict[str, Any]] = dict(raw.get("routes", {}))

    def get_route(self, origin_area: str, hospital_id: str) -> dict[str, Any] | None:
        prefix = origin_area.strip().split(" ")[0].lower()
        key = f"{prefix}->{hospital_id}"
        if key in self._routes:
            return self._routes[key]
        for r in self._routes.values():
            if r.get("hospitalId") == hospital_id:
                return r
        return None

    def get_by_key(self, route_key: str) -> dict[str, Any] | None:
        return self._routes.get(route_key)

    def all_routes(self) -> dict[str, dict[str, Any]]:
        return dict(self._routes)

    @staticmethod
    def extract_junctions(route: dict[str, Any]) -> list[RouteJunction]:
        return [
            RouteJunction(
                name=str(j["name"]),
                lat=float(j["lat"]),
                lng=float(j["lng"]),
                progress=float(j["progress"]),
            )
            for j in route.get("junctions", [])
        ]
