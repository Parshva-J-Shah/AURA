from __future__ import annotations

from dataclasses import dataclass

from app.models.schemas import ReliabilityStatsModel

PRIOR_STRENGTH_M = 5.0
R_MIN = 0.30
R_MAX = 0.98


@dataclass(frozen=True)
class ReliabilityAdjustment:
    r_previous: float
    r_updated: float
    confirmed_n: int
    contradicted_n: int
    trust_score: float
    method: str = "transparent rule, not a black box"


def compute_reliability_r(
    confirmed_n: int, contradicted_n: int, r0: float = 0.85, m: float = PRIOR_STRENGTH_M
) -> float:
    """Transparent empirical-Bayes smoothing rule: r = clamp((c + r0*m)/(n + m), 0.30, 0.98)."""
    total_n = max(0, confirmed_n + contradicted_n)
    raw = (max(0, confirmed_n) + r0 * m) / (total_n + m)
    return round(max(R_MIN, min(R_MAX, raw)), 2)


def compute_frontend_trust_score(stats: ReliabilityStatsModel) -> float:
    """Parity formula from src/engine/twin.ts."""
    total = stats.confirmed + stats.contradicted
    if total == 0:
        return 0.75
    return round((stats.confirmed + 2.0) / (stats.confirmed + stats.contradicted * 1.5 + 2.0), 2)


def apply_reliability_feedback(
    stats: ReliabilityStatsModel,
    *,
    was_available_as_expected: bool,
    r0: float = 0.85,
) -> tuple[ReliabilityStatsModel, ReliabilityAdjustment]:
    prev_r = compute_reliability_r(stats.confirmed, stats.contradicted, r0=r0)
    next_stats = ReliabilityStatsModel(
        confirmed=stats.confirmed + (1 if was_available_as_expected else 0),
        contradicted=stats.contradicted + (0 if was_available_as_expected else 1),
    )
    next_r = compute_reliability_r(next_stats.confirmed, next_stats.contradicted, r0=r0)
    trust = compute_frontend_trust_score(next_stats)
    return next_stats, ReliabilityAdjustment(
        r_previous=prev_r,
        r_updated=next_r,
        confirmed_n=next_stats.confirmed,
        contradicted_n=next_stats.contradicted,
        trust_score=trust,
    )
