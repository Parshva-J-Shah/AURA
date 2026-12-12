from __future__ import annotations

import httpx

from app.routing.junctions import RouteJunction


class OsrmClient:
    """Optional external OSRM routing adapter (gracefully skipped when disabled/down)."""

    def __init__(self, base_url: str, timeout_s: float = 1.5) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_s = timeout_s

    @property
    def enabled(self) -> bool:
        return bool(self.base_url)

    async def route(
        self,
        *,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
    ) -> dict[str, object] | None:
        if not self.enabled:
            return None
        url = (
            f"{self.base_url}/route/v1/driving/"
            f"{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
            "?overview=full&geometries=geojson&steps=true"
        )
        try:
            async with httpx.AsyncClient(timeout=self.timeout_s) as client:
                resp = await client.get(url)
                if resp.status_code != 200:
                    return None
                data = resp.json()
                routes = data.get("routes", [])
                if not routes:
                    return None
                top = routes[0]
                coords = [(float(p[0]), float(p[1])) for p in top["geometry"]["coordinates"]]
                dist_km = round(float(top["distance"]) / 1000.0, 2)
                dur_min = round(float(top["duration"]) / 60.0, 1)
                mid_idx = max(0, len(coords) // 2)
                junc = (
                    [
                        RouteJunction(
                            name="OSRM Mid Corridor Junction",
                            lng=coords[mid_idx][0],
                            lat=coords[mid_idx][1],
                            progress=0.5,
                        )
                    ]
                    if coords
                    else []
                )
                return {
                    "coordinates": coords,
                    "distance_km": dist_km,
                    "free_flow_duration_min": dur_min,
                    "junctions": junc,
                }
        except Exception:
            return None
