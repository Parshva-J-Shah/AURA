from __future__ import annotations

import time
from typing import Any, Literal

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, Field

from app.api.meta import DECISION_LATENCY_MS
from app.deps import get_container
from app.models.events import DomainEventType
from app.models.schemas import (
    ConditionType,
    Provenance,
    ResourceKey,
    Role,
    normalize_resource_key,
)

router = APIRouter(prefix="/v1/cases", tags=["cases"])


class CreateCaseRequest(BaseModel):
    condition: ConditionType
    location_name: str = Field(min_length=2, max_length=160)
    lat: float = Field(ge=18.0, le=20.0)
    lng: float = Field(ge=72.0, le=74.0)
    severity: Literal["critical", "urgent"] = "critical"
    age_band: str = "45-54 yrs"


class OverrideCaseRequest(BaseModel):
    hospital_id: str
    reason: str = Field(default="Crew/dispatcher clinical override", min_length=2, max_length=200)


class DivertCaseRequest(BaseModel):
    reason: str = Field(default="Twin-Lock backup diversion", min_length=2, max_length=200)


class ArriveCaseRequest(BaseModel):
    resource: str | None = None
    was_available_as_expected: bool = True
    close_case: bool = True


class CancelCaseRequest(BaseModel):
    reason: str = "Cancelled by dispatcher"


class DisclosureTierRequest(BaseModel):
    tier: Literal[1, 2, 3]


