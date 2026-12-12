from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request

from app.deps import get_container
from app.models.events import DomainEventType
from app.models.schemas import Provenance, Role

router = APIRouter(prefix="/v1/audit", tags=["audit"])


@router.get("/verify", summary="Verify tamper-evident SHA-256 audit hash chain")
async def verify_audit_chain(request: Request) -> dict[str, Any]:
    container = get_container(request)
    res = await container.event_store.verify_chain()
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.DERIVED.value,
        "degraded": container.event_store.db_degraded,
        "ok": res.ok,
        "checked": res.checked,
        "first_break_seq": res.first_break_seq,
        "expected_hash": res.expected_hash,
        "actual_hash": res.actual_hash,
        "chain_tip": res.chain_tip,
        "event_type": DomainEventType.AUDIT_CHAIN_VERIFIED.value,
    }


@router.get("/cases/{case_id}", summary="Human-readable chronological audit timeline for a case")
async def get_case_audit_timeline(
    case_id: str,
    request: Request,
    role: Role = Query(default=Role.DISPATCHER),
) -> dict[str, Any]:
    container = get_container(request)
    raw_events = await container.event_store.list_events(case_id=case_id)
    timeline = []
    for ev in raw_events:
        red = container.redactor(ev, role.value)
        timeline.append(
            {
                "seq": red.seq,
                "id": red.id,
                "sim_ts": red.sim_ts,
                "wall_ts": red.wall_ts,
                "who_actor_role": red.actor_role,
                "what_type": str(red.type),
                "cause_id": red.cause_id,
                "why_payload": red.payload,
                "provenance": red.provenance.value,
                "hash": red.hash,
            }
        )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.DERIVED.value,
        "case_id": case_id,
        "role": role.value,
        "count": len(timeline),
        "entries": timeline,
    }
