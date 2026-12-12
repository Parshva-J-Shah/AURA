from __future__ import annotations

from dataclasses import dataclass

from app.engine.congestion import get_weather_speed_factor, haversine_km
from app.models.schemas import AmbulanceModel, FloodSpotModel, WeatherMode
from app.routing.bundled import BundledRouteCatalog
from app.routing.junctions import interpolate_along_polyline


@dataclass(frozen=True)
class AmbulanceMoveResult:
    ambulance_id: str
    lat: float
    lng: float
    bearing: float
    progress: float
    speed_kmh: float
    in_flood_zone: bool
    extrapolated: bool
    entered_tunnel: bool


def step_ambulance_along_route(
    *,
    ambulance: AmbulanceModel,
    catalog: BundledRouteCatalog,
    flood_spots: list[FloodSpotModel],
    hour_multiplier: float,
    weather_mode: WeatherMode,
    rainfall_mm_hr: float,
    speed_factor: float,
    delta_sim_min: float,
    sim_time_min: float,
    base_free_flow_kmh: float = 38.0,
) -> AmbulanceMoveResult:
    if ambulance.status != "en_route":
        return AmbulanceMoveResult(
            ambulance_id=ambulance.id,
            lat=ambulance.lat,
            lng=ambulance.lng,
            bearing=ambulance.bearing,
            progress=ambulance.progress,
            speed_kmh=ambulance.speed_kmh,
            in_flood_zone=ambulance.in_flood_zone,
            extrapolated=ambulance.extrapolated,
            entered_tunnel=False,
        )

    route = catalog.get_by_key(ambulance.route_key or "")
    coords = (
        [(float(p[0]), float(p[1])) for p in route["coordinates"]]
        if route is not None
        else [(ambulance.lng, ambulance.lat), (ambulance.lng - 0.01, ambulance.lat - 0.01)]
    )
    route_dist_km = float(route["distanceKm"]) if route is not None else 6.0

    # Check current proximity to active flooded BMC spots
    near_flood = any(
        spot.flooded
        and haversine_km(ambulance.lat, ambulance.lng, spot.lat, spot.lng)
        <= (spot.radius_meters / 1000.0) * 1.4
        for spot in flood_spots
    )

    weather_factor = get_weather_speed_factor(weather_mode, rainfall_mm_hr)
    flood_factor = 0.62 if near_flood else 1.0
    raw_speed = (
        (base_free_flow_kmh / max(0.8, hour_multiplier))
        * weather_factor
        * flood_factor
        * speed_factor
    )
    eff_speed_kmh = round(max(8.0, raw_speed), 1)

    km_step = eff_speed_kmh * (delta_sim_min / 60.0)
    prog_step = km_step / max(1.0, route_dist_km)
    next_prog = ambulance.progress + prog_step
    if next_prog >= 0.98:
        next_prog = 0.08

    pos = interpolate_along_polyline(coords, next_prog)

    # Check if ambulance hits tunnel/underpass zone when enabled on route
    entered_tunnel = False
    if (
        route is not None
        and bool(route.get("hasUnderpassTunnelSegment", False))
        and 0.85 <= pos.progress <= 0.92
        and not ambulance.offline_mode
    ):
        ambulance.offline_mode = True
        ambulance.connectivity = "tunnel"
        ambulance.queued_sync_count += 1
        entered_tunnel = True

    ambulance.lat = pos.lat
    ambulance.lng = pos.lng
    ambulance.bearing = pos.bearing_deg
    ambulance.progress = pos.progress
    ambulance.speed_kmh = eff_speed_kmh
    ambulance.in_flood_zone = near_flood

    if ambulance.offline_mode:
        ambulance.extrapolated = True
    else:
        ambulance.extrapolated = False
        ambulance.last_seen_sim = sim_time_min

    return AmbulanceMoveResult(
        ambulance_id=ambulance.id,
        lat=pos.lat,
        lng=pos.lng,
        bearing=pos.bearing_deg,
        progress=pos.progress,
        speed_kmh=eff_speed_kmh,
        in_flood_zone=near_flood,
        extrapolated=ambulance.extrapolated,
        entered_tunnel=entered_tunnel,
    )
