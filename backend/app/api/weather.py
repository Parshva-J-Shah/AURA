from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.deps import get_container
from app.engine.weather import apply_weather_to_flood_spots
from app.models.events import DomainEventType
from app.models.schemas import CaseState, Provenance, Role, WeatherMode, normalize_weather_mode

router = APIRouter(prefix="/v1/weather", tags=["weather"])


class WeatherUpdateRequest(BaseModel):
    weather_mode: WeatherMode | str
    rainfall_mm_hr: float = Field(default=0.0, ge=0.0, le=200.0)
    flood_spot_ids: list[str] | None = None


@router.get("", summary="Current simulated weather state and BMC flood spots")
async def get_weather(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.ASSUMPTION.value,
        "weather_mode": w.weather_mode.value,
        "rainfall_mm_hr": w.rainfall_mm_hr,
        "flood_spots": [f.model_dump(mode="json", by_alias=False) for f in w.flood_spots.values()],
    }


@router.put("", summary="Set simulated weather mode / rainfall and emit flood/ETA cascade")
async def update_weather(body: WeatherUpdateRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    mode = normalize_weather_mode(body.weather_mode)
    cause_id = w.next_seq_id("cause")

    w.weather_mode = mode
    w.rainfall_mm_hr = body.rainfall_mm_hr
    eff = apply_weather_to_flood_spots(
        weather_mode=mode,
        rainfall_mm_hr=body.rainfall_mm_hr,
        flood_spots=w.flood_spots,
        explicit_flood_ids=body.flood_spot_ids,
    )

    await w.emit(
        event_type=DomainEventType.WEATHER_CHANGED.value,
        actor_role=Role.DISPATCHER,
        cause_id=cause_id,
        payload={
            "weather_mode": mode.value,
            "rainfall_mm_hr": body.rainfall_mm_hr,
            "note": eff.speed_note,
        },
        provenance=Provenance.ASSUMPTION,
    )

    for fid in eff.activated_flood_ids:
        spot = w.flood_spots[fid]
        await w.emit(
            event_type=DomainEventType.FLOOD_ZONE_ACTIVATED.value,
            actor_role=Role.ADMIN,
            cause_id=cause_id,
            payload={"flood_spot_id": fid, "name": spot.name, "penalty_min": spot.sim_penalty_min},
            provenance=Provenance.SIMULATED,
        )

    # Re-evaluate active cases along impacted corridors and emit ordered cascade
    for c in w.cases.values():
        if c.state in (CaseState.CLOSED, CaseState.CANCELLED):
            continue
        bundle, _ = w.evaluate_case(c.id)
        if not bundle.ranked:
            continue
        top = bundle.ranked[0]
        await w.emit(
            event_type=DomainEventType.ETA_WIDENED.value,
            actor_role=Role.ADMIN,
            case_id=c.id,
            cause_id=cause_id,
            payload={
                "hospital_id": top.hospital.id,
                "eta_range_min": [top.eta.range_low_min, top.eta.range_high_min],
                "flood_delay_min": top.eta.flood_delay_min,
            },
            provenance=Provenance.DERIVED,
        )
        c.pnr_margin_min = bundle.margin_to_next_best_min
        if bundle.margin_to_next_best_min <= w.assumptions.pnr_threshold_min:
            c.pnr_triggered = True
            await w.emit(
                event_type=DomainEventType.PNR_APPROACHING.value,
                actor_role=Role.ADMIN,
                case_id=c.id,
                cause_id=cause_id,
                payload={
                    "junctionName": c.pnr_junction_name,
                    "marginMin": bundle.margin_to_next_best_min,
                    "backupHospitalId": c.backup_hospital_id,
                },
                provenance=Provenance.DERIVED,
            )

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.ASSUMPTION.value,
        "cause_id": cause_id,
        "weather_mode": w.weather_mode.value,
        "rainfall_mm_hr": w.rainfall_mm_hr,
        "activated_flood_ids": list(eff.activated_flood_ids),
        "cleared_flood_ids": list(eff.cleared_flood_ids),
    }
