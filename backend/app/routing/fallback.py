from __future__ import annotations

from app.engine.congestion import haversine_km
from app.routing.junctions import RouteJunction


def compute_fallback_route(
    *,
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    free_flow_kmh: float = 38.0,
) -> dict[str, object]:
    """Great-circle x detour emergency route estimate flagged degraded=True."""
    dist_km = round(max(1.8, haversine_km(origin_lat, origin_lng, dest_lat, dest_lng) * 1.28), 2)
    dur_min = round((dist_km / max(12.0, free_flow_kmh)) * 60.0, 1)
    mid_lng = round((origin_lng + dest_lng) / 2.0, 6)
    mid_lat = round((origin_lat + dest_lat) / 2.0, 6)
    return {
        "coordinates": [(origin_lng, origin_lat), (mid_lng, mid_lat), (dest_lng, dest_lat)],
        "distance_km": dist_km,
        "free_flow_duration_min": dur_min,
        "junctions": [
            RouteJunction(
                name="Direct Corridor Junction (Fallback)",
                lat=mid_lat,
                lng=mid_lng,
                progress=0.5,
            )
        ],
    }
