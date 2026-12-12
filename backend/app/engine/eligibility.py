from __future__ import annotations

from dataclasses import dataclass

from app.cities.loader import CityPackConfig
from app.models.schemas import ConditionType, HospitalModel


@dataclass(frozen=True)
class EligibilityResult:
    eligible: bool
    required_resources: tuple[str, ...]
    primary_bottleneck: str
    rejection_reasons: tuple[str, ...]


def check_eligibility(
    hospital: HospitalModel,
    condition: ConditionType,
    city_pack: CityPackConfig,
    *,
    sim_time_min: float = 100.0,
) -> EligibilityResult:
    """Filter eligible hospitals strictly against the clinical protocol BEFORE ranking."""
    protocol = city_pack.capability_matrix[condition.value]
    reasons: list[str] = []
    eligible = True

    claims_by_res: dict[str, list[object]] = {}
    for cl in hospital.claims:
        claims_by_res.setdefault(cl.resource.value, []).append(cl)

    for req in protocol.required:
        capable = bool(hospital.capabilities.get(req, False))
        if not capable:
            eligible = False
            reasons.append(f"No {req} capability configured for this facility")
            continue

        matching = sorted(
            [cl for cl in hospital.claims if cl.resource.value == req],
            key=lambda c: c.timestamp_min,
            reverse=True,
        )
        latest = matching[0] if matching else None
        if latest is not None:
            if not latest.available:
                eligible = False
                age = max(0, int(round(sim_time_min - latest.timestamp_min)))
                reasons.append(f"{req} reported unavailable ({age} min ago)")
        else:
            cap_total = hospital.capacity.get(req, 1)
            in_use = hospital.confirmed_use.get(req, 0)
            if cap_total <= in_use:
                eligible = False
                reasons.append(f"{req} capacity full ({in_use}/{cap_total} used)")

    return EligibilityResult(
        eligible=eligible,
        required_resources=tuple(protocol.required),
        primary_bottleneck=protocol.primary_bottleneck,
        rejection_reasons=tuple(reasons),
    )
