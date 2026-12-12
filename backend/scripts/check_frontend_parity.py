from __future__ import annotations

import json
import shutil
import subprocess
from typing import Any

from app.cities.loader import load_city_pack
from app.config import BACKEND_ROOT, get_settings
from app.engine.ranking import rank_hospitals_for_case
from app.engine.rng import Mulberry32
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.schemas import (
    ConditionType,
    EngineAssumptionsModel,
    FloodSpotModel,
    HospitalModel,
    WeatherMode,
)

REPO_ROOT = BACKEND_ROOT.parent


def generate_50_parity_cases() -> list[dict[str, Any]]:
    """Create 50 seeded deterministic test cases spanning all 5 conditions and city hours."""
    rng = Mulberry32(990123)
    conditions = ["cardiac", "stroke", "trauma", "obstetric", "breathing"]
    weathers = ["clear", "overcast", "heavyRain", "floodAlert"]
    areas = [
        ("Ghatkopar East", 19.086, 72.9082),
        ("Kurla West", 19.0728, 72.8806),
        ("Dadar West", 19.021, 72.8398),
        ("Andheri West", 19.1197, 72.8465),
        ("Bhandup West", 19.142, 72.937),
    ]
    cases: list[dict[str, Any]] = []
    for i in range(50):
        cond = rng.pick_random(conditions)
        weather = rng.pick_random(weathers)
        area, lat, lng = rng.pick_random(areas)
        hour = int(rng.rand_between(0, 24)) % 24
        rain = 0.0 if weather in ("clear", "overcast") else round(rng.rand_between(25.0, 95.0), 1)
        hindmata_flooded = weather == "floodAlert" or (rain > 70.0)
        sim_t = round(100.0 + rng.rand_between(0.0, 25.0), 1)
        cases.append(
            {
                "case_id": f"parity-{i + 1:02d}",
                "condition": cond,
                "originArea": area,
                "originLat": lat,
                "originLng": lng,
                "hourOfDay": hour,
                "weatherMode": weather,
                "rainfallMmHr": rain,
                "hindmataFlooded": hindmata_flooded,
                "simTimeMin": sim_t,
                "isGoldenScenario": False,
            }
        )
    return cases


def ensure_parity_fixture() -> list[dict[str, Any]]:
    settings = get_settings()
    path = settings.fixtures_dir / "parity_50_cases.json"
    if not path.exists():
        cases = generate_50_parity_cases()
        path.write_text(json.dumps(cases, indent=2), encoding="utf-8")
        return cases
    data: list[dict[str, Any]] = json.loads(path.read_text(encoding="utf-8"))
    return data


