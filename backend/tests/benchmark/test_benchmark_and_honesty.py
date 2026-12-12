from __future__ import annotations

import asyncio
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app
from scripts.seed import seed_database


@pytest.mark.asyncio
async def test_benchmark_1000_cases_fast_and_honest_loss_reporting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase12_bench.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            t0 = time.perf_counter()
            res = await client.post("/v1/benchmark/run", json={"total_cases": 1000})
            elapsed = time.perf_counter() - t0
            assert res.status_code == 200
            body = res.json()
            assert elapsed < 10.0
            assert body["totalCases"] == 1000
            assert len(body["policies"]) == 3
            assert len(body["coverageStress"]) == 3
            assert len(body["ablation"]) == 5

            # Honesty test: adverse assumptions (pre-alert worsens delay, stale more reliable)
            adverse = await client.post(
                "/v1/benchmark/run",
                json={
                    "total_cases": 200,
                    "prealert_door_saving_min": -12.0,
                    "true_ready_live_prob": 0.25,
                    "true_ready_stale_prob": 0.95,
                },
            )
            assert adverse.status_code == 200
            adv_body = adverse.json()
            assert adv_body["auraWon"] is False
            assert adv_body["auraDeltaVsNearestMin"] < 0.0
    get_settings.cache_clear()


def test_analytics_kpis_all_18_charts_and_crossfilter(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase11_analytics.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    with TestClient(create_app()) as client:
        client.post("/v1/benchmark/run", json={"total_cases": 150})
        kpis = client.get("/v1/kpis?condition=cardiac").json()
        assert len(kpis["kpis"]) == 10
        assert kpis["active_filters"]["condition"] == "cardiac"

        for cid in range(1, 19):
            ch = client.get(f"/v1/analytics/charts/{cid}?city_state=monsoon")
            assert ch.status_code == 200
            cbody = ch.json()
            assert cbody["active_filters"]["city_state"] == "monsoon"
            if cbody["sim"]:
                assert cbody["title"].endswith("(simulation result)")

        grid = client.get(
            "/v1/analytics/cases?condition=cardiac&limit=20&sort_by=auraTimeMin&sort_dir=asc"
        ).json()
        assert grid["total"] >= 1
        assert all(row["condition"] == "cardiac" for row in grid["rows"])
    get_settings.cache_clear()
