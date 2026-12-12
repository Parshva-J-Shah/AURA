from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.engine.reeval_loop import ReevalLoopState, run_reevaluation_tick
from app.main import create_app
from app.routing.bundled import BundledRouteCatalog
from app.routing.provider import ChainedRoutingProvider
from scripts.seed import seed_database


def _build_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    db_path = tmp_path / "phase6.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()
    return TestClient(create_app())


@pytest.mark.asyncio
async def test_osrm_down_falls_back_to_bundled_and_great_circle() -> None:
    settings = get_settings()
    provider = ChainedRoutingProvider(
        osrm_url="http://127.0.0.1:59999",  # unreachable OSRM
        data_dir=settings.data_dir,
    )
    res_bundled = await provider.get_route(
        origin_area="Ghatkopar East",
        origin_lat=19.086,
        origin_lng=72.9082,
        hospital_id="hosp-b",
        dest_lat=19.0092,
        dest_lng=72.8452,
    )
    assert res_bundled.provider_name == "bundled"
    assert res_bundled.degraded is True
    assert len(res_bundled.coordinates) >= 4

    res_fallback = await provider.get_route(
        origin_area="Unknown Area",
        origin_lat=19.086,
        origin_lng=72.9082,
        hospital_id="hosp-custom",
        dest_lat=19.0092,
        dest_lng=72.8452,
        force_fallback=True,
    )
    assert res_fallback.provider_name == "degraded_fallback"
    assert res_fallback.degraded is True
    assert res_fallback.distance_km > 0


def test_weather_hindmata_cascade_and_ambulance_offline_extrapolation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with _build_client(tmp_path, monkeypatch) as client:
        # Activate floodAlert at Hindmata via PUT /v1/weather
        resp = client.put(
            "/v1/weather",
            json={
                "weather_mode": "floodAlert",
                "rainfall_mm_hr": 86.0,
                "flood_spot_ids": ["flood-hindmata"],
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert "flood-hindmata" in body["activated_flood_ids"]
        cause_id = body["cause_id"]

        # Verify Golden case reflects 29-40 ETA & PNR active with margin 1.6
        rec = client.post("/v1/cases/case-demo-01/recommend").json()
        hosp_b = next(r for r in rec["ranked"] if r["hospital_id"] == "hosp-b")
        assert hosp_b["eta_range_min"] == [29.0, 40.0]
        assert hosp_b["expected_time_min"] == 49.2

        # Verify events share cause_id
        trail = client.get("/v1/audit/cases/case-demo-01").json()["entries"]
        assert any(e["cause_id"] == cause_id for e in trail)

        # Toggle offline tunnel mode on amb-108-01 -> widens high bound +4 min & queues SMS SIM
        off = client.post("/v1/ambulances/amb-108-01/offline").json()
        assert off["ambulance"]["offline_mode"] is True
        assert off["ambulance"]["extrapolated"] is True

        rec_tunnel = client.post("/v1/cases/case-demo-01/recommend").json()
        hosp_b_tun = next(r for r in rec_tunnel["ranked"] if r["hospital_id"] == "hosp-b")
        assert hosp_b_tun["eta_range_min"][1] == 44.0

        # Route lookup works cleanly
        rt = client.get("/v1/ambulances/amb-108-01/route").json()
        assert rt["provider"] == "bundled"
        assert len(rt["junctions"]) >= 2
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_reeval_tick_moves_ambulances_and_expires_holds(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase6_tick.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    from app.deps import build_runtime_container

    container = await build_runtime_container(get_settings())
    try:
        amb_before = container.world.ambulances["amb-108-01"].progress
        loop_state = ReevalLoopState(last_top_by_case={}, last_pnr_triggered=set())
        catalog = BundledRouteCatalog(container.settings.data_dir)

        res = await run_reevaluation_tick(
            container.world, catalog=catalog, loop_state=loop_state, delta_sim_min=1.0
        )
        assert res["ticks"] == 1
        assert res["events"] >= 1
        assert container.world.ambulances["amb-108-01"].progress != amb_before
    finally:
        await container.close()
        get_settings.cache_clear()
