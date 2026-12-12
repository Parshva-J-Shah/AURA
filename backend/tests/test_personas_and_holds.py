from __future__ import annotations

import asyncio
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.deps import build_runtime_container
from app.engine.pnr import compute_pnr_plan
from app.engine.reliability import compute_reliability_r
from app.engine.twinlock import evaluate_twin_lock
from app.main import create_app
from app.routing.bundled import BundledRouteCatalog
from app.sim.feed_daemon import run_feed_daemon_pulse
from app.sim.responders import run_simulated_responders_step
from scripts.seed import seed_database


@pytest.mark.asyncio
async def test_concurrent_last_slot_race_one_wins_one_409(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase7_race.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        # Free hosp-b's existing hold so 2 fresh cases race concurrently for the single cathLab slot
        container = app.state.container
        container.world.release_holds_for_case("case-demo-01", "race_setup")

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r1, r2 = await asyncio.gather(
                client.post(
                    "/v1/holds",
                    json={
                        "case_id": "case-race-1",
                        "hospital_id": "hosp-b",
                        "ambulance_id": "amb-r1",
                        "resource": "cath_lab",
                    },
                ),
                client.post(
                    "/v1/holds",
                    json={
                        "case_id": "case-race-2",
                        "hospital_id": "hosp-b",
                        "ambulance_id": "amb-r2",
                        "resource": "cath_lab",
                    },
                ),
            )

            codes = sorted([r1.status_code, r2.status_code])
            assert codes == [200, 409]
            loser = r1 if r1.status_code == 409 else r2
            lbody = loser.json()
            assert lbody["override_allowed"] is True
            assert len(lbody["next_best"]) >= 1
    get_settings.cache_clear()


def test_twinlock_flags_unconfirmed_backup_when_stale(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase7_bkp.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    with TestClient(create_app()) as client:
        container = client.app.state.container  # type: ignore[attr-defined]
        # Make Hospital C's cathLab claim stale (> 20 min old) -> must be UNCONFIRMED_BACKUP
        hosp_c = container.world.hospitals["hosp-c"]
        hosp_c.claims = [c.model_copy(update={"timestamp_min": 50.0}) for c in hosp_c.claims]

        bundle, _ = container.world.evaluate_case("case-demo-01")
        tl = evaluate_twin_lock(
            ranked=bundle.ranked,
            pnr_threshold_min=3.0,
            assigned_backup_id="hosp-c",
        )
        assert tl.backup is not None
        assert tl.backup.hospital.id == "hosp-c"
        assert tl.backup_status == "UNCONFIRMED_BACKUP"
        assert tl.backup_warning is not None
        assert "UNCONFIRMED_BACKUP" in tl.backup_warning

        # Verify PNR junction calculation returns valid junctions along ghatkopar->hosp-b
        catalog = BundledRouteCatalog(container.settings.data_dir)
        rt = catalog.get_by_key("ghatkopar->hosp-b")
        assert rt is not None
        pnr = compute_pnr_plan(
            junctions=catalog.extract_junctions(rt),
            ambulance_progress=0.70,
            primary_hospital=container.world.hospitals["hosp-b"],
            backup_hospital=hosp_c,
            theta_min=3.0,
        )
        assert pnr.pnr_junction is not None
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_personas_feed_daemon_and_reliability_learning(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase8_sim.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    container = await build_runtime_container(get_settings())
    try:
        w = container.world
        # Advance sim clock past slow delay so responders fire
        w.clock.set_time(105.0)
        actions = await run_simulated_responders_step(w)
        assert len(actions) >= 1

        pulse = await run_feed_daemon_pulse(w)
        assert pulse["refreshed"] + pulse["dropped"] >= 1

        # Reliable hospital vs overclaimer r divergence
        fortis = w.hospitals["hosp-fortis"]
        r_for = compute_reliability_r(
            fortis.reliability_stats.confirmed, fortis.reliability_stats.contradicted
        )
        hosp_b = w.hospitals["hosp-b"]
        r_b = compute_reliability_r(
            hosp_b.reliability_stats.confirmed, hosp_b.reliability_stats.contradicted
        )
        assert 0.30 <= r_for <= 0.98
        assert 0.30 <= r_b <= 0.98
        assert r_b > r_for
    finally:
        await container.close()
        get_settings.cache_clear()
