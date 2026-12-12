from __future__ import annotations

from dataclasses import dataclass

from app.models.schemas import CaseModel


@dataclass(frozen=True)
class DisclosureDecision:
    tier: int
    newly_unlocked_fields: tuple[str, ...]
    reason: str


def evaluate_eta_disclosure_tier(case: CaseModel, eta_remaining_min: float) -> DisclosureDecision:
    """
    Server-enforced progressive disclosure tiers:
    - ~15 min out: Tier 1 (condition + age band)
    - ~5 min out: Tier 2 (clinical playbook / vitals summary)
    - <= 1 min / ARRIVED: Tier 3 (arrival handover token summary; still NO PII)
    """
    target_tier = int(case.disclosure_tier)
    fields: list[str] = []
    reason = "No change"

    if eta_remaining_min <= 1.0 and target_tier < 3:
        target_tier = 3
        fields = ["handover_bay_summary"]
        reason = "Ambulance at hospital door (ETA <= 1 min)"
    elif eta_remaining_min <= 5.5 and target_tier < 2:
        target_tier = 2
        fields = ["vitals_and_playbook"]
        reason = "Ambulance within ~5 min approach"
    elif eta_remaining_min <= 20.0 and target_tier < 1:
        target_tier = 1
        fields = ["condition", "age_band"]
        reason = "Initial pre-alert (~15 min proximity)"

    return DisclosureDecision(
        tier=target_tier,
        newly_unlocked_fields=tuple(fields),
        reason=reason,
    )
