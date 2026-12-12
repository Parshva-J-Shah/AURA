from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.audit.chain import GENESIS_PREV_HASH, canonical_event_json, compute_chain_hash


@dataclass(frozen=True)
class ChainVerificationResult:
    ok: bool
    checked: int
    first_break_seq: int | None
    expected_hash: str | None
    actual_hash: str | None
    chain_tip: str


def verify_event_records(records: Sequence[object]) -> ChainVerificationResult:
    """Recompute SHA-256 hash chain over sequential event objects."""
    if not records:
        return ChainVerificationResult(
            ok=True,
            checked=0,
            first_break_seq=None,
            expected_hash=None,
            actual_hash=None,
            chain_tip=GENESIS_PREV_HASH,
        )

    expected_prev = GENESIS_PREV_HASH
    checked = 0
    last_hash = GENESIS_PREV_HASH

    for rec in records:
        seq = int(rec.seq)  # type: ignore[attr-defined]
        prev_hash = str(rec.prev_hash)  # type: ignore[attr-defined]
        actual_hash = str(rec.hash)  # type: ignore[attr-defined]
        canonical = canonical_event_json(
            event_id=str(rec.id),  # type: ignore[attr-defined]
            sim_ts=float(rec.sim_ts),  # type: ignore[attr-defined]
            wall_ts=str(rec.wall_ts),  # type: ignore[attr-defined]
            event_type=str(rec.type),  # type: ignore[attr-defined]
            cause_id=rec.cause_id,  # type: ignore[attr-defined]
            actor_role=str(rec.actor_role),  # type: ignore[attr-defined]
            case_id=rec.case_id,  # type: ignore[attr-defined]
            payload_json=str(rec.payload_json),  # type: ignore[attr-defined]
            provenance=str(rec.provenance),  # type: ignore[attr-defined]
        )
        expected_hash = compute_chain_hash(prev_hash, canonical)
        if prev_hash != expected_prev or actual_hash != expected_hash:
            return ChainVerificationResult(
                ok=False,
                checked=checked + 1,
                first_break_seq=seq,
                expected_hash=expected_hash,
                actual_hash=actual_hash,
                chain_tip=last_hash,
            )
        checked += 1
        expected_prev = actual_hash
        last_hash = actual_hash

    return ChainVerificationResult(
        ok=True,
        checked=checked,
        first_break_seq=None,
        expected_hash=None,
        actual_hash=None,
        chain_tip=last_hash,
    )
