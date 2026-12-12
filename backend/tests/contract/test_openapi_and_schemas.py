from __future__ import annotations

import asyncio
import json
from pathlib import Path

import jsonschema
import pytest
import schemathesis
from fastapi.testclient import TestClient

from app.cities.loader import load_city_pack
from app.config import get_settings
from app.engine.ranking import rank_hospitals_for_case
from app.main import create_app
from app.models.schemas import (
    ConditionType,
    EngineAssumptionsModel,
    FloodSpotModel,
    HospitalModel,
    WeatherMode,
)
from scripts.gen_integration import generate_all_artifacts
from scripts.seed import seed_database


def test_pune_config_only_city_demo_runs_unchanged() -> None:
    pune = load_city_pack("pune_demo")
    assert pune.city_id == "pune_demo"
    assert pune.demo_only is True

    # Two illustrative Pune hospitals using exact same engine functions without edits
    pune_hospitals = [
        HospitalModel(
            id="pune-sassoon",
            name="Sassoon Hospital (Config-Only Demo · SIM)",
            shortLabel="Sassoon",
            area="Station Road",
            lat=18.526,
            lng=73.871,
            type="BMC",
            capabilities={"cathLab": True, "cardiologist": True, "CCU": True},
            capacity={"cathLab": 1},
            confirmedUse={"cathLab": 0},
            feedStatus="stale",
            doorToTreatmentMin=20.0,
            detourPenaltyMin=20.0,
        ),
        HospitalModel(
            id="pune-ruby",
            name="Ruby Hall Clinic (Config-Only Demo · SIM)",
            shortLabel="Ruby Hall",
            area="Bund Garden",
            lat=18.533,
            lng=73.877,
            type="trust",
            capabilities={"cathLab": True, "cardiologist": True, "CCU": True},
            capacity={"cathLab": 2},
            confirmedUse={"cathLab": 0},
            feedStatus="live",
            doorToTreatmentMin=14.0,
            detourPenaltyMin=14.0,
        ),
    ]
    floods = [
        FloodSpotModel(
            id=fs.id,
            name=fs.name,
            ward=fs.ward,
            lat=fs.lat,
            lng=fs.lng,
            radiusMeters=fs.radius_meters,
            severityWeight=fs.severity_weight,
            flooded=True,
            simPenaltyMin=fs.sim_penalty_min,
        )
        for fs in pune.flood_spots
    ]
    bundle = rank_hospitals_for_case(
        hospitals=pune_hospitals,
        condition=ConditionType.CARDIAC,
        origin_area="Pune Station",
        origin_lat=18.5289,
        origin_lng=73.8744,
        hour_of_day=18,
        weather_mode=WeatherMode.HEAVY_RAIN,
        rainfall_mm_hr=60.0,
        flood_spots=floods,
        holds=[],
        sim_time_min=100.0,
        case_id="case-pune-demo",
        city_pack=pune,
        assumptions=EngineAssumptionsModel(seed=411001),
    )
    assert len(bundle.ranked) == 2


def test_timemachine_counterfactual_playground_and_schemas(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase14_15.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    generated = generate_all_artifacts()
    assert Path(generated["api_types_ts"]).exists()
    ev_schema = json.loads(Path(generated["event_envelope"]).read_text(encoding="utf-8"))
    bus_schema = json.loads(Path(generated["frontend_bus_event"]).read_text(encoding="utf-8"))

    app = create_app()
    # Schemathesis OpenAPI schema load verification
    schema_obj = schemathesis.openapi.from_asgi("/openapi.json", app)
    assert len(schema_obj.raw_schema["paths"]) >= 30

    with TestClient(app) as client:
        # 1. Playground HTML & published schemas endpoint
        pg = client.get("/playground")
        assert pg.status_code == 200
        assert "AURA Backend API & Event Playground" in pg.text
        assert client.get("/v1/schemas/event-envelope.json").status_code == 200
        assert client.get("/v1/schemas/frontend-bus-event.json").status_code == 200

        # 2. Trigger Hindmata chaos then verify Time Machine reconstruction & counterfactual fork
        client.post("/v1/chaos/hindmata_flooded")
        seq_now = client.get("/v1/admin/stats").json()["events_total"]

        tm_before = client.get("/v1/timemachine/state?seq=3").json()
        assert tm_before["flooded_spots"] == []
        tm_after = client.get(f"/v1/timemachine/state?seq={seq_now}").json()
        assert "flood-hindmata" in tm_after["flooded_spots"]

        fork = client.post(
            "/v1/timemachine/fork",
            json={"seq": 3, "case_id": "case-demo-01", "decision": "go_nearest"},
        )
        assert fork.status_code == 200
        fbody = fork.json()
        assert fbody["outcome_label"] == "simulation outcome"
        assert fbody["aura_branch"]["hospital_id"] == "hosp-b"
        assert fbody["counterfactual_branch"]["hospital_id"] == "hosp-a"
        assert fbody["time_difference_min"] == 8.6

        # 3. Validate live WS frames against published JSON Schemas
        with client.websocket_connect("/ws?since_seq=1&format=native") as ws:
            frame = ws.receive_json()
            jsonschema.validate(instance=frame, schema=ev_schema)
        with client.websocket_connect("/ws?since_seq=1&format=bus") as ws_bus:
            bus_frame = ws_bus.receive_json()
            jsonschema.validate(instance=bus_frame, schema=bus_schema)
    get_settings.cache_clear()
