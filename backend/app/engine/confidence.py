from __future__ import annotations

import math
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.engine.rounding import clamp_decimal, round_half_up_2dp, to_decimal
from app.models.schemas import ClaimSource

ConfidenceBand = Literal["high", "medium", "low"]

SOURCE_HUMAN_LABELS: dict[ClaimSource, str] = {
    ClaimSource.LIVE_FEED: "live feed (SIM)",
    ClaimSource.HOSPITAL_REPLY: "hospital reply (SIM)",
    ClaimSource.CREW_REPORT: "crew report (SIM)",
    ClaimSource.TIME_PATTERN: "time-of-day prior only (SIM)",
}


@dataclass(frozen=True)
class ConfidenceResult:
    raw: float
    rounded: Decimal
    as_float: float
    band: ConfidenceBand
    age_min: float
    tau_min: float
    reliability: float
    age_label: str


def get_confidence_band(
    c: float,
    *,
    high_threshold: float = 0.70,
    medium_threshold: float = 0.40,
) -> ConfidenceBand:
    if c >= high_threshold:
        return "high"
    if c >= medium_threshold:
        return "medium"
    return "low"


def compute_confidence(
    reliability: float,
    age_min: float,
    tau_minutes: float,
    *,
    source: ClaimSource | None = None,
    high_threshold: float = 0.70,
    medium_threshold: float = 0.40,
) -> ConfidenceResult:
    """Compute confidence c = r * exp(-age / tau) rounded HALF_UP to 2 decimals."""
    safe_r = max(0.0, min(1.0, float(reliability)))
    safe_age = max(0.0, float(age_min))
    safe_tau = max(1.0, float(tau_minutes))
    raw = safe_r * math.exp(-safe_age / safe_tau)
    c_dec = clamp_decimal(round_half_up_2dp(to_decimal(f"{raw:.12f}")))
    c_float = float(c_dec)
    band = get_confidence_band(
        c_float, high_threshold=high_threshold, medium_threshold=medium_threshold
    )
    src_text = SOURCE_HUMAN_LABELS.get(source, "prior") if source else "prior"
    age_int = int(round(safe_age))
    return ConfidenceResult(
        raw=raw,
        rounded=c_dec,
        as_float=c_float,
        band=band,
        age_min=safe_age,
        tau_min=safe_tau,
        reliability=safe_r,
        age_label=f"last confirmed {age_int} min ago · {src_text}",
    )
