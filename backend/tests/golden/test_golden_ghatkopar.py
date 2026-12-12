from __future__ import annotations

import json
from decimal import Decimal

from app.cities.loader import load_city_pack
from app.config import get_settings
from app.engine.confidence import compute_confidence
from app.engine.expected_time import compute_expected_time_to_treatment
from app.engine.readiness import compute_p_ready
from app.engine.rng import Mulberry32
from app.models.schemas import ConditionType, HospitalModel
from scripts.golden import run_golden_scenario


def test_rounding_and_golden_math_exact() -> None:
    # Hospital A Section 6: r=0.5, age=40, tau=30 -> c=0.13, p=0.365->0.37, E[T]=50.75->50.8
    ca = compute_confidence(0.5, 40.0, 30.0)
    assert ca.rounded == Decimal("0.13")
    pa = compute_p_ready(ca.rounded, 0.8, 0.3)
    assert pa == Decimal("0.37")
    eta_a = compute_expected_time_to_treatment(
        eta_mid_min=15.0, p_ready_decimal=pa, detour_penalty_min=25.0, door_to_treatment_min=20.0
    )
    assert eta_a.expected_time_min == 50.8

    # Hospital B exact: r=0.9, age=4, tau=30 -> c=0.79, p=0.92, E[T]=42.2
    cb = compute_confidence(0.9, 4.0, 30.0)
    assert cb.rounded == Decimal("0.79")
    pb = compute_p_ready(cb.rounded, 1.0, 0.6)
    assert pb == Decimal("0.92")
    eta_b = compute_expected_time_to_treatment(
        eta_mid_min=26.0, p_ready_decimal=pb, detour_penalty_min=15.0, door_to_treatment_min=15.0
    )
    assert eta_b.expected_time_min == 42.2


def test_golden_ghatkopar_scenario_and_hindmata_flood() -> None:
    settings = get_settings()
    fixture = json.loads(
        (settings.fixtures_dir / "golden_ghatkopar.json").read_text(encoding="utf-8")
    )

    baseline = run_golden_scenario(hindmata_flooded=False)
    by_id = {r.hospital.id: r for r in baseline["bundle"].ranked}  # type: ignore[attr-defined]

    for hid, exp in fixture["baseline"]["hospitals"].items():
        row = by_id[hid]
        assert row.evaluation.confidence == exp["c"]
        assert row.evaluation.p_ready == exp["p_ready"]
        assert row.evaluation.readiness_score == exp["readiness_score"]
        assert [row.eta.range_low_min, row.eta.range_high_min] == exp["eta_range"]
        assert row.eta.mid_min == exp["eta_mid"]
        assert row.expected_time_min == exp["expected_t"]

    assert baseline["bundle"].ranked[0].hospital.id == "hosp-b"  # type: ignore[attr-defined]
    assert baseline["bundle"].time_saved_vs_nearest_min == 8.6  # type: ignore[attr-defined]

    flooded = run_golden_scenario(hindmata_flooded=True)
    f_by_id = {r.hospital.id: r for r in flooded["bundle"].ranked}  # type: ignore[attr-defined]
    hosp_b = f_by_id["hosp-b"]
    assert [hosp_b.eta.range_low_min, hosp_b.eta.range_high_min] == [29.0, 40.0]
    assert hosp_b.eta.mid_min == 33.0
    assert hosp_b.expected_time_min == 49.2
    assert flooded["bundle"].margin_to_next_best_min == 1.6  # type: ignore[attr-defined]


def test_eligibility_filter_runs_before_ranking() -> None:
    city = load_city_pack("mumbai")
    from app.engine.ranking import rank_hospitals_for_case
    from app.ingest.flood_spots import load_flood_spots_geojson
    from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
    from app.models.schemas import EngineAssumptionsModel, FloodSpotModel

    hospitals = [HospitalModel.model_validate(h) for h in load_osm_hospitals_snapshot()]
    for h in hospitals:
        if h.id == "hosp-a":
            h.capabilities["cardiologist"] = False

    bundle = rank_hospitals_for_case(
        hospitals=hospitals,
        condition=ConditionType.CARDIAC,
        origin_area="Ghatkopar East",
        origin_lat=19.086,
        origin_lng=72.9082,
        hour_of_day=18,
        weather_mode="overcast",
        rainfall_mm_hr=0.0,
        flood_spots=[FloodSpotModel.model_validate(f) for f in load_flood_spots_geojson()],
        holds=[],
        sim_time_min=100.0,
        case_id="case-elig-test",
        city_pack=city,
        assumptions=EngineAssumptionsModel(),
        is_golden_scenario=True,
    )
    assert bundle.ranked[-1].hospital.id == "hosp-a"
    assert bundle.ranked[-1].evaluation.eligible is False
    assert any("cardiologist" in msg for msg in bundle.ranked[-1].evaluation.rejection_reasons)


def test_mulberry32_determinism() -> None:
    r1 = Mulberry32(202604)
    r2 = Mulberry32(202604)
    seq1 = [r1.next_float() for _ in range(10)]
    seq2 = [r2.next_float() for _ in range(10)]
    assert seq1 == seq2
