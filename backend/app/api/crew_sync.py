from __future__ import annotations

import hashlib
import json
from typing import Any, Literal

from fastapi import APIRouter, Header, Request, Response
from pydantic import BaseModel, Field

from app.deps import get_container
from app.models.events import DomainEventType
from app.models.schemas import Provenance, Role, normalize_resource_key

router = APIRouter(prefix="/v1/crew", tags=["crew_sync"])


class CrewQueuedEvent(BaseModel):
    client_ts: float
    client_seq: int = Field(ge=0)
    idempotency_key: str = Field(min_length=1, max_length=128)
    event_type: Literal["position", "arrival_report", "hold_request", "handshake_override"]
    case_id: str | None = None
    ambulance_id: str = "amb-108-01"
    payload: dict[str, Any] = Field(default_factory=dict)


class CrewSyncRequest(BaseModel):
    ambulance_id: str = "amb-108-01"
    events: list[CrewQueuedEvent] = Field(default_factory=list)


@router.get("/bundle", summary="Offline PWA bundle with hospitals, routes, thresholds & ETag")
async def get_crew_bundle(
    request: Request,
    if_none_match: str | None = Header(default=None, alias="If-None-Match"),
) -> Any:
    container = get_container(request)
    w = container.world
    bundle_body = {
        "city_id": w.city_pack.city_id,
        "generated_at_sim": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "thresholds": {
            "pnr_threshold_min": w.assumptions.pnr_threshold_min,
            "tau_minutes": w.assumptions.tau_minutes,
        },
        "capability_matrix": {
            k: v.model_dump(mode="json") for k, v in w.city_pack.capability_matrix.items()
        },
        "hospitals": [
            {
                "id": h.id,
                "short_label": h.short_label,
                "area": h.area,
                "lat": h.lat,
                "lng": h.lng,
                "capabilities": h.capabilities,
            }
            for h in w.hospitals.values()
        ],
        "routes": container.route_catalog.all_routes(),
        "flood_spots": [f.model_dump(mode="json", by_alias=False) for f in w.flood_spots.values()],
    }
    digest = hashlib.sha256(
        json.dumps(bundle_body, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()[:16]
    etag = f'W/"{digest}"'
    if if_none_match == etag:
        return Response(status_code=304, headers={"ETag": etag})

    return Response(
        content=json.dumps(
            {
                "request_id": getattr(request.state, "request_id", None),
                "sim_ts": w.clock.now_min(),
                **bundle_body,
            }
        ),
        media_type="application/json",
        headers={"ETag": etag, "Cache-Control": "public, max-age=300"},
    )


@router.post("/sync", summary="Store-and-forward batched offline crew event sync")
async def post_crew_sync(body: CrewSyncRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    ordered = sorted(body.events, key=lambda e: (e.client_seq, e.client_ts))

    results: list[dict[str, Any]] = []
    for ev in ordered:
        hit, _, cached = w.check_idempotency(
            ev.idempotency_key, "POST:/v1/crew/sync:item", ev.model_dump()
        )
        if hit and cached is not None:
            results.append({**cached, "idempotency_key": ev.idempotency_key, "status": "deduped"})
            continue

        item_res: dict[str, Any]
        if ev.event_type in ("hold_request", "handshake_override"):
            # Server state is authoritative for holds & handshakes
            item_res = {
                "status": "rejected_server_authoritative",
                "reason": f"Server state is authoritative for {ev.event_type}.",
            }
        elif ev.event_type == "position":
            amb = w.ambulances.get(ev.ambulance_id)
            if amb is not None:
                amb.lat = float(ev.payload.get("lat", amb.lat))
                amb.lng = float(ev.payload.get("lng", amb.lng))
                amb.offline_mode = False
                amb.connectivity = "online"
                amb.extrapolated = False
                amb.queued_sync_count = 0
                amb.last_seen_sim = ev.client_ts
            await w.emit(
                event_type=DomainEventType.AMBULANCE_RECONNECTED.value,
                actor_role=Role.CREW,
                case_id=ev.case_id,
                payload={"ambulance_id": ev.ambulance_id, "client_ts": ev.client_ts},
            )
            item_res = {"status": "accepted", "preserved_client_ts": ev.client_ts}
        else:
            # arrival_report
            res_raw = ev.payload.get("resource")
            res_key = normalize_resource_key(str(res_raw)) if res_raw else None
            ok = bool(ev.payload.get("was_available_as_expected", True))
            if ev.case_id and ev.case_id in w.cases:
                await w.crew_arrive(
                    ev.case_id,
                    resource=res_key,
                    was_available_as_expected=ok,
                    close_case=bool(ev.payload.get("close_case", False)),
                )
            item_res = {"status": "accepted", "preserved_client_ts": ev.client_ts}

        w.save_idempotency(ev.idempotency_key, "POST:/v1/crew/sync:item", 200, item_res)
        results.append({"idempotency_key": ev.idempotency_key, **item_res})

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "synced_count": len(results),
        "results": results,
        "syncable_state": w.build_frontend_syncable_state(["crew_sync"]),
    }


@router.get("/outbox", summary="Inspect simulated SMS fallback gateway outbox (SIM)")
async def get_sms_outbox(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "note": "Simulated SMS fallback gateway outbox only. No real SMS sent.",
        "count": len(w.sms_outbox),
        "messages": list(w.sms_outbox),
    }
