from __future__ import annotations

import hashlib
import json
from typing import Any

GENESIS_PREV_HASH = "0" * 64


def canonical_event_json(
    *,
    event_id: str,
    sim_ts: float,
    wall_ts: str,
    event_type: str,
    cause_id: str | None,
    actor_role: str,
    case_id: str | None,
    payload_json: str,
    provenance: str,
) -> str:
    """Produce canonical byte-deterministic JSON string (without hash/seq) for hashing."""
    return json.dumps(
        {
            "id": event_id,
            "sim_ts": sim_ts,
            "wall_ts": wall_ts,
            "type": event_type,
            "cause_id": cause_id,
            "actor_role": actor_role,
            "case_id": case_id,
            "payload_json": payload_json,
            "provenance": provenance,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )


def compute_chain_hash(prev_hash: str, canonical_body: str) -> str:
    return hashlib.sha256(f"{prev_hash}{canonical_body}".encode()).hexdigest()


def serialize_payload(payload: dict[str, Any]) -> str:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
