from __future__ import annotations

import asyncio
import contextlib
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.config import get_settings
from app.engine.state_machine import assert_transition_allowed
from app.main import create_app
from app.models.errors import AuraError
from app.models.schemas import CaseState, ResourceKey
from scripts.seed import seed_database


def _assert_no_overbooking_from_sync(sync_payload: dict[str, Any]) -> None:
    """Invariant: confirmedUse + active holds <= capacity for every hospital resource."""
    hospitals = sync_payload.get("hospitals", [])
    holds = sync_payload.get("holds", [])
    for hosp in hospitals:
        hid = hosp["id"]
        capacity = hosp.get("capacity", {})
        confirmed_use = hosp.get("confirmedUse", {})
        for res, cap in capacity.items():
            used = int(confirmed_use.get(res, 0))
            active_holds = sum(
                1
                for hold in holds
                if hold.get("hospitalId") == hid
                and hold.get("resource") == res
                and hold.get("status") == "active"
            )
            assert used + active_holds <= int(cap), (
                f"Overbooking at {hid}.{res}: used={used} + active={active_holds} > cap={cap}"
            )


@pytest.mark.asyncio
async def test_s0_cath_unavailable_never_overbooks_across_ws_and_http(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S0-01: chaos cascade & concurrent /v1/sim/state polling never overbook."""
    db_path = tmp_path / "qa_s0_ws_http.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        container = app.state.container
        w = container.world
        sub = container.bus.subscribe(
            role="dispatcher",
            channels={"global", "cases", "hospitals", "holds", "chaos", "weather"},
            format_mode="bus",
        )
        observed_events: list[str] = []
        bus_overbook_errors: list[str] = []

        async def watch_bus_events() -> None:
            while True:
                item = await sub.queue.get()
                if item is None:
                    break
                ev_type = (
                    item.get("type")
                    if isinstance(item, dict)
                    else getattr(item, "type", "unknown")
                )
                observed_events.append(str(ev_type))
                try:
                    _assert_no_overbooking_from_sync(
                        w.build_frontend_syncable_state()["payload"]
                    )
                except AssertionError as exc:
                    bus_overbook_errors.append(f"During {ev_type}: {exc}")

        watcher = asyncio.create_task(watch_bus_events())
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                reset_resp = await client.post("/v1/sim/reset?seed=202604")
                assert reset_resp.status_code == 200

                # Concurrent chaos trigger + burst GET /v1/sim/state polling
                chaos_task = client.post("/v1/chaos/hospital_b_cath_unavailable")
                poll_tasks = [client.get("/v1/sim/state") for _ in range(12)]
                results = await asyncio.gather(chaos_task, *poll_tasks)

                chaos_resp = results[0]
                assert chaos_resp.status_code == 200
                for poll_resp in results[1:]:
                    assert poll_resp.status_code == 200
                    _assert_no_overbooking_from_sync(
                        poll_resp.json()["syncable_state"]["payload"]
                    )

                final_snap = (await client.get("/v1/sim/state")).json()
                final_state = final_snap["syncable_state"]["payload"]
                _assert_no_overbooking_from_sync(final_state)

                hosp_b = next(h for h in final_state["hospitals"] if h["id"] == "hosp-b")
                assert hosp_b["confirmedUse"]["cathLab"] == hosp_b["capacity"]["cathLab"]
                active_b_cath_holds = [
                    h
                    for h in final_state["holds"]
                    if h["hospitalId"] == "hosp-b"
                    and h["resource"] == "cathLab"
                    and h["status"] == "active"
                ]
                assert active_b_cath_holds == []
        finally:
            await asyncio.sleep(0.02)
            container.bus.unsubscribe(sub.subscriber_id)
            watcher.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await watcher

        assert "resource.contradicted" in observed_events
        assert bus_overbook_errors == []

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_s0_contradict_and_icu_chaos_release_normal_holds_but_keep_override(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S0-01: ICU chaos & contradict release normal holds atomically, keeping overrides."""
    db_path = tmp_path / "qa_s0_override.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        container = app.state.container
        w = container.world
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            await client.post("/v1/sim/reset?seed=202604")

            # 1. Place an active ICU hold on hosp-a, then fire hospital_a_icu_full
            icu_hold = await client.post(
                "/v1/holds",
                json={
                    "case_id": "case-icu-test",
                    "hospital_id": "hosp-a",
                    "ambulance_id": "amb-108-05",
                    "resource": "icu",
                },
            )
            assert icu_hold.status_code == 200

            icu_chaos = await client.post("/v1/chaos/hospital_a_icu_full")
            assert icu_chaos.status_code == 200
            after_icu = (await client.get("/v1/sim/state")).json()["syncable_state"]["payload"]
            _assert_no_overbooking_from_sync(after_icu)
            active_a_icu = [
                h
                for h in after_icu["holds"]
                if h["hospitalId"] == "hosp-a"
                and h["resource"] == "ICU"
                and h["status"] == "active"
            ]
            assert active_a_icu == []

            # 2. Direct /resources/contradict releases normal hold but keeps override
            await client.post("/v1/sim/reset?seed=202604")
            w.release_holds_for_case("case-demo-01", "test_setup")

            normal_hold_resp = await client.post(
                "/v1/holds",
                json={
                    "case_id": "case-norm-1",
                    "hospital_id": "hosp-b",
                    "ambulance_id": "amb-norm-1",
                    "resource": "cath_lab",
                },
            )
            assert normal_hold_resp.status_code == 200
            normal_hold_id = normal_hold_resp.json()["hold"]["id"]

            override_reason = "Senior clinician override approved"
            override_hold_resp = await client.post(
                "/v1/holds",
                json={
                    "case_id": "case-ovr-1",
                    "hospital_id": "hosp-b",
                    "ambulance_id": "amb-ovr-1",
                    "resource": "cath_lab",
                    "override": True,
                    "override_reason": override_reason,
                },
            )
            assert override_hold_resp.status_code == 200
            override_hold_id = override_hold_resp.json()["hold"]["id"]

            contradict_resp = await client.post(
                "/v1/hospitals/hosp-b/resources/contradict",
                json={"resource": "cath_lab", "available": False},
            )
            assert contradict_resp.status_code == 200

            holds_by_id = {
                h.id: h
                for h in w.holds
                if h.hospital_id == "hosp-b" and h.resource == ResourceKey.CATH_LAB
            }
            assert holds_by_id[normal_hold_id].status.value == "released"
            assert holds_by_id[normal_hold_id].released_reason == "hosp-b_cathLab_unavailable"
            assert holds_by_id[override_hold_id].status.value == "active"
            assert holds_by_id[override_hold_id].released_reason == override_reason

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_s1_01_crew_arrival_close_case_true_vs_false(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S1-01: arrival_report closes when close_case=True, stays ARRIVED when False."""
    db_path = tmp_path / "qa_s1_closure.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Part A: /v1/crew/sync with close_case=True closes case and releases holds
            await client.post("/v1/sim/reset?seed=202604")
            go_resp = await client.post("/v1/cases/case-demo-01/confirm")
            assert go_resp.status_code == 200

            sync_resp = await client.post(
                "/v1/crew/sync",
                json={
                    "ambulance_id": "amb-108-01",
                    "events": [
                        {
                            "client_ts": 108.0,
                            "client_seq": 1,
                            "idempotency_key": "qa-s1-arrive-close-1",
                            "event_type": "arrival_report",
                            "case_id": "case-demo-01",
                            "payload": {
                                "hospital_id": "hosp-b",
                                "resource": "cathLab",
                                "was_available_as_expected": True,
                                "close_case": True,
                            },
                        }
                    ],
                },
            )
            assert sync_resp.status_code == 200
            case_after_close = (await client.get("/v1/cases/case-demo-01")).json()["case"]
            assert case_after_close["state"] == "CLOSED"
            assert case_after_close["closed_at_min"] is not None

            case_holds = (await client.get("/v1/holds?case_id=case-demo-01")).json()["holds"]
            assert all(h["status"] != "active" for h in case_holds)

            # Part B: /v1/cases/{id}/arrive with close_case=False keeps state at ARRIVED
            await client.post("/v1/sim/reset?seed=202604")
            await client.post("/v1/cases/case-demo-01/confirm")
            arrive_open_resp = await client.post(
                "/v1/cases/case-demo-01/arrive",
                json={
                    "resource": "cathLab",
                    "was_available_as_expected": False,
                    "close_case": False,
                },
            )
            assert arrive_open_resp.status_code == 200
            case_after_arrived = arrive_open_resp.json()["case"]
            assert case_after_arrived["state"] == "ARRIVED"
            assert case_after_arrived["closed_at_min"] is None

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_s1_03_replay_chain_resets_after_sim_reset_and_scenario_load(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S1-03: last_replay_chain_tip clears on reset and scenario load."""
    db_path = tmp_path / "qa_s1_replay.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r1 = (await client.post("/v1/sim/replay?seed=202604")).json()
            assert r1["matched"] is None
            assert isinstance(r1["chain_tip"], str) and len(r1["chain_tip"]) == 64

            r2 = (await client.post("/v1/sim/replay?seed=202604")).json()
            assert r2["matched"] is True
            assert r2["chain_tip"] == r1["chain_tip"]

            # Explicit reset must clear replay baseline
            reset_resp = await client.post("/v1/sim/reset?seed=202604")
            assert reset_resp.status_code == 200

            r3 = (await client.post("/v1/sim/replay?seed=202604")).json()
            assert r3["matched"] is None
            assert r3["previous_chain_tip"] is None

            r4 = (await client.post("/v1/sim/replay?seed=202604")).json()
            assert r4["matched"] is True

            # Loading a named scenario must also clear replay baseline
            sc_resp = await client.post("/v1/scenarios/kurla-rain/load")
            assert sc_resp.status_code == 200

            r5 = (await client.post("/v1/sim/replay?seed=202604")).json()
            assert r5["matched"] is None
            assert r5["previous_chain_tip"] is None

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_s0_override_hold_without_reason_preserved_and_exposed_in_sim_state(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S0-01: override=True without override_reason preserves hold & exposes flag in /sim/state."""
    db_path = tmp_path / "qa_s0_ovr_noreason.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        container = app.state.container
        w = container.world
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            await client.post("/v1/sim/reset?seed=202604")
            w.release_holds_for_case("case-demo-01", "test_setup")

            # Ordinary hold alongside override hold with missing/empty override_reason
            norm = await client.post(
                "/v1/holds",
                json={
                    "case_id": "case-norm-nr",
                    "hospital_id": "hosp-b",
                    "ambulance_id": "amb-n-nr",
                    "resource": "cath_lab",
                },
            )
            assert norm.status_code == 200
            norm_id = norm.json()["hold"]["id"]

            ovr_none = await client.post(
                "/v1/holds",
                json={
                    "case_id": "case-ovr-none",
                    "hospital_id": "hosp-b",
                    "ambulance_id": "amb-o-none",
                    "resource": "cath_lab",
                    "override": True,
                },
            )
            assert ovr_none.status_code == 200
            ovr_none_id = ovr_none.json()["hold"]["id"]
            assert ovr_none.json()["hold"]["override"] is True
            assert ovr_none.json()["hold"]["released_reason"] == "dispatcher_override"

            ovr_empty = await client.post(
                "/v1/holds",
                json={
                    "case_id": "case-ovr-empty",
                    "hospital_id": "hosp-b",
                    "ambulance_id": "amb-o-empty",
                    "resource": "cath_lab",
                    "override": True,
                    "override_reason": "   ",
                },
            )
            assert ovr_empty.status_code == 200
            ovr_empty_id = ovr_empty.json()["hold"]["id"]
            assert ovr_empty.json()["hold"]["override"] is True
            assert ovr_empty.json()["hold"]["released_reason"] == "dispatcher_override"

            # Verify /v1/sim/state distinguishes override vs ordinary active holds
            before_state = (await client.get("/v1/sim/state")).json()["syncable_state"]["payload"]
            by_id = {h["id"]: h for h in before_state["holds"]}
            assert by_id[norm_id]["override"] is False
            assert by_id[norm_id]["releasedReason"] is None
            assert by_id[ovr_none_id]["override"] is True
            assert by_id[ovr_none_id]["releasedReason"] == "dispatcher_override"
            assert by_id[ovr_empty_id]["override"] is True
            assert by_id[ovr_empty_id]["releasedReason"] == "dispatcher_override"

            # Contradict hospital cath_lab: ordinary hold releases, both override holds survive
            c_resp = await client.post(
                "/v1/hospitals/hosp-b/resources/contradict",
                json={"resource": "cath_lab", "available": False},
            )
            assert c_resp.status_code == 200

            after_state = (await client.get("/v1/sim/state")).json()["syncable_state"]["payload"]
            after_by_id = {h["id"]: h for h in after_state["holds"]}
            assert after_by_id[norm_id]["status"] == "released"
            assert after_by_id[ovr_none_id]["status"] == "active"
            assert after_by_id[ovr_none_id]["override"] is True
            assert after_by_id[ovr_empty_id]["status"] == "active"
            assert after_by_id[ovr_empty_id]["override"] is True

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_s1_01_alerted_to_arrived_and_unsatisfied_arrival_releases_holds(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S1-01: ALERTED->ARRIVED works (pre-alert stays 409) & failed arrival releases holds."""
    assert assert_transition_allowed(CaseState.ALERTED, CaseState.ARRIVED) == CaseState.ARRIVED
    for pre_state in (CaseState.CALL_RECEIVED, CaseState.ELIGIBILITY_FILTER, CaseState.RANKED):
        with pytest.raises(AuraError) as exc_info:
            assert_transition_allowed(pre_state, CaseState.ARRIVED)
        assert exc_info.value.status == 409

    db_path = tmp_path / "qa_s1_alerted.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            await client.post("/v1/sim/reset?seed=202604")
            # second_emergency creates case-cardiac-second directly in ALERTED with hold on hosp-c
            sec = await client.post("/v1/chaos/second_emergency")
            assert sec.status_code == 200
            sec_case = (await client.get("/v1/cases/case-cardiac-second")).json()["case"]
            assert sec_case["state"] == "ALERTED"

            arr = await client.post(
                "/v1/cases/case-cardiac-second/arrive",
                json={
                    "resource": "cathLab",
                    "was_available_as_expected": False,
                    "close_case": False,
                },
            )
            assert arr.status_code == 200
            assert arr.json()["case"]["state"] == "ARRIVED"
            assert arr.json()["case"]["closed_at_min"] is None

            holds = (await client.get("/v1/holds")).json()["holds"]
            sec_active = [
                h
                for h in holds
                if h["case_id"] == "case-cardiac-second" and h["status"] == "active"
            ]
            assert sec_active == []

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_s1_03_explicit_is_replay_flag_in_sim_reset_events(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S1-03: sim.reset events carry explicit is_replay boolean without breaking replay matching."""
    db_path = tmp_path / "qa_s1_is_replay.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        container = app.state.container
        sub = container.bus.subscribe(role="dispatcher", channels={"global"}, format_mode="native")
        reset_events: list[dict[str, Any]] = []

        async def collect_resets() -> None:
            while True:
                ev = await sub.queue.get()
                if ev is None:
                    break
                if getattr(ev, "type", None) == "sim.reset":
                    reset_events.append(dict(getattr(ev, "payload", {})))

        collector = asyncio.create_task(collect_resets())
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                await client.post("/v1/sim/reset?seed=202604")
                r1 = (await client.post("/v1/sim/replay?seed=202604")).json()
                r2 = (await client.post("/v1/sim/replay?seed=202604")).json()
                assert r1["matched"] is None
                assert r2["matched"] is True
                assert r2["chain_tip"] == r1["chain_tip"]
                await client.post("/v1/scenarios/kurla-rain/load")
                await asyncio.sleep(0.05)
        finally:
            container.bus.unsubscribe(sub.subscriber_id)
            collector.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await collector

        assert [p.get("is_replay") for p in reset_events] == [False, True, True, False]

    get_settings.cache_clear()
