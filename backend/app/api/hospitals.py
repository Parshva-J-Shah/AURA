from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request

from app.deps import get_container
from app.engine.confidence import compute_confidence
from app.engine.readiness import compute_p_ready, evaluate_hospital_twin
from app.engine.responsiveness import responsiveness_chip
from app.models.errors import AuraError
from app.models.schemas import ConditionType, HandshakeState, Provenance

router = APIRouter(prefix="/v1/hospitals", tags=["hospitals"])


@router.get("", summary="List hospitals with simulated capabilities & responsiveness")
async def list_hospitals(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    items = []
    for h in w.hospitals.values():
        items.append(
            {
                "id": h.id,
                "name": h.name,
                "short_label": h.short_label,
                "area": h.area,
                "zone": h.zone,
                "ward": h.ward,
                "lat": h.lat,
                "lng": h.lng,
                "type": h.type.value,
                "is_illustrative_scenario": h.is_illustrative_scenario,
                "feed_status": h.feed_status.value,
                "responsiveness": h.responsiveness,
                "responsiveness_stats": h.responsiveness_stats.model_dump(),
                "reliability_stats": h.reliability_stats.model_dump(),
                "geo_provenance": h.geo_provenance.value,
                "capability_provenance": h.capability_provenance.value,
            }
        )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "count": len(items),
        "hospitals": items,
    }


@router.get("/{hospital_id}", summary="Get hospital details, capabilities, and claims")
async def get_hospital(hospital_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    hosp = w.hospitals.get(hospital_id)
    if hosp is None:
        raise AuraError(status=404, title="Hospital not found", detail=hospital_id)

    try:
        hs_enum = HandshakeState(hosp.responsiveness.upper())
    except ValueError:
        hs_enum = HandshakeState.PENDING

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": hosp.capability_provenance.value,
        "hospital": hosp.model_dump(mode="json", by_alias=False),
        "responsiveness_chip": responsiveness_chip(hs_enum),
        "resource_confirmations": [
            rc.model_dump(mode="json")
            for (hid, _), rc in w.resource_confirmations.items()
            if hid == hospital_id
        ],
    }


@router.get("/{hospital_id}/twin", summary="Full Capability Twin evaluation & decay curve")
async def get_hospital_twin(
    hospital_id: str,
    request: Request,
    condition: ConditionType = Query(default=ConditionType.CARDIAC),
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    hosp = w.hospitals.get(hospital_id)
    if hosp is None:
        raise AuraError(status=404, title="Hospital not found", detail=hospital_id)

    now = w.clock.now_min()
    ev = evaluate_hospital_twin(
        hosp,
        condition,
        now,
        w.city_pack,
        tau_override_min=w.assumptions.tau_minutes,
    )

    decay_curve = []
    for cl in hosp.claims:
        points = []
        for age_step in (0, 5, 10, 20, 30, 45, 60):
            conf = compute_confidence(
                cl.reliability,
                float(age_step),
                w.assumptions.tau_minutes,
                source=cl.source,
            )
            p_dec = compute_p_ready(conf.rounded, cl.value, cl.p_prior)
            points.append(
                {
                    "age_min": age_step,
                    "confidence": conf.as_float,
                    "p_ready": float(p_dec),
                }
            )
        decay_curve.append({"resource": cl.resource.value, "points": points})

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": now,
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.DERIVED.value,
        "hospital_id": hospital_id,
        "condition": condition.value,
        "readiness_score": ev.readiness_score,
        "p_ready": ev.p_ready,
        "confidence": ev.confidence,
        "confidence_band": ev.confidence_band,
        "age_label": ev.age_label,
        "eligible": ev.eligible,
        "rejection_reasons": list(ev.rejection_reasons),
        "operational_note": "Operational ranking score, not a clinical probability.",
        "responsiveness_separate": {
            "state": hosp.responsiveness,
            "score": hosp.responsiveness_stats.score,
            "enters_p_ready": False,
        },
        "checklist": [
            {
                "resource": item.resource,
                "capable": item.capable,
                "confirmed_available": item.confirmed_available,
                "confidence": item.confidence,
                "confidence_band": item.confidence_band,
                "readiness_score": item.readiness_score,
                "age_min": item.age_min,
                "source_label": item.source_label,
            }
            for item in ev.resource_checklist
        ],
        "decay_curves": decay_curve,
    }
