from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app
from scripts.seed import seed_database


def test_crew_bundle_etag_sync_conflict_and_outbox(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase13_crew.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    with TestClient(create_app()) as client:
        # 1. Offline bundle with ETag + 304 Not Modified
        b1 = client.get("/v1/crew/bundle")
        assert b1.status_code == 200
        etag = b1.headers["ETag"]
        b2 = client.get("/v1/crew/bundle", headers={"If-None-Match": etag})
        assert b2.status_code == 304

        # 2. Offline tunnel adds SMS SIM outbox message
        client.post("/v1/ambulances/amb-108-01/offline")
        outbox = client.get("/v1/crew/outbox").json()
        assert outbox["count"] >= 1

        # 3. Batched sync applies updates, enforces server wins on holds, dedupes retries
        payload = {
            "ambulance_id": "amb-108-01",
            "events": [
                {
                    "client_ts": 102.0,
                    "client_seq": 2,
                    "idempotency_key": "sync-hold-1",
                    "event_type": "hold_request",
                    "case_id": "case-demo-01",
                },
                {
                    "client_ts": 101.0,
                    "client_seq": 1,
                    "idempotency_key": "sync-pos-1",
                    "event_type": "position",
                    "case_id": "case-demo-01",
                    "payload": {"lat": 19.05, "lng": 72.87},
                },
            ],
        }
        s1 = client.post("/v1/crew/sync", json=payload).json()
        assert s1["synced_count"] == 2
        by_key = {item["idempotency_key"]: item for item in s1["results"]}
        assert by_key["sync-pos-1"]["status"] == "accepted"
        assert by_key["sync-hold-1"]["status"] == "rejected_server_authoritative"

        s2 = client.post("/v1/crew/sync", json=payload).json()
        assert all(item["status"] == "deduped" for item in s2["results"])

        # 4. Degraded DB fallback never blocks crew /cases/{id}/confirm
        container = client.app.state.container  # type: ignore[attr-defined]
        container.event_store.db_degraded = True
        rdy = client.get("/ready").json()
        assert rdy["degradation_rung"] == "db_down_in_memory_mode"
        conf = client.post("/v1/cases/case-demo-01/confirm")
        assert conf.status_code == 200
    get_settings.cache_clear()
