from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from app.engine.rounding import round_half_up_1dp, to_decimal


@dataclass(frozen=True)
class ExpectedTimeResult:
    expected_time_min: float
    expected_time_decimal: Decimal
    eta_mid_min: float
    p_ready: float
    detour_penalty_min: float
    door_to_treatment_min: float
    detour_risk_component_min: float
    formula: str
    substituted: str


def compute_expected_time_to_treatment(
    *,
    eta_mid_min: float,
    p_ready_decimal: Decimal,
    detour_penalty_min: float,
    door_to_treatment_min: float,
) -> ExpectedTimeResult:
    """Compute exact E[T_h] = ETA_h + (1 - p_ready_h) * D_h + W_h (HALF_UP to 1 decimal)."""
    eta_dec = to_decimal(eta_mid_min)
    d_dec = to_decimal(detour_penalty_min)
    w_dec = to_decimal(door_to_treatment_min)
    one = Decimal("1")

    risk_dec = (one - p_ready_decimal) * d_dec
    raw_dec = eta_dec + risk_dec + w_dec
    rounded_dec = round_half_up_1dp(raw_dec)

    return ExpectedTimeResult(
        expected_time_min=float(rounded_dec),
        expected_time_decimal=rounded_dec,
        eta_mid_min=float(eta_dec),
        p_ready=float(p_ready_decimal),
        detour_penalty_min=float(d_dec),
        door_to_treatment_min=float(w_dec),
        detour_risk_component_min=float(round_half_up_1dp(risk_dec)),
        formula="E[T_h] = ETA_h + (1 - p_ready_h) * D_h + W_h",
        substituted=(
            f"{eta_dec:.1f} + (1 - {p_ready_decimal:.2f}) * {d_dec:.1f} + "
            f"{w_dec:.1f} = {rounded_dec:.1f} min"
        ),
    )
