from __future__ import annotations

from dataclasses import dataclass

from app.models.events import DomainEventType
from app.models.schemas import CaseState, Provenance, Role
from app.services.world import WorldService


@dataclass(frozen=True)
class ConsentRecord:
    case_id: str
    purpose: str
    basis: str
    granted_at_sim: float
    expires_at_sim: float
    purged_at_sim: float | None = None


def create_synthetic_consent(
    case_id: str, granted_at_sim: float, retention_hours: int = 24
) -> ConsentRecord:
    return ConsentRecord(
        case_id=case_id,
        purpose="emergency_dispatch_coordination",
        basis="synthetic_prototype",
        granted_at_sim=granted_at_sim,
        expires_at_sim=granted_at_sim + retention_hours * 60.0,
    )


async def run_retention_janitor(world: WorldService, *, retention_hours: int = 24) -> list[str]:
    """Expire patient-linked operational playbook data after retention window."""
    now = world.clock.now_min()
    retention_min = retention_hours * 60.0
    expired_cases: list[str] = []

    for cid, case in world.cases.items():
        if case.state not in (CaseState.CLOSED, CaseState.CANCELLED):
            continue
        closed_at = case.closed_at_min if case.closed_at_min is not None else case.created_at_min
        if now - closed_at >= retention_min and case.playbook:
            case.playbook = {}
            case.disclosure_tier = 0
            expired_cases.append(cid)
            await world.emit(
                event_type=DomainEventType.RETENTION_EXPIRED.value,
                actor_role=Role.ADMIN,
                case_id=cid,
                payload={
                    "retention_hours": retention_hours,
                    "purged_fields": ["playbook", "disclosure_tier"],
                },
                provenance=Provenance.DERIVED,
            )
    return expired_cases