def _run_frontend_ts_engine_readonly(cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Execute the frozen frontend src/engine/TypeScript modules in read-only memory pipe
    using repo esbuild + node without editing or creating any file in src/.
    """
    esbuild_exe = REPO_ROOT / "node_modules" / ".bin" / "esbuild.cmd"
    if not esbuild_exe.exists():
        esbuild_exe = REPO_ROOT / "node_modules" / ".bin" / "esbuild"
    if not esbuild_exe.exists():
        raise RuntimeError(f"esbuild binary not found at {esbuild_exe}")

    ts_harness = f"""
import hospitalsRaw from './src/data/hospitals.json';
import floodSpotsRaw from './src/data/floodSpots.json';
import {{ DEFAULT_ASSUMPTIONS }} from './src/engine/scenarios';
import {{ rankHospitalsForCase }} from './src/engine/router';

const cases = {json.dumps(cases)};
const results = cases.map((c) => {{
  const floods = (floodSpotsRaw as any[]).map((f) => ({{
    ...f,
    flooded: c.hindmataFlooded && f.id === 'flood-hindmata',
  }}));
  const ranked = rankHospitalsForCase({{
    hospitals: hospitalsRaw as any,
    condition: c.condition,
    originArea: c.originArea,
    originLat: c.originLat,
    originLng: c.originLng,
    hourOfDay: c.hourOfDay,
    weatherMode: c.weatherMode,
    rainfallMmHr: c.rainfallMmHr,
    floodSpots: floods,
    holds: [],
    simTimeMin: c.simTimeMin,
    caseId: c.case_id,
    isGoldenScenario: Boolean(c.isGoldenScenario),
    assumptions: DEFAULT_ASSUMPTIONS,
  }});
  const top = ranked[0];
  return {{
    case_id: c.case_id,
    top_hospital: top.hospital.id,
    p_ready: top.evaluation.readinessProbabilityEquivalent,
    expected_t: top.expectedTimeMin,
    all: ranked.map((r) => ({{ id: r.hospital.id, et: r.expectedTimeMin }})),
  }};
}});
console.log(JSON.stringify(results));
"""
    bundled = subprocess.run(  # noqa: S603
        [
            str(esbuild_exe),
            "--bundle",
            "--platform=node",
            "--format=esm",
            "--loader=ts",
            f"--sourcefile={(REPO_ROOT / 'parity_harness.ts')}",
        ],
        cwd=str(REPO_ROOT),
        input=ts_harness,
        text=True,
        capture_output=True,
        check=True,
    )
    node_exe = shutil.which("node") or "node"
    executed = subprocess.run(  # noqa: S603
        [node_exe, "--input-type=module"],
        cwd=str(REPO_ROOT),
        input=bundled.stdout,
        text=True,
        capture_output=True,
        check=True,
    )
    out: list[dict[str, Any]] = json.loads(executed.stdout)
    return out


def check_parity(tolerance_min: float = 0.1) -> dict[str, Any]:
    cases = ensure_parity_fixture()
    city = load_city_pack("mumbai")
    hospitals = [HospitalModel.model_validate(h) for h in load_osm_hospitals_snapshot()]
    base_floods = [FloodSpotModel.model_validate(f) for f in load_flood_spots_geojson()]
    assumptions = EngineAssumptionsModel()

    ts_results = _run_frontend_ts_engine_readonly(cases)
    ts_by_id = {r["case_id"]: r for r in ts_results}

    canonical_diffs: list[dict[str, Any]] = []
    raw_c_mismatches: list[dict[str, Any]] = []
    max_canonical_delta = 0.0
    max_raw_c_delta = 0.0

    for c in cases:
        floods = [
            f.model_copy(
                update={"flooded": bool(c["hindmataFlooded"] and f.id == "flood-hindmata")}
            )
            for f in base_floods
        ]
        # 1. Canonical Section 6 (intermediate ROUND_HALF_UP on c before p_ready)
        bundle_canon = rank_hospitals_for_case(
            hospitals=hospitals,
            condition=ConditionType(c["condition"]),
            origin_area=c["originArea"],
            origin_lat=float(c["originLat"]),
            origin_lng=float(c["originLng"]),
            hour_of_day=int(c["hourOfDay"]),
            weather_mode=WeatherMode(c["weatherMode"]),
            rainfall_mm_hr=float(c["rainfallMmHr"]),
            flood_spots=floods,
            holds=[],
            sim_time_min=float(c["simTimeMin"]),
            case_id=c["case_id"],
            city_pack=city,
            assumptions=assumptions,
            is_golden_scenario=bool(c.get("isGoldenScenario", False)),
            use_raw_c_for_p=False,
        )
        # 2. Frontend-matching mode (unrounded c -> computeReadiness) isolating float delta only
        bundle_raw = rank_hospitals_for_case(
            hospitals=hospitals,
            condition=ConditionType(c["condition"]),
            origin_area=c["originArea"],
            origin_lat=float(c["originLat"]),
            origin_lng=float(c["originLng"]),
            hour_of_day=int(c["hourOfDay"]),
            weather_mode=WeatherMode(c["weatherMode"]),
            rainfall_mm_hr=float(c["rainfallMmHr"]),
            flood_spots=floods,
            holds=[],
            sim_time_min=float(c["simTimeMin"]),
            case_id=c["case_id"],
            city_pack=city,
            assumptions=assumptions,
            is_golden_scenario=bool(c.get("isGoldenScenario", False)),
            use_raw_c_for_p=True,
        )
        ts_top = ts_by_id[c["case_id"]]
        py_canon = bundle_canon.ranked[0]
        py_raw = bundle_raw.ranked[0]

        delta_canon = round(abs(py_canon.expected_time_min - float(ts_top["expected_t"])), 3)
        delta_raw = round(abs(py_raw.expected_time_min - float(ts_top["expected_t"])), 3)
        max_canonical_delta = max(max_canonical_delta, delta_canon)
        max_raw_c_delta = max(max_raw_c_delta, delta_raw)

        if delta_canon > tolerance_min or py_canon.hospital.id != ts_top["top_hospital"]:
            canonical_diffs.append(
                {
                    "case_id": c["case_id"],
                    "py_top": py_canon.hospital.id,
                    "ts_top": ts_top["top_hospital"],
                    "py_et": py_canon.expected_time_min,
                    "ts_et": ts_top["expected_t"],
                    "delta": delta_canon,
                    "note": (
                        "Section 6 mandates intermediate ROUND_HALF_UP on c before p_ready; "
                        "frontend twin.ts keeps raw c."
                    ),
                }
            )
        if delta_raw > tolerance_min or py_raw.hospital.id != ts_top["top_hospital"]:
            raw_c_mismatches.append(
                {
                    "case_id": c["case_id"],
                    "py_top": py_raw.hospital.id,
                    "ts_top": ts_top["top_hospital"],
                    "py_et": py_raw.expected_time_min,
                    "ts_et": ts_top["expected_t"],
                    "delta": delta_raw,
                }
            )

    return {
        "checked_cases": len(cases),
        "tolerance_min": tolerance_min,
        "algorithmic_parity_ok": len(raw_c_mismatches) == 0,
        "max_algorithmic_delta_min": max_raw_c_delta,
        "algorithmic_mismatches": raw_c_mismatches,
        "canonical_rounding_diffs_count": len(canonical_diffs),
        "max_canonical_delta_min": max_canonical_delta,
        "canonical_rounding_diffs": canonical_diffs,
        "ok": len(raw_c_mismatches) == 0,
    }


def main() -> None:
    report = check_parity(tolerance_min=0.1)
    print(json.dumps(report, indent=2))
    if not report["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
