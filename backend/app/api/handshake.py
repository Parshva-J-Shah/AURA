from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.deps import get_container
from app.models.schemas import HandshakeState, Provenance

router = APIRouter(prefix="/v1/cases", tags=["handshake"])


class HandshakeReplyRequest(BaseModel):
    hospital_id: str
    state: HandshakeState
    reason: str | None = None


@router.post(
    "/{case_id}/handshake",
    summary="Hospital pre-alert handshake reply (Accept/Decline/Need 5 min; never alters p_ready)",
)
async def post_handshake_reply(
    case_id: str, body: HandshakeReplyRequest, request: Request
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res = await w.handle_handshake(
        case_id=case_id,
        hospital_id=body.hospital_id,
        state=body.state,
        reason=body.reason,
    )
    hs = res["handshake"]
    resp = res["responsiveness"]
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "handshake": hs.model_dump(mode="json"),
        "responsiveness": {
            "state": resp.state.value,
            "chip": resp.chip_label,
            "score": resp.score,
            "median_reply_s": resp.median_reply_s,
            "enters_p_ready": False,
        },
    }


@router.post(
    "/{case_id}/handshake/timeout",
    summary="Trigger silence timeout check (silence -> UNCONFIRMED, alerts dispatcher)",
)
async def trigger_handshake_timeout(case_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    timed_out = await w.trigger_silence_timeouts(force_case_id=case_id)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        "unconfirmed_count": len(timed_out),
        "handshakes": [h.model_dump(mode="json") for h in timed_out],
        "case_state": w.cases[case_id].state.value if case_id in w.cases else None,
    }
