from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

_TWO_DP = Decimal("0.01")
_ONE_DP = Decimal("0.1")


def to_decimal(value: float | int | str | Decimal) -> Decimal:
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def round_half_up_2dp(value: float | int | str | Decimal) -> Decimal:
    """Round confidence/readiness exactly to 2 decimals with ROUND_HALF_UP."""
    return to_decimal(value).quantize(_TWO_DP, rounding=ROUND_HALF_UP)


def round_half_up_1dp(value: float | int | str | Decimal) -> Decimal:
    """Round E[T] and display durations to 1 decimal with ROUND_HALF_UP."""
    return to_decimal(value).quantize(_ONE_DP, rounding=ROUND_HALF_UP)


def clamp_decimal(value: Decimal, low: str = "0", high: str = "1") -> Decimal:
    lo = Decimal(low)
    hi = Decimal(high)
    if value < lo:
        return lo
    if value > hi:
        return hi
    return value
