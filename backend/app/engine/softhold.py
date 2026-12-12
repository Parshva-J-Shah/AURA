from __future__ import annotations

from dataclasses import dataclass

from app.models.schemas import HospitalModel, ResourceKey, SoftHoldModel, SoftHoldStatus


@dataclass(frozen=True)
class HoldAvailability:
    hospital_id: str
    resource: str
    capacity: int
    confirmed_use: int
    active_holds_count: int
    available: int
    has_conflict: bool


def expire_stale_holds_pure(holds: list[SoftHoldModel], sim_time_min: float) -> list[SoftHoldModel]:
    out: list[SoftHoldModel] = []
    for h in holds:
        if h.status == SoftHoldStatus.ACTIVE and sim_time_min >= h.expires_at_min:
            out.append(
                h.model_copy(update={"status": SoftHoldStatus.EXPIRED, "released_reason": "ttl"})
            )
        else:
            out.append(h)
    return out


def compute_slot_availability(
    *,
    hospital: HospitalModel,
    resource: ResourceKey,
    holds: list[SoftHoldModel],
    sim_time_min: float,
    exclude_case_id: str | None = None,
) -> HoldAvailability:
    cap = hospital.capacity.get(resource.value, 1)
    used = hospital.confirmed_use.get(resource.value, 0)
    active_count = sum(
        1
        for h in holds
        if h.hospital_id == hospital.id
        and h.resource == resource
        and h.status == SoftHoldStatus.ACTIVE
        and h.expires_at_min > sim_time_min
        and (exclude_case_id is None or h.case_id != exclude_case_id)
    )
    avail = cap - used - active_count
    return HoldAvailability(
        hospital_id=hospital.id,
        resource=resource.value,
        capacity=cap,
        confirmed_use=used,
        active_holds_count=active_count,
        available=avail,
        has_conflict=avail <= 0,
    )


def try_acquire_hold_pure(
    *,
    holds: list[SoftHoldModel],
    hospital: HospitalModel,
    case_id: str,
    ambulance_id: str,
    resource: ResourceKey,
    sim_time_min: float,
    hold_id: str,
    duration_min: float = 10.0,
    override: bool = False,
) -> tuple[bool, list[SoftHoldModel], SoftHoldModel, HoldAvailability]:
    """Pure invariant-preserving soft-hold allocator for property tests and simulations."""
    cleaned = expire_stale_holds_pure(holds, sim_time_min)
    existing = next(
        (
            h
            for h in cleaned
            if h.case_id == case_id
            and h.hospital_id == hospital.id
            and h.resource == resource
            and h.status == SoftHoldStatus.ACTIVE
        ),
        None,
    )
    avail = compute_slot_availability(
        hospital=hospital,
        resource=resource,
        holds=cleaned,
        sim_time_min=sim_time_min,
        exclude_case_id=case_id,
    )
    if existing is not None:
        return True, cleaned, existing, avail

    if avail.available <= 0 and not override:
        conflict_hold = SoftHoldModel(
            id=hold_id,
            case_id=case_id,
            ambulance_id=ambulance_id,
            hospital_id=hospital.id,
            resource=resource,
            created_at_min=sim_time_min,
            expires_at_min=sim_time_min + duration_min,
            status=SoftHoldStatus.CONFLICT,
            released_reason="capacity_exhausted",
        )
        return False, [*cleaned, conflict_hold], conflict_hold, avail

    new_hold = SoftHoldModel(
        id=hold_id,
        case_id=case_id,
        ambulance_id=ambulance_id,
        hospital_id=hospital.id,
        resource=resource,
        created_at_min=sim_time_min,
        expires_at_min=sim_time_min + duration_min,
        status=SoftHoldStatus.ACTIVE,
        released_reason="dispatcher_override" if override else None,
    )
    return True, [*cleaned, new_hold], new_hold, avail
