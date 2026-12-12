from __future__ import annotations

from app.cities.loader import load_city_pack
from app.config import get_settings
from app.engine.explain import build_explanation
from app.engine.ranking import rank_hospitals_for_case
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.schemas import EngineAssumptionsModel, FloodSpotModel, HospitalModel, WeatherMode


def run_golden_scenario(hindmata_flooded: bool = False) -> dict[str, object]:
    settings = get_settings()
    city = load_city_pack(settings.city)
    hospitals = [HospitalModel.model_validate(h) for h in load_osm_hospitals_snapshot()]
    floods = [FloodSpotModel.model_validate(f) for f in load_flood_spots_geojson()]
    if hindmata_flooded:
        for f in floods:
            if f.id == "flood-hindmata":
                f.flooded = True

    from app.models.schemas import ConditionType

    bundle = rank_hospitals_for_case(
        hospitals=hospitals,
        condition=ConditionType.CARDIAC,
        origin_area="Ghatkopar East (LBS / Pant Nagar)",
        origin_lat=19.086,
        origin_lng=72.9082,
        hour_of_day=18,
        weather_mode=WeatherMode.FLOOD_ALERT if hindmata_flooded else WeatherMode.OVERCAST,
        rainfall_mm_hr=86.0 if hindmata_flooded else 0.0,
        flood_spots=floods,
        holds=[],
        sim_time_min=100.0,
        case_id="case-demo-01",
        city_pack=city,
        assumptions=EngineAssumptionsModel(),
        is_golden_scenario=True,
    )
    trace = build_explanation("case-demo-01", "cardiac", bundle)
    return {"bundle": bundle, "trace": trace}


def main() -> None:
    print("=== AURA Golden Test: Ghatkopar Cardiac (18:00, SIM) ===")
    for label, flooded in [
        ("Baseline (Clear/Overcast)", False),
        ("Chaos #1: Hindmata Flooded", True),
    ]:
        res = run_golden_scenario(hindmata_flooded=flooded)
        bundle = res["bundle"]
        print(f"\n[{label}]")
        print(
            f"{'Rank':<4} {'Hospital':<12} {'ETA Range (mid)':<18} {'c':<6} "
            f"{'P_ready':<8} {'D':<5} {'W':<5} {'E[T]':<8} {'Confidence'}"
        )
        print("-" * 82)
        for row in bundle.ranked:  # type: ignore[attr-defined]
            eta_str = (
                f"{int(row.eta.range_low_min)}-{int(row.eta.range_high_min)} "
                f"({int(row.eta.mid_min)})"
            )
            print(
                f"#{row.rank:<3} {row.hospital.short_label:<12} {eta_str:<18} "
                f"{row.evaluation.confidence:<6.2f} {row.evaluation.p_ready:<8.2f} "
                f"{int(row.hospital.detour_penalty_min):<5} "
                f"{int(row.hospital.door_to_treatment_min):<5} "
                f"{row.expected_time_min:<8.1f} {row.evaluation.confidence_band}"
            )
        print(
            f"Recommended: {bundle.ranked[0].hospital.short_label} | "  # type: ignore[attr-defined]
            f"Saved vs Nearest: {bundle.time_saved_vs_nearest_min:.1f} min | "  # type: ignore[attr-defined]
            f"Margin to next best: {bundle.margin_to_next_best_min:.1f} min"  # type: ignore[attr-defined]
        )


if __name__ == "__main__":
    main()
