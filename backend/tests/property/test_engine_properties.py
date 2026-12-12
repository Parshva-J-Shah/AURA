from __future__ import annotations

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.cities.loader import load_city_pack
from app.engine.confidence import compute_confidence
from app.engine.ranking import rank_hospitals_for_case
from app.engine.readiness import compute_p_ready
from app.engine.softhold import try_acquire_hold_pure
from app.engine.state_machine import ALLOWED_TRANSITIONS, assert_transition_allowed
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.errors import AuraError
from app.models.schemas import (
    CaseState,
    ConditionType,
    EngineAssumptionsModel,
    FloodSpotModel,
    HospitalModel,
    ResourceKey,
    SoftHoldModel,
    SoftHoldStatus,
)


@given(
    r=st.floats(min_value=0.0, max_value=1.0),
    age=st.floats(min_value=0.0, max_value=300.0),
    tau=st.floats(min_value=1.0, max_value=120.0),
    p_src=st.floats(min_value=0.0, max_value=1.0),
    p_prior=st.floats(min_value=0.0, max_value=1.0),
)
def test_p_ready_always_within_unit_interval(
    r: float, age: float, tau: float, p_src: float, p_prior: float
) -> None:
    conf = compute_confidence(r, age, tau)
    assert 0.0 <= conf.as_float <= 1.0
    p = compute_p_ready(conf.rounded, p_src, p_prior)
    assert 0.0 <= float(p) <= 1.0


@given(
    r=st.floats(min_value=0.1, max_value=1.0),
    age1=st.floats(min_value=0.0, max_value=120.0),
    delta=st.floats(min_value=0.0, max_value=120.0),
    tau=st.floats(min_value=5.0, max_value=90.0),
)
def test_confidence_monotonically_non_increasing_with_age(
    r: float, age1: float, delta: float, tau: float
) -> None:
    c1 = compute_confidence(r, age1, tau)
    c2 = compute_confidence(r, age1 + delta, tau)
    assert c2.raw <= c1.raw + 1e-12
    assert c2.as_float <= c1.as_float


@given(
    capacity=st.integers(min_value=1, max_value=4),
    confirmed_use=st.integers(min_value=0, max_value=4),
    ops=st.lists(
        st.tuples(
            st.sampled_from(["acquire", "release", "advance"]),
            st.integers(min_value=1, max_value=5),
        ),
        min_size=1,
        max_size=25,
    ),
)
@settings(max_examples=60)
def test_softhold_capacity_invariant_under_random_interleavings(
    capacity: int, confirmed_use: int, ops: list[tuple[str, int]]
) -> None:
    used = min(capacity, confirmed_use)
    hospitals = [HospitalModel.model_validate(h) for h in load_osm_hospitals_snapshot()]
    hosp = hospitals[1].model_copy(
        update={
            "capacity": {"cathLab": capacity},
            "confirmed_use": {"cathLab": used},
        }
    )
    holds: list[SoftHoldModel] = []
    sim_t = 100.0
    seq = 0

    for action, case_num in ops:
        cid = f"case-{case_num}"
        if action == "acquire":
            seq += 1
            _, holds, _, _ = try_acquire_hold_pure(
                holds=holds,
                hospital=hosp,
                case_id=cid,
                ambulance_id=f"amb-{case_num}",
                resource=ResourceKey.CATH_LAB,
                sim_time_min=sim_t,
                hold_id=f"hold-{seq}",
                duration_min=5.0,
                override=False,
            )
        elif action == "release":
            holds = [
                h.model_copy(update={"status": SoftHoldStatus.RELEASED, "released_reason": "test"})
                if h.case_id == cid and h.status == SoftHoldStatus.ACTIVE
                else h
                for h in holds
            ]
        else:
            sim_t += 2.0

        active_now = [
            h for h in holds if h.status == SoftHoldStatus.ACTIVE and h.expires_at_min > sim_t
        ]
        # Fundamental capacity invariant when no override is used
        assert len(active_now) + used <= capacity


@given(
    source=st.sampled_from(list(CaseState)),
    target=st.sampled_from(list(CaseState)),
)
def test_state_machine_rejects_every_illegal_transition(
    source: CaseState, target: CaseState
) -> None:
    if source == target or target in ALLOWED_TRANSITIONS[source]:
        assert assert_transition_allowed(source, target) == target
    else:
        with pytest.raises(AuraError) as exc_info:
            assert_transition_allowed(source, target)
        assert exc_info.value.status == 409


def test_ranking_is_strictly_deterministic() -> None:
    city = load_city_pack("mumbai")
    hospitals = [HospitalModel.model_validate(h) for h in load_osm_hospitals_snapshot()]
    floods = [FloodSpotModel.model_validate(f) for f in load_flood_spots_geojson()]
    assumptions = EngineAssumptionsModel()

    b1 = rank_hospitals_for_case(
        hospitals=hospitals,
        condition=ConditionType.CARDIAC,
        origin_area="Ghatkopar East",
        origin_lat=19.086,
        origin_lng=72.9082,
        hour_of_day=18,
        weather_mode="overcast",
        rainfall_mm_hr=0.0,
        flood_spots=floods,
        holds=[],
        sim_time_min=100.0,
        case_id="case-det-1",
        city_pack=city,
        assumptions=assumptions,
        is_golden_scenario=True,
    )
    b2 = rank_hospitals_for_case(
        hospitals=hospitals,
        condition=ConditionType.CARDIAC,
        origin_area="Ghatkopar East",
        origin_lat=19.086,
        origin_lng=72.9082,
        hour_of_day=18,
        weather_mode="overcast",
        rainfall_mm_hr=0.0,
        flood_spots=floods,
        holds=[],
        sim_time_min=100.0,
        case_id="case-det-1",
        city_pack=city,
        assumptions=assumptions,
        is_golden_scenario=True,
    )
    assert [(r.hospital.id, r.expected_time_min) for r in b1.ranked] == [
        (r.hospital.id, r.expected_time_min) for r in b2.ranked
    ]
