from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class RoutePoint:
    lng: float
    lat: float


@dataclass(frozen=True)
class RouteJunction:
    name: str
    lat: float
    lng: float
    progress: float


@dataclass(frozen=True)
class InterpolatedPosition:
    lat: float
    lng: float
    bearing_deg: float
    progress: float


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2.0) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lng / 2.0) ** 2
    )
    return r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def compute_bearing_deg(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_lam = math.radians(lng2 - lng1)
    y = math.sin(d_lam) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(d_lam)
    deg = math.degrees(math.atan2(y, x))
    return round((deg + 360.0) % 360.0, 1)


def interpolate_along_polyline(
    coords: list[tuple[float, float]], progress: float
) -> InterpolatedPosition:
    """Distance-weighted linear interpolation along a [lng, lat] corridor polyline."""
    if not coords:
        return InterpolatedPosition(lat=19.076, lng=72.877, bearing_deg=0.0, progress=0.0)
    if len(coords) == 1:
        return InterpolatedPosition(
            lat=coords[0][1], lng=coords[0][0], bearing_deg=0.0, progress=0.0
        )

    p = max(0.0, min(1.0, float(progress)))
    seg_lengths = [
        max(0.001, _haversine_km(coords[i][1], coords[i][0], coords[i + 1][1], coords[i + 1][0]))
        for i in range(len(coords) - 1)
    ]
    total_km = sum(seg_lengths)
    target_km = p * total_km

    acc = 0.0
    for i, slen in enumerate(seg_lengths):
        if acc + slen >= target_km or i == len(seg_lengths) - 1:
            local_t = min(1.0, max(0.0, (target_km - acc) / slen))
            lng1, lat1 = coords[i]
            lng2, lat2 = coords[i + 1]
            lat = lat1 + (lat2 - lat1) * local_t
            lng = lng1 + (lng2 - lng1) * local_t
            bearing = compute_bearing_deg(lat1, lng1, lat2, lng2)
            return InterpolatedPosition(
                lat=round(lat, 6), lng=round(lng, 6), bearing_deg=bearing, progress=round(p, 4)
            )
        acc += slen

    last_lng, last_lat = coords[-1]
    return InterpolatedPosition(lat=last_lat, lng=last_lng, bearing_deg=0.0, progress=1.0)
