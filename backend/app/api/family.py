from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from app.deps import get_container
from app.models.errors import AuraError
from app.models.schemas import Provenance
from app.privacy.redaction import redact_payload_for_role
from app.privacy.tokens import verify_family_track_token

router = APIRouter(prefix="/v1/track", tags=["family"])


@router.get("/{token}", summary="Family tracking view (destination + ETA ONLY, zero medical data)")
async def track_family_link(token: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world

    case = next((c for c in w.cases.values() if c.token_id == token), None)
    if case is None:
        # Also allow signed JWT family tracking tokens
        decoded = verify_family_track_token(token, container.settings.token_secret)
        case = w.cases.get(str(decoded.get("case_id", "")))
        if case is None:
            raise AuraError(status=404, title="Tracking link not found", detail="Case expired.")

    bundle, _ = w.evaluate_case(case.id)
    dest_id = case.primary_hospital_id or "hosp-b"
    dest = w.hospitals.get(dest_id)
    ranked_dest = next((r for r in bundle.ranked if r.hospital.id == dest_id), None)
    amb = next((a for a in w.ambulances.values() if a.case_id == case.id), None)

    raw_payload: dict[str, Any] = {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "token_id": case.token_id,
        "status": case.state.value,
        "destination": {
            "hospital_name": dest.short_label if dest else dest_id,
            "area": dest.area if dest else "Mumbai",
        },
        "eta_range_min": (
            [ranked_dest.eta.range_low_min, ranked_dest.eta.range_high_min]
            if ranked_dest
            else [15.0, 25.0]
        ),
        "eta_mid_min": ranked_dest.eta.mid_min if ranked_dest else 20.0,
        "ambulance_progress": amb.progress if amb else 0.1,
        "privacy_notice": (
            "We only show where the ambulance is going and estimated arrival time. "
            "No medical or identity details are exposed on family tracking links."
        ),
    }
    return redact_payload_for_role(raw_payload, role="family", disclosure_tier=0)
