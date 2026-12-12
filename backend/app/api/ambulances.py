from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Body, Request
from pydantic import BaseModel, Field

from app.deps import get_container
from app.models.errors import AuraError
from app.models.events import DomainEventType
from app.models.schemas import Provenance, Role

router = APIRouter(prefix="/v1/ambulances", tags=["ambulances"])


class PositionUpdateRequest(BaseModel):
    lat: float = Field(ge=18.0, le=20.0)
    lng: float = Field(ge=72.0, le=74.0)
    bearing: float = Field(default=0.0, ge=0.0, le=360.0)
    speed_kmh: float = Field(default=24.0, ge=0.0, le=120.0)
    progress: float | None = Field(default=None, ge=0.0, le=1.0)


class AmbulanceOfflineRequest(BaseModel):
    offline: bool | None = None
    mode: Literal["offline", "tunnel"] | None = None


@router.get("", summary="List active and idle ambulances with connectivity status")
async def list_ambulances(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    items = [a.model_dump(mode="json", by_alias=False) for a in w.ambulances.values()]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "count": len(items),
        "ambulances": items,
    }


@router.post(
    "/{ambulance_id}/position",
    summary="Update crew GPS position (non-blocking; handles offline reconnection)",
)
async def update_ambulance_position(
    ambulance_id: str, body: PositionUpdateRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    amb = w.ambulances.get(ambulance_id)
    if amb is None:
        raise AuraError(status=404, title="Ambulance not found", detail=ambulance_id)

    was_offline = amb.offline_mode
    amb.lat = body.lat
    amb.lng = body.lng
    amb.bearing = body.bearing
    amb.speed_kmh = body.speed_kmh
    if body.progress is not None:
        amb.progress = body.progress
    amb.last_seen_sim = w.clock.now_min()
    amb.extrapolated = False

    if was_offline:
        amb.offline_mode = False
        amb.connectivity = "online"
        synced_n = amb.queued_sync_count
        amb.queued_sync_count = 0
        await w.emit(
            event_type=DomainEventType.AMBULANCE_RECONNECTED.value,
            actor_role=Role.CREW,
            case_id=amb.case_id,
            payload={"ambulance_id": amb.id, "flushed_updates": synced_n},
        )

    await w.emit(
        event_type=DomainEventType.AMBULANCE_POSITION.value,
        actor_role=Role.CREW,
        case_id=amb.case_id,
        payload={
            "ambulance_id": amb.id,
            "lat": amb.lat,
            "lng": amb.lng,
            "bearing": amb.bearing,
            "speed_kmh": amb.speed_kmh,
            "extrapolated": amb.extrapolated,
        },
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "ambulance": amb.model_dump(mode="json", by_alias=False),
    }


@router.post(
    "/{ambulance_id}/offline",
    summary="Set or toggle tunnel connectivity loss idempotently",
)
async def toggle_ambulance_offline(
    ambulance_id: str,
    request: Request,
    body: AmbulanceOfflineRequest | None = Body(default=None),
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    amb = w.ambulances.get(ambulance_id)
    if amb is None:
        raise AuraError(status=404, title="Ambulance not found", detail=ambulance_id)

    desired = (
        (not amb.offline_mode)
        if (body is None or body.offline is None)
        else bool(body.offline)
    )
    if amb.offline_mode == desired:
        return {
            "request_id": getattr(request.state, "request_id", None),
            "sim_ts": w.clock.now_min(),
            "provenance": Provenance.SIMULATED.value,
            "ambulance": amb.model_dump(mode="json", by_alias=False),
        }

    amb.offline_mode = desired
    if amb.offline_mode:
        amb.connectivity = body.mode if (body and body.mode) else "tunnel"
        amb.extrapolated = True
        amb.queued_sync_count += 3
        w.sms_outbox.append(
            {
                "ambulance_id": amb.id,
                "case_id": amb.case_id,
                "sim_ts": w.clock.now_min(),
                "message": (
                    f"[SIM SMS FALLBACK] {amb.callsign} offline in tunnel; cached route retained."
                ),
                "provenance": "simulated",
            }
        )
        ev_type = DomainEventType.AMBULANCE_OFFLINE.value
    else:
        amb.connectivity = "online"
        amb.extrapolated = False
        amb.queued_sync_count = 0
        ev_type = DomainEventType.AMBULANCE_RECONNECTED.value

    await w.emit(
        event_type=ev_type,
        actor_role=Role.CREW,
        case_id=amb.case_id,
        payload={
            "ambulance_id": amb.id,
            "offline": amb.offline_mode,
            "extrapolated": amb.extrapolated,
        },
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "ambulance": amb.model_dump(mode="json", by_alias=False),
    }


@router.get("/{ambulance_id}/route", summary="Active corridor route, junctions & ETA range")
async def get_ambulance_route(ambulance_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    amb = w.ambulances.get(ambulance_id)
    if amb is None:
        raise AuraError(status=404, title="Ambulance not found", detail=ambulance_id)

    case = w.cases.get(amb.case_id) if amb.case_id else None
    dest_id = (case.primary_hospital_id if case else None) or "hosp-b"
    dest_hosp = w.hospitals.get(dest_id) or next(iter(w.hospitals.values()))
    origin_area = case.location_name if case else "Ghatkopar East"
    o_lat = case.lat if case else amb.lat
    o_lng = case.lng if case else amb.lng

    route_res = await container.routing_provider.get_route(
        origin_area=origin_area,
        origin_lat=o_lat,
        origin_lng=o_lng,
        hospital_id=dest_hosp.id,
        dest_lat=dest_hosp.lat,
        dest_lng=dest_hosp.lng,
    )
    container.osrm_degraded = container.routing_provider.osrm_degraded

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": route_res.degraded or container.event_store.db_degraded,
        "provenance": Provenance.DERIVED.value,
        "ambulance_id": amb.id,
        "hospital_id": dest_hosp.id,
        "provider": route_res.provider_name,
        "route_key": route_res.route_key,
        "distance_km": route_res.distance_km,
        "free_flow_duration_min": route_res.free_flow_duration_min,
        "extrapolated": amb.extrapolated,
        "passes_through_flood_ids": list(route_res.passes_through_flood_ids),
        "junctions": [
            {"name": j.name, "lat": j.lat, "lng": j.lng, "progress": j.progress}
            for j in route_res.junctions
        ],
        "coordinates": [list(pt) for pt in route_res.coordinates],
    }
