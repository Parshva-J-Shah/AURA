from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.audit.eventstore import EventStore
from app.config import get_settings
from app.main import create_app
from app.models.db import EventORM, build_async_engine, build_session_factory
from app.models.events import DomainEventType, EventEnvelope
from app.models.schemas import Provenance, Role
from app.realtime.bus import InMemoryEventBus
from app.realtime.replay_buffer import ReplayBuffer
from scripts.seed import seed_database


@pytest.mark.asyncio
async def test_event_chain_and_tamper_detection(tmp_path: Path) -> None:
    db_path = tmp_path / "audit_tamper.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)

    engine = build_async_engine(db_url)
    factory = build_session_factory(engine)
    store = EventStore(factory)
    await store.bootstrap_from_db()

    e4 = await store.append(
        event_id="evt-test-4",
        event_type=DomainEventType.CHAOS_TRIGGERED.value,
        sim_ts=101.0,
        wall_ts="2026-12-12T10:01:00Z",
        actor_role=Role.DISPATCHER,
        case_id="case-demo-01",
        cause_id="cause-chaos-1",
        payload={"event": "hindmata_flooded"},
        provenance=Provenance.SIMULATED,
    )
    assert e4.seq == 4

    ok_res = await store.verify_chain()
    assert ok_res.ok is True
    assert ok_res.checked == 4

    # Directly tamper row seq=2 payload inside SQLite
    async with factory() as session:
        await session.execute(
            update(EventORM).where(EventORM.seq == 2).values(payload_json='{"tampered":true}')
        )
        await session.commit()

    broken = await store.verify_chain()
    assert broken.ok is False
    assert broken.first_break_seq == 2
    await engine.dispose()


@pytest.mark.asyncio
async def test_replay_buffer_since_seq_and_resync() -> None:
    buf = ReplayBuffer(max_events=3)
    for i in range(1, 6):
        buf.push(
            EventEnvelope(
                seq=i,
                id=f"e-{i}",
                type="ambulance.position",
                sim_ts=100.0 + i,
                wall_ts="2026-12-12T10:00:00Z",
            )
        )
    # Kept seq: 3, 4, 5
    ok_rep = buf.since(3)
    assert ok_rep.resync_required is False
    assert [e.seq for e in ok_rep.events] == [4, 5]

    stale_rep = buf.since(1)
    assert stale_rep.resync_required is True


@pytest.mark.asyncio
async def test_backpressure_drops_only_gps_never_critical() -> None:
    bus = InMemoryEventBus()
    sub = bus.subscribe(channels={"global"}, maxsize=3)

    # Fill queue with 3 GPS ticks
    for i in range(1, 4):
        await bus.publish(
            EventEnvelope(
                seq=i,
                id=f"gps-{i}",
                type=DomainEventType.AMBULANCE_POSITION.value,
                sim_ts=100.0 + i,
                wall_ts="2026-12-12T10:00:00Z",
            )
        )
    # Publish critical hold.conflict -> must evict a GPS tick and preserve conflict
    await bus.publish(
        EventEnvelope(
            seq=4,
            id="crit-4",
            type=DomainEventType.HOLD_CONFLICT.value,
            sim_ts=104.0,
            wall_ts="2026-12-12T10:04:00Z",
        )
    )
    types = []
    while not sub.queue.empty():
        ev = sub.queue.get_nowait()
        assert isinstance(ev, EventEnvelope)
        types.append(str(ev.type))
    assert DomainEventType.HOLD_CONFLICT.value in types
    assert sub.dropped_noncritical >= 1


def test_ws_sse_and_audit_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_path = tmp_path / "ws_api.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        ver = client.get("/v1/audit/verify")
        assert ver.status_code == 200
        assert ver.json()["ok"] is True
        assert ver.json()["checked"] == 3

        trail = client.get("/v1/audit/cases/case-demo-01")
        assert trail.status_code == 200
        assert trail.json()["count"] == 3

        with client.websocket_connect("/ws?since_seq=1&format=bus") as ws:
            msg1 = ws.receive_json()
            assert msg1["type"] == "ENGINE_EVENT"
            assert msg1["senderTabId"] == "aura-backend"
            assert msg1["payload"]["seq"] == 2
            ws.send_json({"type": "ping"})
            pong = ws.receive_json()
            assert pong["type"] in ("ENGINE_EVENT", "pong")

        sse = client.get("/sse?since_seq=1&max_events=2")
        assert sse.status_code == 200
        assert "id: 2" in sse.text
        assert "id: 3" in sse.text

    get_settings.cache_clear()
