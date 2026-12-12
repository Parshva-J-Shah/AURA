from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app
from app.models.schemas import CaseState
from scripts.seed import seed_database


def _build_seeded_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    db_path = tmp_path / "phase5.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    asyncio.run(seed_database(database_url=db_url, reset=True))
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()
    app = create_app()
    return TestClient(app)


def test_handshake_accept_never_alters_p_ready(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with _build_seeded_client(tmp_path, monkeypatch) as client:
        before = client.get("/v1/cases/case-demo-01/explain").json()["explain"]
        assert before["readiness_score"] == 92
        assert before["p_ready"] == 0.92

        # Hospital B taps ACCEPT -> changes responsiveness chip ONLY, NEVER p_ready
        hs = client.post(
            "/v1/cases/case-demo-01/handshake",
            json={"hospital_id": "hosp-b", "state": "ACCEPTED"},
        )
        assert hs.status_code == 200
        assert hs.json()["responsiveness"]["enters_p_ready"] is False
        assert hs.json()["responsiveness"]["chip"] == "Responsive ✅"

        after = client.get("/v1/cases/case-demo-01/explain").json()["explain"]
        assert after["readiness_score"] == before["readiness_score"]
        assert after["p_ready"] == before["p_ready"]
        assert after["responsiveness_state"] == "accepted"

        # Now Hospital B contradicts cathLab -> ONLY resource toggle changes p_ready
        contradict = client.post(
            "/v1/hospitals/hosp-b/resources/contradict",
            json={"resource": "cath_lab", "available": False},
        )
        assert contradict.status_code == 200
        assert contradict.json()["updated_p_ready"] < 0.92
    get_settings.cache_clear()


def test_silence_timeout_marks_unconfirmed_and_stays_selectable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with _build_seeded_client(tmp_path, monkeypatch) as client:
        out = client.post("/v1/cases/case-demo-01/handshake/timeout")
        assert out.status_code == 200
        body = out.json()
        assert body["unconfirmed_count"] >= 1
        assert body["case_state"] == CaseState.UNCONFIRMED_ESCALATED.value

        # Hospital B remains selectable via ranking endpoint
        rec = client.post("/v1/cases/case-demo-01/recommend").json()
        assert any(r["hospital_id"] == "hosp-b" for r in rec["ranked"])
    get_settings.cache_clear()


def test_case_fsm_legal_flow_illegal_409_and_idempotency(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with _build_seeded_client(tmp_path, monkeypatch) as client:
        headers = {"Idempotency-Key": "idem-case-001"}
        r1 = client.post(
            "/v1/cases",
            headers=headers,
            json={
                "condition": "stroke",
                "location_name": "Kurla West",
                "lat": 19.0728,
                "lng": 72.8806,
                "severity": "critical",
            },
        )
        r2 = client.post(
            "/v1/cases",
            headers=headers,
            json={
                "condition": "stroke",
                "location_name": "Kurla West",
                "lat": 19.0728,
                "lng": 72.8806,
                "severity": "critical",
            },
        )
        assert r1.status_code == 200
        assert r2.status_code == 200
        cid = r1.json()["case"]["id"]
        assert r2.json()["case"]["id"] == cid

        conf = client.post(f"/v1/cases/{cid}/confirm")
        assert conf.status_code == 200
        assert conf.json()["case"]["state"] == CaseState.EN_ROUTE.value

        arr = client.post(
            f"/v1/cases/{cid}/arrive",
            json={"resource": "ct", "was_available_as_expected": True, "close_case": True},
        )
        assert arr.status_code == 200
        assert arr.json()["case"]["state"] == CaseState.CLOSED.value

        # Illegal transition CLOSED -> EN_ROUTE must return 409 RFC 9457
        bad = client.post(f"/v1/cases/{cid}/confirm")
        assert bad.status_code == 409
        assert bad.headers["content-type"] == "application/problem+json"
        assert "allowed_next_states" in bad.json()["extra"]
    get_settings.cache_clear()
