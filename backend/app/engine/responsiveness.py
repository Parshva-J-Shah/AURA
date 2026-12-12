from __future__ import annotations

from dataclasses import dataclass

from app.models.schemas import HandshakeState, ResponsivenessStatsModel


@dataclass(frozen=True)
class ResponsivenessEvaluation:
    state: HandshakeState
    chip_label: str
    score: float
    replied_in_time_n: int
    total_n: int
    median_reply_s: float
    enters_p_ready: bool = False


def responsiveness_chip(state: HandshakeState) -> str:
    if state == HandshakeState.ACCEPTED:
        return "Responsive ✅"
    if state == HandshakeState.NEED_5_MIN:
        return "Slow ⏳"
    if state in (HandshakeState.UNCONFIRMED, HandshakeState.DECLINED):
        return "Unconfirmed ⚠️"
    return "Awaiting reply"


def update_responsiveness_stats(
    current: ResponsivenessStatsModel,
    *,
    handshake_state: HandshakeState,
    reply_latency_s: float | None,
) -> tuple[ResponsivenessStatsModel, ResponsivenessEvaluation]:
    """Track hospital responsiveness independently; NEVER enters p_ready."""
    in_time = handshake_state in (HandshakeState.ACCEPTED, HandshakeState.DECLINED)
    next_total = current.total_n + 1
    next_in_time = current.replied_in_time_n + (1 if in_time else 0)
    if reply_latency_s is not None:
        if current.total_n == 0:
            next_median = round(reply_latency_s, 1)
        else:
            next_median = round((current.median_reply_s + reply_latency_s) / 2.0, 1)
    else:
        next_median = current.median_reply_s

    score = round(next_in_time / max(1, next_total), 2)
    next_stats = ResponsivenessStatsModel(
        replied_in_time_n=next_in_time,
        total_n=next_total,
        median_reply_s=next_median,
        score=score,
    )
    ev = ResponsivenessEvaluation(
        state=handshake_state,
        chip_label=responsiveness_chip(handshake_state),
        score=score,
        replied_in_time_n=next_in_time,
        total_n=next_total,
        median_reply_s=next_median,
        enters_p_ready=False,
    )
    return next_stats, ev
