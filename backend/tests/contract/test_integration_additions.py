from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app


def test_phase5_integration_additions(tmp_path, monkeypatch, request) -> None:
    test_db = (tmp_path / "aura-test.db").as_posix()
    monkeypatch.setenv("AURA_DATABASE_URL", f"sqlite+aiosqlite:///{test_db}")
    get_settings.cache_clear()
    request.addfinalizer(get_settings.cache_clear)
    app = create_app()
    with TestClient(app) as client:
        # 1. PUT /v1/sim/hour updates hour_of_day & projects timeline/auditLog
        res_hour = client.put("/v1/sim/hour", json={"hour_of_day": 9})
        assert res_hour.status_code == 200
        assert res_hour.json()["hour_of_day"] == 9

        # 2. POST /v1/cases/{id}/disclosure unlocks tier and projects to syncable_state.timeline
        res_disc = client.post("/v1/cases/case-demo-01/disclosure", json={"tier": 2})
        assert res_disc.status_code == 200
        assert res_disc.json()["disclosure_tier"] == 2

        sim_state = client.get("/v1/sim/state")
        assert sim_state.status_code == 200
        sync_payload = sim_state.json()["syncable_state"]["payload"]
        assert sync_payload["hourOfDay"] == 9
        demo_case = next(c for c in sync_payload["cases"] if c["id"] == "case-demo-01")
        assert demo_case["disclosureTier"] == 2
        assert len(demo_case["timeline"]) >= 1
        assert len(sync_payload["auditLog"]) >= 1

        # 3. 409 Conflict carries reason_code for i18n
        c2 = client.post(
            "/v1/cases",
            json={
                "condition": "cardiac",
                "location_name": "Kurla West",
                "lat": 19.072,
                "lng": 72.882,
                "severity": "critical",
            },
        )
        assert c2.status_code == 200
        new_id = c2.json()["case"]["id"]
        res_hold = client.post(
            "/v1/holds",
            json={"case_id": new_id, "hospital_id": "hosp-b", "resource": "cathLab"},
        )
        assert res_hold.status_code == 409
        assert res_hold.json()["reason_code"] == "HOLD_SLOT_CONFLICT"

        # 4. Deterministic POST /v1/sim/replay matches across identical seeded runs
        r1 = client.post("/v1/sim/replay?seed=202604")
        assert r1.status_code == 200
        tip1 = r1.json()["chain_tip"]
        r2 = client.post("/v1/sim/replay?seed=202604")
        assert r2.status_code == 200
        assert r2.json()["chain_tip"] == tip1
        assert r2.json()["matched"] is True

        # Leave default seeded baseline clean
        client.post("/v1/sim/reset?seed=202604")
