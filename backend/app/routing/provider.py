from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from app.routing.bundled import BundledRouteCatalog
from app.routing.fallback import compute_fallback_route
from app.routing.junctions import RouteJunction
from app.routing.osrm import OsrmClient


@dataclass(frozen=True)
class RoutingResult:
    route_key: str
    coordinates: tuple[tuple[float, float], ...]
    distance_km: float
    free_flow_duration_min: float
    passes_through_flood_ids: tuple[str, ...]
    has_underpass_tunnel: bool
    junctions: tuple[RouteJunction, ...]
    provider_name: Literal["osrm", "bundled", "degraded_fallback"]
    degraded: bool


class ChainedRoutingProvider:
    """Tries 1) OSRM -> 2) Bundled corridor snapshot -> 3) Great-circle fallback."""

    def __init__(self, *, osrm_url: str = "", data_dir: Path | None = None) -> None:
        self.osrm = OsrmClient(osrm_url)
        self.bundled = BundledRouteCatalog(data_dir)
        self.osrm_degraded: bool = not bool(osrm_url)

    async def get_route(
        self,
        *,
        origin_area: str,
        origin_lat: float,
        origin_lng: float,
        hospital_id: str,
        dest_lat: float,
        dest_lng: float,
        force_fallback: bool = False,
    ) -> RoutingResult:
        route_key = f"{origin_area.strip().split(' ')[0].lower()}->{hospital_id}"

        if self.osrm.enabled and not force_fallback:
            osrm_res: dict[str, Any] | None = await self.osrm.route(
                origin_lat=origin_lat,
                origin_lng=origin_lng,
                dest_lat=dest_lat,
                dest_lng=dest_lng,
            )
            if osrm_res is not None:
                self.osrm_degraded = False
                coords: tuple[tuple[float, float], ...] = tuple(osrm_res["coordinates"])
                juncs: tuple[RouteJunction, ...] = tuple(osrm_res["junctions"])
                return RoutingResult(
                    route_key=route_key,
                    coordinates=coords,
                    distance_km=float(osrm_res["distance_km"]),
                    free_flow_duration_min=float(osrm_res["free_flow_duration_min"]),
                    passes_through_flood_ids=(),
                    has_underpass_tunnel=False,
                    junctions=juncs,
                    provider_name="osrm",
                    degraded=False,
                )
            self.osrm_degraded = True

        bundled = self.bundled.get_route(origin_area, hospital_id) if not force_fallback else None
        if bundled is not None:
            coords_b = tuple((float(p[0]), float(p[1])) for p in bundled["coordinates"])
            juncs_b = tuple(self.bundled.extract_junctions(bundled))
            dist_km = float(bundled["distanceKm"])
            return RoutingResult(
                route_key=str(bundled["id"]),
                coordinates=coords_b,
                distance_km=dist_km,
                free_flow_duration_min=round((dist_km / 38.0) * 60.0, 1),
                passes_through_flood_ids=tuple(bundled.get("passesThroughFloodIds", [])),
                has_underpass_tunnel=bool(bundled.get("hasUnderpassTunnelSegment", False)),
                junctions=juncs_b,
                provider_name="bundled",
                degraded=bool(self.osrm.enabled),
            )

        fb = compute_fallback_route(
            origin_lat=origin_lat,
            origin_lng=origin_lng,
            dest_lat=dest_lat,
            dest_lng=dest_lng,
        )
        return RoutingResult(
            route_key=route_key,
            coordinates=tuple(fb["coordinates"]),  # type: ignore[arg-type]
            distance_km=float(fb["distance_km"]),  # type: ignore[arg-type]
            free_flow_duration_min=float(fb["free_flow_duration_min"]),  # type: ignore[arg-type]
            passes_through_flood_ids=(),
            has_underpass_tunnel=False,
            junctions=tuple(fb["junctions"]),  # type: ignore[arg-type]
            provider_name="degraded_fallback",
            degraded=True,
        )
