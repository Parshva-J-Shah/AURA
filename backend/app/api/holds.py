from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.deps import get_container
from app.models.errors import AuraError
from app.models.events import DomainEventType
from app.models.schemas import Provenance, Role, SoftHoldStatus, normalize_resource_key

router = APIRouter(prefix="/v1/holds", tags=["holds"])


class AcquireHoldRequest(BaseModel):
    case_id: str
    hospital_id: str
    ambulance_id: str = "amb-108-01"
    resource: str = "cathLab"
    duration_min: float = Field(default=10.0, ge=1.0, le=60.0)
    override: bool = False
    override_reason: str | None = None


@router.get("", summary="List active, expired, released, and conflict soft-holds")
async def list_holds(
    request: Request, hospital_id: str | None = Query(default=None)
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    items = [
        h.model_dump(mode="json", by_alias=False)
        for h in w.holds
        if hospital_id is None or h.hospital_id == hospital_id
    ]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "count": len(items),
        "holds": items,
    }


@router.post("", summary="Atomically acquire soft-hold or return 409 CONFLICT with alternatives")
async def create_hold(
    body: AcquireHoldRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> Any:
    container = get_container(request)
    w = container.world

    hit, cached_status, cached_body = w.check_idempotency(
        idempotency_key, "POST:/v1/holds", body.model_dump()
    )
    if hit and cached_body is not None:
        return JSONResponse(status_code=cached_status, content=cached_body)

    res_key = normalize_resource_key(body.resource)
    res = await w.acquire_soft_hold(
        hospital_id=body.hospital_id,
        case_id=body.case_id,
        ambulance_id=body.ambulance_id,
        resource=res_key,
        duration_min=body.duration_min,
        override=body.override,
        override_reason=body.override_reason,
    )

    if res.get("conflict"):
        # Compute next_best eligible alternatives cleanly from engine
        alternatives: list[dict[str, Any]] = []
        if body.case_id in w.cases:
            bundle, _ = w.evaluate_case(body.case_id)
            alternatives = [
                {
                    "hospital_id": r.hospital.id,
                    "short_label": r.hospital.short_label,
                    "expected_time_min": r.expected_time_min,
                    "available_slots": r.slot.available,
                }
                for r in bundle.ranked
                if r.hospital.id != body.hospital_id and r.slot.available > 0
            ]
        else:
            for h in w.hospitals.values():
                if h.id != body.hospital_id:
                    alternatives.append({"hospital_id": h.id, "short_label": h.short_label})

        conflict_payload = {
            "request_id": getattr(request.state, "request_id", None),
            "sim_ts": w.clock.now_min(),
            "provenance": Provenance.DERIVED.value,
            "reason_code": "HOLD_SLOT_CONFLICT",
            "reason_params": {"hospital": body.hospital_id, "resource": res_key.value},
            "reason": (
                f"Slot conflict: {body.hospital_id} has 0 free {res_key.value} slots remaining."
            ),
            "next_best": alternatives,
            "override_allowed": True,
            "hold": res["hold"].model_dump(mode="json", by_alias=False),
        }
        w.save_idempotency(idempotency_key, "POST:/v1/holds", 409, conflict_payload)
        return JSONResponse(status_code=409, content=conflict_payload)

    ok_payload = {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "acquired": True,
        "override": body.override,
        "hold": res["hold"].model_dump(mode="json", by_alias=False),
    }
    w.save_idempotency(idempotency_key, "POST:/v1/holds", 200, ok_payload)
    return ok_payload


@router.delete("/{hold_id}", summary="Release an active soft-hold explicitly")
async def release_hold(hold_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    target = next((h for h in w.holds if h.id == hold_id), None)
    if target is None:
        raise AuraError(status=404, title="Soft-hold not found", detail=hold_id)
    target.status = SoftHoldStatus.RELEASED
    target.released_reason = "explicit_delete"
    await w.emit(
        event_type=DomainEventType.HOLD_RELEASED.value,
        actor_role=Role.DISPATCHER,
        case_id=target.case_id,
        payload={
            "hold_id": hold_id,
            "hospital_id": target.hospital_id,
            "reason": "explicit_delete",
        },
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "hold": target.model_dump(mode="json", by_alias=False),
    }
