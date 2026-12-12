from __future__ import annotations

from dataclasses import dataclass

from app.engine.ranking import RankedHospital
from app.models.schemas import CaseModel, HospitalModel


@dataclass(frozen=True)
class TwinLockSelection:
    primary: RankedHospital | None
    backup: RankedHospital | None
    backup_confirmed: bool
    backup_status: str  # CONFIRMED_BACKUP | UNCONFIRMED_BACKUP | NONE
    backup_warning: str | None
    margin_to_next_best_min: float
    pnr_slack_min: float
    pnr_prompt_active: bool
    pnr_message: str | None


def _different_corridor(h1: HospitalModel, h2: HospitalModel) -> bool:
    return h1.zone != h2.zone or h1.area != h2.area


def evaluate_twin_lock(
    *,
    ranked: list[RankedHospital] | tuple[RankedHospital, ...],
    pnr_threshold_min: float = 3.0,
    pnr_junction_name: str = "Dadar TT Flyover",
    override_primary_id: str | None = None,
    assigned_backup_id: str | None = None,
) -> TwinLockSelection:
    """
    Twin-Lock Failover: selects primary + pre-alerted backup hospital.
    Backup qualifies as CONFIRMED_BACKUP ONLY if it holds a valid non-stale
    resource confirmation (never solely from Accept); otherwise flags UNCONFIRMED_BACKUP.
    """
    eligible = [r for r in ranked if r.evaluation.eligible]
    pool = eligible if eligible else list(ranked)
    if not pool:
        return TwinLockSelection(
            primary=None,
            backup=None,
            backup_confirmed=False,
            backup_status="NONE",
            backup_warning="No candidate hospitals available.",
            margin_to_next_best_min=0.0,
            pnr_slack_min=0.0,
            pnr_prompt_active=False,
            pnr_message=None,
        )

    primary = (
        next((r for r in pool if r.hospital.id == override_primary_id), None)
        if override_primary_id
        else None
    ) or pool[0]

    remaining = [r for r in pool if r.hospital.id != primary.hospital.id]
    confirmed_diff = next(
        (
            r
            for r in remaining
            if r.evaluation.bottleneck_confirmed
            and _different_corridor(primary.hospital, r.hospital)
        ),
        None,
    )
    confirmed_any = next((r for r in remaining if r.evaluation.bottleneck_confirmed), None)
    assigned = (
        next((r for r in remaining if r.hospital.id == assigned_backup_id), None)
        if assigned_backup_id
        else None
    )
    backup = confirmed_diff or confirmed_any or assigned or (remaining[0] if remaining else None)

    backup_confirmed = bool(backup and backup.evaluation.bottleneck_confirmed)
    if backup is None:
        b_status = "NONE"
        b_warn: str | None = "No eligible backup hospital available — dispatcher escalation."
    elif backup_confirmed:
        b_status = "CONFIRMED_BACKUP"
        b_warn = None
    else:
        b_status = "UNCONFIRMED_BACKUP"
        b_warn = (
            f"UNCONFIRMED_BACKUP: {backup.hospital.short_label} lacks fresh resource "
            "confirmation — dispatcher alert triggered."
        )

    next_best = remaining[0] if remaining else None
    margin = (
        round(next_best.expected_time_min - primary.expected_time_min, 1)
        if next_best is not None
        else 99.0
    )
    pnr_slack = round(backup.eta.mid_min - primary.eta.mid_min, 1) if backup is not None else 0.0
    pnr_active = bool(
        backup is not None and (margin <= pnr_threshold_min or pnr_slack <= pnr_threshold_min)
    )
    pnr_msg = (
        f"Confirm {primary.hospital.short_label} within {int(round(pnr_threshold_min))} min, "
        f"or divert to {backup.hospital.short_label} at {pnr_junction_name} "
        f"(margin {margin:.1f} min)."
        if pnr_active and backup is not None
        else None
    )

    return TwinLockSelection(
        primary=primary,
        backup=backup,
        backup_confirmed=backup_confirmed,
        backup_status=b_status,
        backup_warning=b_warn,
        margin_to_next_best_min=margin,
        pnr_slack_min=pnr_slack,
        pnr_prompt_active=pnr_active,
        pnr_message=pnr_msg,
    )


def can_failover_safely(case: CaseModel, backup_confirmed: bool) -> tuple[bool, str]:
    if not case.backup_hospital_id:
        return False, "No backup hospital assigned"
    if not backup_confirmed:
        return True, "UNCONFIRMED_BACKUP"
    return True, "CONFIRMED_BACKUP"
