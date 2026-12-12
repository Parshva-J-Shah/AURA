from __future__ import annotations

from dataclasses import dataclass

from app.engine.congestion import haversine_km
from app.models.schemas import HospitalModel
from app.routing.junctions import RouteJunction


@dataclass(frozen=True)
class JunctionPnrEvaluation:
    junction_name: str
    lat: float
    lng: float
    progress: float
    eta_to_primary_min: float
    eta_to_backup_min: float
    slack_min: float
    within_threshold: bool


@dataclass(frozen=True)
class PnrPlan:
    pnr_junction: JunctionPnrEvaluation | None
    all_junctions: tuple[JunctionPnrEvaluation, ...]
    approaching_within_60s: bool
    theta_min: float


def compute_pnr_plan(
    *,
    junctions: list[RouteJunction] | tuple[RouteJunction, ...],
    ambulance_progress: float,
    primary_hospital: HospitalModel,
    backup_hospital: HospitalModel,
    effective_speed_kmh: float = 22.0,
    theta_min: float = 3.0,
) -> PnrPlan:
    """Compute S(n) = ETA(n->backup) - ETA(n->primary); find last junction with S(n) <= theta."""
    speed = max(8.0, effective_speed_kmh)
    evals: list[JunctionPnrEvaluation] = []
    for j in junctions:
        d_prim_km = max(
            0.3, haversine_km(j.lat, j.lng, primary_hospital.lat, primary_hospital.lng) * 1.25
        )
        d_bkp_km = max(
            0.3, haversine_km(j.lat, j.lng, backup_hospital.lat, backup_hospital.lng) * 1.25
        )
        eta_p = round((d_prim_km / speed) * 60.0, 1)
        eta_b = round((d_bkp_km / speed) * 60.0, 1)
        slack = round(eta_b - eta_p, 1)
        evals.append(
            JunctionPnrEvaluation(
                junction_name=j.name,
                lat=j.lat,
                lng=j.lng,
                progress=j.progress,
                eta_to_primary_min=eta_p,
                eta_to_backup_min=eta_b,
                slack_min=slack,
                within_threshold=slack <= theta_min,
            )
        )

    qualifying = [ev for ev in evals if ev.within_threshold]
    pnr = qualifying[-1] if qualifying else (evals[0] if evals else None)
    approaching = False
    if pnr is not None:
        # Approaching within 60s (~progress diff <= 0.08 ahead)
        delta_prog = pnr.progress - ambulance_progress
        approaching = 0.0 <= delta_prog <= 0.08

    return PnrPlan(
        pnr_junction=pnr,
        all_junctions=tuple(evals),
        approaching_within_60s=approaching,
        theta_min=theta_min,
    )
