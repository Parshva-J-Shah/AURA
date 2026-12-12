from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app
from scripts.replay import run_deterministic_replay
from scripts.seed import seed_database


@pytest.mark.asyncio
async def test_identical_seed_and_commands_yield_exact_same_chain_hash() -> None:
    hash1, count1 = await run_deterministic_replay(202604)
    hash2, count2 = await run_deterministic_replay(202604)
    assert count1 == count2
    assert count1 >= 10
    assert hash1 == hash2


def test_golden_chaos_cascade_and_all_six_scenarios(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase10_chaos.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    with TestClient(create_app()) as client:
        # Verify all 6 scenarios load cleanly
        sc_list = client.get("/v1/scenarios").json()["scenarios"]
        assert len(sc_list) == 6
        for sc in sc_list:
            r = client.post(f"/v1/scenarios/{sc['id']}/load")
            assert r.status_code == 200

        # Reset back to ghatkopar-golden and execute Golden 3-step chaos chain
        client.post("/v1/sim/reset?seed=202604")

        # Chaos #1: Hindmata flooded -> cause_id cascade + B=49.2m, margin=1.6m
        c1 = client.post("/v1/chaos/hindmata_flooded")
        assert c1.status_code == 200
        b1 = c1.json()
        assert "flood.zone_activated" in b1["emitted_types"]
        assert "eta.widened" in b1["emitted_types"]
        assert "pnr.approaching" in b1["emitted_types"]
        trail = client.get("/v1/audit/cases/case-demo-01").json()["entries"]
        assert len([e for e in trail if e["cause_id"] == b1["cause_id"]]) >= 4

        # Chaos #2: Second cardiac emergency -> Soft-Hold conflict blocks hosp-b double booking
        c2 = client.post("/v1/chaos/second_emergency")
        assert c2.status_code == 200
        holds = client.get("/v1/holds?hospital_id=hosp-b").json()["holds"]
        assert any(h["status"] == "conflict" for h in holds)
        sec_case = client.get("/v1/cases/case-cardiac-second").json()["case"]
        assert sec_case["primary_hospital_id"] == "hosp-c"

        # Chaos #3: Hospital B cath lab unavailable -> Twin-Lock diverts demo-01 to Hospital C
        c3 = client.post("/v1/chaos/hospital_b_cath_unavailable")
        assert c3.status_code == 200
        assert "backup.activated" in c3.json()["emitted_types"]
        demo = client.get("/v1/cases/case-demo-01").json()["case"]
        assert demo["primary_hospital_id"] == "hosp-c"

        # Audit verify remains 100% intact across all chaos events
        ver = client.get("/v1/audit/verify").json()
        assert ver["ok"] is True
    get_settings.cache_clear()
