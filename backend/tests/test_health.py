from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import create_app


def test_health_and_ready_endpoints() -> None:
    app = create_app()
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        body = health.json()
        assert body["status"] == "ok"
        assert body["service"] == "aura-backend"
        assert "X-Request-ID" in health.headers

        ready = client.get("/ready")
        assert ready.status_code == 200
        rbody = ready.json()
        assert rbody["ready"] is True
        assert rbody["components"]["engine"] == "ready"

        schema = client.get("/openapi.json")
        assert schema.status_code == 200
        assert schema.json()["info"]["title"] == "AURA Backend API"
