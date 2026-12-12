from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.deps import get_container
from app.models.schemas import Provenance, Role, normalize_resource_key

router = APIRouter(prefix="/v1/hospitals", tags=["resources"])


class ResourceToggleRequest(BaseModel):
    resource: str
    available: bool = True
    reliability: float | None = Field(default=None, ge=0.1, le=0.99)
    p_prior: float = Field(default=0.6, ge=0.0, le=1.0)


@router.post(
    "/{hospital_id}/resources/confirm",
    summary="Hospital confirms resource readiness (raises p_ready)",
)
async def confirm_resource(
    hospital_id: str, body: ResourceToggleRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res_key = normalize_resource_key(body.resource)
    out = await w.set_resource_confirmation(
        hospital_id=hospital_id,
        resource=res_key,
        available=body.available,
        role=Role.HOSPITAL,
        reliability=body.reliability,
        p_prior=body.p_prior,
    )
    ev = out["evaluation"]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "cause_id": out["cause_id"],
        "confirmation": out["confirmation"].model_dump(mode="json"),
        "updated_readiness_score": ev.readiness_score if ev else None,
        "updated_p_ready": ev.p_ready if ev else None,
    }


@router.post(
    "/{hospital_id}/resources/contradict",
    summary="Report resource unavailable / contradicted (drops p_ready & triggers rerank)",
)
async def contradict_resource(
    hospital_id: str, body: ResourceToggleRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res_key = normalize_resource_key(body.resource)
    out = await w.set_resource_confirmation(
        hospital_id=hospital_id,
        resource=res_key,
        available=False,
        role=Role.CREW,
        reliability=body.reliability or 0.95,
        p_prior=body.p_prior,
    )
    ev = out["evaluation"]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "cause_id": out["cause_id"],
        "confirmation": out["confirmation"].model_dump(mode="json"),
        "updated_readiness_score": ev.readiness_score if ev else None,
        "updated_p_ready": ev.p_ready if ev else None,
    }
