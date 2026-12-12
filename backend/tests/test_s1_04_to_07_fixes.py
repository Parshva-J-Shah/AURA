from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from app.config import get_settings
from app.main import create_app
from scripts.seed import seed_database


@pytest.mark.asyncio
async def test_s1_06_reset_clears_selected_case_hospital_and_latest_benchmark(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S1-06: reset/scenario load restore default selected IDs and clear benchmark."""
    db_path = tmp_path / "qa_s1_06.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        container = app.state.container
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Create a second emergency so backend selected_case_id leaves case-demo-01
            create_resp = await client.post(
                "/v1/cases",
                json={
                    "condition": "stroke",
                    "location_name": "Dadar TT",
                    "lat": 19.0176,
                    "lng": 72.8428,
                    "severity": "critical",
                },
            )
            assert create_resp.status_code == 200
            new_case_id = create_resp.json()["case"]["id"]
            assert new_case_id != "case-demo-01"
            assert container.world.selected_case_id == new_case_id

            # Seed an adverse benchmark snapshot that should not leak past reset
            bench_resp = await client.post(
                "/v1/benchmark/run",
                json={
                    "total_cases": 100,
                    "prealert_door_saving_min": -15.0,
                    "true_ready_live_prob": 0.2,
                    "true_ready_stale_prob": 0.62,
                },
            )
            assert bench_resp.status_code == 200
            assert container.benchmark_manager.latest_result is not None

            # Reset simulation and confirm default IDs + cleared benchmark cache
            reset_resp = await client.post("/v1/sim/reset?seed=202604")
            assert reset_resp.status_code == 200
            assert container.benchmark_manager.latest_result is None

            state_resp = await client.get("/v1/sim/state")
            assert state_resp.status_code == 200
            payload = state_resp.json()["syncable_state"]["payload"]
            assert payload["selectedCaseId"] == "case-demo-01"
            assert payload["selectedHospitalId"] == "hosp-b"

            # Recommending for restored selectedCaseId must return 200 (never 404 for deleted case)
            rec_resp = await client.post(f"/v1/cases/{payload['selectedCaseId']}/recommend")
            assert rec_resp.status_code == 200

            # Scenario load also keeps valid selected_case_id and clears latest benchmark
            container.benchmark_manager.latest_result = {"stale": True}
            scen_resp = await client.post("/v1/scenarios/ghatkopar-golden/load")
            assert scen_resp.status_code == 200
            assert container.benchmark_manager.latest_result is None
            assert container.world.selected_case_id == "case-demo-01"
            assert container.world.selected_hospital_id == "hosp-b"


@pytest.mark.asyncio
async def test_s1_07_crew_offline_endpoint_idempotent_with_crew_sync(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S1-07: {offline: false} after crew sync is idempotent and stays online."""
    db_path = tmp_path / "qa_s1_07.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Enter tunnel offline explicitly
            off_resp = await client.post(
                "/v1/ambulances/amb-108-01/offline",
                json={"offline": True, "mode": "tunnel"},
            )
            assert off_resp.status_code == 200
            assert off_resp.json()["ambulance"]["offline_mode"] is True

            # Repeating {offline: true} is idempotent
            off_repeat = await client.post(
                "/v1/ambulances/amb-108-01/offline",
                json={"offline": True, "mode": "tunnel"},
            )
            assert off_repeat.status_code == 200
            assert off_repeat.json()["ambulance"]["offline_mode"] is True

            # Flush queued position update via /v1/crew/sync (sets offline_mode=False)
            sync_resp = await client.post(
                "/v1/crew/sync",
                json={
                    "ambulance_id": "amb-108-01",
                    "events": [
                        {
                            "client_ts": 100.5,
                            "client_seq": 1,
                            "idempotency_key": "test-s1-07-pos-1",
                            "event_type": "position",
                            "case_id": "case-demo-01",
                            "ambulance_id": "amb-108-01",
                            "payload": {"action": "confirm_go", "lat": 19.08, "lng": 72.9},
                        }
                    ],
                },
            )
            assert sync_resp.status_code == 200

            # Subsequent {offline: false} call must stay ONLINE (not flip back offline)
            reconcile_resp = await client.post(
                "/v1/ambulances/amb-108-01/offline",
                json={"offline": False, "mode": "tunnel"},
            )
            assert reconcile_resp.status_code == 200
            amb_json = reconcile_resp.json()["ambulance"]
            assert amb_json["offline_mode"] is False
            assert amb_json["extrapolated"] is False
            assert amb_json["connectivity"] == "online"

            # Verify /v1/ambulances reflects online status cleanly
            list_resp = await client.get("/v1/ambulances")
            assert list_resp.status_code == 200
            amb_listed = next(a for a in list_resp.json()["ambulances"] if a["id"] == "amb-108-01")
            assert amb_listed["offline_mode"] is False

            # Bodyless POST remains backwards-compatible as a toggle
            toggle_resp = await client.post("/v1/ambulances/amb-108-01/offline")
            assert toggle_resp.status_code == 200
            assert toggle_resp.json()["ambulance"]["offline_mode"] is True
