from __future__ import annotations

from typing import Any

from app.audit.timemachine import rebuild_world_at_seq
from app.cities.loader import CityPackConfig
from app.engine.ranking import rank_hospitals_for_case
from app.models.errors import AuraError
from app.models.events import EventEnvelope


def run_counterfactual_fork(
    *,
    events: list[EventEnvelope],
    seq: int,
    case_id: str,
    decision: str,
    alternate_hospital_id: str | None,
    city_pack: CityPackConfig,
    data_dir: Any,
    seed: int,
) -> dict[str, Any]:
    """
    Clone world at event `seq`, apply alternate routing decision (e.g. nearest baseline Hospital A),
    and evaluate both branches side by side.
    """
    world_n = rebuild_world_at_seq(
        events, up_to_seq=seq, city_pack=city_pack, data_dir=data_dir, seed=seed
    )
    case = world_n.cases.get(case_id)
    if case is None:
        raise AuraError(status=404, title="Case not found at seq", detail=f"{case_id}@{seq}")

    bundle = rank_hospitals_for_case(
        hospitals=list(world_n.hospitals.values()),
        condition=case.condition,
        origin_area=case.location_name.split(" ")[0],
        origin_lat=case.lat,
        origin_lng=case.lng,
        hour_of_day=18,
        weather_mode=world_n.weather_mode,
        rainfall_mm_hr=world_n.rainfall_mm_hr,
        flood_spots=list(world_n.flood_spots.values()),
        holds=world_n.holds,
        sim_time_min=world_n.sim_ts,
        case_id=case.id,
        city_pack=city_pack,
        assumptions=world_n.assumptions,
        is_golden_scenario=case.is_golden_scenario,
    )

    aura_pick = next(
        (r for r in bundle.ranked if r.evaluation.eligible),
        bundle.ranked[0],
    )
    if decision == "go_nearest" or not alternate_hospital_id:
        alt_pick = next(
            (r for r in bundle.ranked if r.distance_rank == 1),
            bundle.ranked[-1],
        )
    else:
        alt_pick = next(
            (r for r in bundle.ranked if r.hospital.id == alternate_hospital_id),
            aura_pick,
        )

    diff_min = round(alt_pick.expected_time_min - aura_pick.expected_time_min, 1)
    direction = "saved" if diff_min > 0 else ("added" if diff_min < 0 else "equal")
    summary = (
        f"Had the ambulance chosen {alt_pick.hospital.short_label} at event #{seq}, "
        f"expected time to treatment would be {alt_pick.expected_time_min:.1f} min vs "
        f"{aura_pick.expected_time_min:.1f} min under AURA ({direction} {abs(diff_min):.1f} min, "
        "simulation outcome)."
    )

    return {
        "outcome_label": "simulation outcome",
        "provenance": "simulated",
        "forked_at_seq": seq,
        "case_id": case_id,
        "decision": decision,
        "aura_branch": {
            "hospital_id": aura_pick.hospital.id,
            "short_label": aura_pick.hospital.short_label,
            "expected_time_min": aura_pick.expected_time_min,
            "p_ready": aura_pick.evaluation.p_ready,
            "eta_mid_min": aura_pick.eta.mid_min,
        },
        "counterfactual_branch": {
            "hospital_id": alt_pick.hospital.id,
            "short_label": alt_pick.hospital.short_label,
            "expected_time_min": alt_pick.expected_time_min,
            "p_ready": alt_pick.evaluation.p_ready,
            "eta_mid_min": alt_pick.eta.mid_min,
        },
        "time_difference_min": diff_min,
        "summary": summary,
    }
