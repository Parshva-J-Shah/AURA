from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from app.cities.loader import CityPackConfig
from app.engine.congestion import EtaCalculation, compute_eta_for_hospital
from app.engine.expected_time import ExpectedTimeResult, compute_expected_time_to_treatment
from app.engine.readiness import HospitalTwinEvaluation, evaluate_hospital_twin
from app.models.schemas import (
    ConditionType,
    EngineAssumptionsModel,
    FloodSpotModel,
    HospitalModel,
    SoftHoldModel,
    SoftHoldStatus,
    WeatherMode,
)


@dataclass(frozen=True)
class SlotSnapshot:
    capacity: int
    confirmed_use: int
    active_holds_count: int
    available: int
    has_conflict: bool


@dataclass(frozen=True)
class RankedHospital:
    rank: int
    distance_rank: int
    hospital: HospitalModel
    evaluation: HospitalTwinEvaluation
    eta: EtaCalculation
    expected_time: ExpectedTimeResult
    slot: SlotSnapshot

    @property
    def expected_time_min(self) -> float:
        return self.expected_time.expected_time_min


@dataclass(frozen=True)
class RankingBundle:
    ranked: tuple[RankedHospital, ...]
    rejected_ineligible: tuple[RankedHospital, ...] = field(default_factory=tuple)
    time_saved_vs_nearest_min: float = 0.0
    margin_to_next_best_min: float = 0.0


def _compute_slot_snapshot(
    hospital: HospitalModel,
    bottleneck_resource: str,
    holds: list[SoftHoldModel],
    sim_time_min: float,
    exclude_case_id: str | None,
) -> SlotSnapshot:
    cap = hospital.capacity.get(bottleneck_resource, 1)
    used = hospital.confirmed_use.get(bottleneck_resource, 0)
    active = sum(
        1
        for h in holds
        if h.hospital_id == hospital.id
        and h.resource.value == bottleneck_resource
        and h.status == SoftHoldStatus.ACTIVE
        and h.expires_at_min > sim_time_min
        and (exclude_case_id is None or h.case_id != exclude_case_id)
    )
    avail = cap - used - active
    return SlotSnapshot(
        capacity=cap,
        confirmed_use=used,
        active_holds_count=active,
        available=avail,
        has_conflict=avail <= 0,
    )


def rank_hospitals_for_case(
    *,
    hospitals: list[HospitalModel],
    condition: ConditionType,
    origin_area: str,
    origin_lat: float,
    origin_lng: float,
    hour_of_day: int,
    weather_mode: WeatherMode | str,
    rainfall_mm_hr: float,
    flood_spots: list[FloodSpotModel],
    holds: list[SoftHoldModel],
    sim_time_min: float,
    case_id: str,
    city_pack: CityPackConfig,
    assumptions: EngineAssumptionsModel,
    is_golden_scenario: bool = False,
    extrapolated_tunnel: bool = False,
    aggregation_mode: Literal["bottleneck", "min_required"] = "bottleneck",
    conf_high_threshold: float = 0.70,
    conf_medium_threshold: float = 0.40,
    use_raw_c_for_p: bool = False,
) -> RankingBundle:
    candidates = (
        [h for h in hospitals if h.is_illustrative_scenario]
        if is_golden_scenario
        else list(hospitals)
    )
    protocol = city_pack.capability_matrix[condition.value]

    unsorted: list[
        tuple[
            HospitalModel,
            HospitalTwinEvaluation,
            EtaCalculation,
            ExpectedTimeResult,
            SlotSnapshot,
        ]
    ] = []
    for hosp in candidates:
        ev = evaluate_hospital_twin(
            hosp,
            condition,
            sim_time_min,
            city_pack,
            tau_override_min=assumptions.tau_minutes,
            aggregation_mode=aggregation_mode,
            conf_high_threshold=conf_high_threshold,
            conf_medium_threshold=conf_medium_threshold,
            use_raw_c_for_p=use_raw_c_for_p,
        )
        eta = compute_eta_for_hospital(
            origin_area=origin_area,
            origin_lat=origin_lat,
            origin_lng=origin_lng,
            hospital=hosp,
            hour_of_day=hour_of_day,
            weather_mode=weather_mode,
            rainfall_mm_hr=rainfall_mm_hr,
            flood_spots=flood_spots,
            city_pack=city_pack,
            speed_factor=assumptions.ambulance_speed_factor,
            is_golden_scenario=is_golden_scenario,
            extrapolated_tunnel=extrapolated_tunnel,
        )
        slot = _compute_slot_snapshot(
            hosp, protocol.primary_bottleneck, holds, sim_time_min, exclude_case_id=case_id
        )
        if slot.has_conflict and ev.eligible:
            ev = HospitalTwinEvaluation(
                hospital_id=ev.hospital_id,
                readiness_score=ev.readiness_score,
                p_ready=ev.p_ready,
                p_ready_decimal=ev.p_ready_decimal,
                confidence=ev.confidence,
                confidence_decimal=ev.confidence_decimal,
                confidence_band=ev.confidence_band,
                data_age_min=ev.data_age_min,
                age_label=ev.age_label,
                primary_source=ev.primary_source,
                bottleneck_confirmed=ev.bottleneck_confirmed,
                bottleneck_stale=ev.bottleneck_stale,
                eligible=False,
                rejection_reasons=(
                    *ev.rejection_reasons,
                    (
                        f"Soft-hold conflict on {protocol.primary_bottleneck} "
                        f"(0/{slot.capacity} slots free)"
                    ),
                ),
                resource_checklist=ev.resource_checklist,
                aggregation_method=ev.aggregation_method,
                responsiveness_state=ev.responsiveness_state,
                responsiveness_score=ev.responsiveness_score,
            )

        et = compute_expected_time_to_treatment(
            eta_mid_min=eta.mid_min,
            p_ready_decimal=ev.p_ready_decimal,
            detour_penalty_min=hosp.detour_penalty_min,
            door_to_treatment_min=hosp.door_to_treatment_min,
        )
        unsorted.append((hosp, ev, eta, et, slot))

    by_eta = sorted(
        unsorted, key=lambda item: (item[2].mid_min, item[2].worst_case_min, item[0].id)
    )
    dist_rank_map = {item[0].id: idx + 1 for idx, item in enumerate(by_eta)}

    sorted_rows = sorted(
        unsorted,
        key=lambda item: (
            not item[1].eligible,
            item[3].expected_time_min,
            item[2].worst_case_min,
            item[0].id,
        ),
    )

    ranked_objs = tuple(
        RankedHospital(
            rank=idx + 1,
            distance_rank=dist_rank_map[item[0].id],
            hospital=item[0],
            evaluation=item[1],
            eta=item[2],
            expected_time=item[3],
            slot=item[4],
        )
        for idx, item in enumerate(sorted_rows)
    )

    eligible_list = [r for r in ranked_objs if r.evaluation.eligible]
    rejected_list = tuple(r for r in ranked_objs if not r.evaluation.eligible)
    nearest = next((r for r in ranked_objs if r.distance_rank == 1), None)

    saved = 0.0
    margin = 0.0
    if eligible_list:
        best = eligible_list[0]
        if nearest is not None:
            saved = round(nearest.expected_time_min - best.expected_time_min, 1)
        if len(eligible_list) > 1:
            margin = round(eligible_list[1].expected_time_min - best.expected_time_min, 1)

    return RankingBundle(
        ranked=ranked_objs,
        rejected_ineligible=rejected_list,
        time_saved_vs_nearest_min=saved,
        margin_to_next_best_min=margin,
    )