@router.post("", summary="Create new emergency case, filter, rank, alert, and acquire holds")
async def create_case_endpoint(
    body: CreateCaseRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world

    hit, _, cached = w.check_idempotency(idempotency_key, "POST:/v1/cases", body.model_dump())
    if hit and cached is not None:
        return cached

    t0 = time.perf_counter()
    res = await w.create_case(
        condition=body.condition,
        location_name=body.location_name,
        lat=body.lat,
        lng=body.lng,
        severity=body.severity,
        age_band=body.age_band,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    DECISION_LATENCY_MS.observe(elapsed_ms)
    container.decision_latencies_ms.append(elapsed_ms)

    response = {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded or container.osrm_degraded,
        "provenance": Provenance.SIMULATED.value,
        "decision_latency_ms": round(elapsed_ms, 2),
        "cause_id": res["cause_id"],
        "case": res["case"].model_dump(mode="json", by_alias=False),
        "explain": res["explain"].model_dump(mode="json"),
    }
    w.save_idempotency(idempotency_key, "POST:/v1/cases", 200, response)
    return response


@router.get("", summary="List active and closed emergency cases")
async def list_cases(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    items = [c.model_dump(mode="json", by_alias=False) for c in w.cases.values()]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "count": len(items),
        "cases": items,
    }


@router.get("/{case_id}", summary="Get case details, assigned hospitals, and handshakes")
async def get_case(case_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    bundle, trace = w.evaluate_case(case_id)
    case = w.cases[case_id]
    case_hs = [
        hs.model_dump(mode="json") for (cid, _), hs in w.handshakes.items() if cid == case_id
    ]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "case": case.model_dump(mode="json", by_alias=False),
        "handshakes": case_hs,
        "recommended_hospital_id": trace.recommended_hospital_id,
        "margin_to_next_best_min": bundle.margin_to_next_best_min,
    }


@router.post("/{case_id}/recommend", summary="Run Expected-Delay Router and return ranking + trace")
async def recommend_case(case_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    t0 = time.perf_counter()
    bundle, trace = w.evaluate_case(case_id)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    DECISION_LATENCY_MS.observe(elapsed_ms)
    container.decision_latencies_ms.append(elapsed_ms)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded or container.osrm_degraded,
        "provenance": Provenance.DERIVED.value,
        "ranked": [
            {
                "rank": r.rank,
                "distance_rank": r.distance_rank,
                "hospital_id": r.hospital.id,
                "short_label": r.hospital.short_label,
                "eligible": r.evaluation.eligible,
                "readiness_score": r.evaluation.readiness_score,
                "p_ready": r.evaluation.p_ready,
                "confidence": r.evaluation.confidence,
                "confidence_band": r.evaluation.confidence_band,
                "age_label": r.evaluation.age_label,
                "responsiveness": r.evaluation.responsiveness_state,
                "eta_range_min": [r.eta.range_low_min, r.eta.range_high_min],
                "eta_mid_min": r.eta.mid_min,
                "expected_time_min": r.expected_time_min,
            }
            for r in bundle.ranked
        ],
        "explain": trace.model_dump(mode="json"),
    }


@router.get("/{case_id}/explain", summary="Explain panel math trace and alternative comparison")
async def explain_case(case_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    _, trace = w.evaluate_case(case_id)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.DERIVED.value,
        "explain": trace.model_dump(mode="json"),
    }


@router.post("/{case_id}/confirm", summary="Crew one-tap Go confirmation (never blocks)")
async def confirm_case_crew(case_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    case = await w.crew_confirm(case_id)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "decision_support_note": "Decision support. Crew judgement is final.",
        "case": case.model_dump(mode="json", by_alias=False),
    }


@router.post("/{case_id}/override", summary="Crew/dispatcher hospital override (always allowed)")
async def override_case_hospital(
    case_id: str, body: OverrideCaseRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res = await w.crew_override(case_id, body.hospital_id, body.reason, actor=Role.CREW)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "cause_id": res["cause_id"],
        "case": res["case"].model_dump(mode="json", by_alias=False),
        "hold": res["hold"].model_dump(mode="json", by_alias=False),
    }


@router.post("/{case_id}/divert", summary="Divert en-route case to pre-alerted backup hospital")
async def divert_case_endpoint(
    case_id: str, body: DivertCaseRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res = await w.crew_divert(case_id, body.reason)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "cause_id": res["cause_id"],
        "diverted_to": res["diverted_to"],
        "case": res["case"].model_dump(mode="json", by_alias=False),
    }


@router.post(
    "/{case_id}/arrive",
    summary="Crew arrival feedback updating reliability and releasing holds",
)
async def arrive_case_endpoint(
    case_id: str, body: ArriveCaseRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res_key: ResourceKey | None = normalize_resource_key(body.resource) if body.resource else None
    res = await w.crew_arrive(
        case_id,
        resource=res_key,
        was_available_as_expected=body.was_available_as_expected,
        close_case=body.close_case,
    )
    rel = res["reliability"]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "case": res["case"].model_dump(mode="json", by_alias=False),
        "reliability_update": (
            {
                "r_previous": rel.r_previous,
                "r_updated": rel.r_updated,
                "confirmed_n": rel.confirmed_n,
                "contradicted_n": rel.contradicted_n,
                "trust_score": rel.trust_score,
                "method": rel.method,
            }
            if rel is not None
            else None
        ),
    }


@router.post("/{case_id}/cancel", summary="Cancel case and release active holds")
async def cancel_case_endpoint(
    case_id: str, body: CancelCaseRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    case = await w.cancel_case(case_id, body.reason)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "case": case.model_dump(mode="json", by_alias=False),
    }


@router.post(
    "/{case_id}/green-corridor",
    summary="Advisory green corridor request (we request, never control signals)",
)
async def green_corridor_request(case_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    case = w.cases.get(case_id)
    if case is None:
        from app.models.errors import AuraError

        raise AuraError(status=404, title="Case not found", detail=case_id)
    case.green_corridor_status = (
        "requested" if case.green_corridor_status == "none" else "acknowledged"
    )
    await w.emit(
        event_type=DomainEventType.CASE_STATE_CHANGED.value,
        actor_role=Role.DISPATCHER,
        case_id=case_id,
        payload={
            "greenCorridorStatus": case.green_corridor_status,
            "note": "Advisory request only; traffic police retain signal control.",
        },
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "green_corridor_status": case.green_corridor_status,
        "advisory_only": True,
    }


@router.post(
    "/{case_id}/disclosure",
    summary="Advance privacy disclosure tier server-side and emit disclosure.unlocked",
)
async def advance_disclosure_endpoint(
    case_id: str, body: DisclosureTierRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    case = w.cases.get(case_id)
    if case is None:
        from app.models.errors import AuraError

        raise AuraError(
            status=404,
            title="Case not found",
            detail=case_id,
            reason_code="CASE_NOT_FOUND",
            reason_params={"case_id": case_id},
        )
    case.disclosure_tier = max(case.disclosure_tier, body.tier)
    await w.emit(
        event_type=DomainEventType.DISCLOSURE_UNLOCKED.value,
        actor_role=Role.HOSPITAL,
        case_id=case_id,
        payload={
            "tier": case.disclosure_tier,
            "disclosure_tier": case.disclosure_tier,
            "note": f"Tier {case.disclosure_tier} clinical context unlocked",
        },
        provenance=Provenance.DERIVED,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.DERIVED.value,
        "case_id": case_id,
        "disclosure_tier": case.disclosure_tier,
    }
