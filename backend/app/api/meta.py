from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Request, Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest
from pydantic import BaseModel

from app import __version__
from app.config import get_settings
from app.models.errors import AuraError

router = APIRouter(tags=["meta"])

REQUEST_COUNT = Counter(
    "aura_http_requests_total",
    "Total HTTP requests handled by AURA Backend",
    ["method", "path", "status"],
)
DECISION_LATENCY_MS = Histogram(
    "aura_decision_latency_ms",
    "Decision pipeline execution latency in milliseconds",
    buckets=(5, 10, 25, 50, 100, 200, 500),
)
WS_CLIENTS_GAUGE = Gauge("aura_ws_clients", "Active realtime WebSocket/SSE subscribers")


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    degraded: bool
    provenance: str


class ReadyResponse(BaseModel):
    ready: bool
    degradation_rung: str
    degraded: bool
    components: dict[str, str]
    notes: list[str]
    provenance: str


@router.get("/health", response_model=HealthResponse, summary="Liveness check")
async def health() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service="aura-backend",
        version=__version__,
        environment=settings.env,
        degraded=False,
        provenance="derived",
    )


@router.get("/ready", response_model=ReadyResponse, summary="Readiness & degradation ladder status")
async def ready(request: Request) -> ReadyResponse:
    settings = get_settings()
    container = getattr(request.app.state, "container", None)
    db_degraded = bool(container and container.event_store.db_degraded)
    eng_degraded = bool(container and container.degraded_engine)
    osrm_status = "configured" if settings.osrm_url else "disabled_using_bundled_routes"
    db_mode = "sqlite" if settings.resolved_database_url.startswith("sqlite") else "postgres"
    if eng_degraded:
        rung = "engine_fault_degraded_nearest_capable"
    elif db_degraded:
        rung = "db_down_in_memory_mode"
    elif not settings.osrm_url:
        rung = "osrm_down_bundled_routes"
    else:
        rung = "full"

    return ReadyResponse(
        ready=True,
        degradation_rung=rung,
        degraded=db_degraded or eng_degraded or not bool(settings.osrm_url),
        components={
            "database": "degraded (in_memory_fallback)" if db_degraded else f"ready ({db_mode})",
            "event_bus": f"ready ({settings.bus_backend})",
            "routing": osrm_status,
            "engine": "degraded" if eng_degraded else "ready",
        },
        notes=[
            "Decision support only. Hospital capability/availability data is simulated "
            "to a documented schema.",
        ],
        provenance="derived",
    )


@router.get("/metrics", summary="Prometheus metrics scrape endpoint")
async def metrics() -> Response:
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


@router.get("/v1/admin/stats", summary="Runtime engine & realtime bus statistics")
async def admin_stats(request: Request) -> dict[str, Any]:
    settings = get_settings()
    container = getattr(request.app.state, "container", None)
    latencies = sorted(container.decision_latencies_ms) if container else []
    p50 = latencies[len(latencies) // 2] if latencies else 0.0
    p95 = latencies[min(len(latencies) - 1, int(len(latencies) * 0.95))] if latencies else 0.0
    ws_clients = container.bus.client_count if container else 0
    WS_CLIENTS_GAUGE.set(ws_clients)
    events_total = container.event_store.count if container else 0
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min() if container else 100.0,
        "provenance": "derived",
        "degraded": bool(
            (container and container.event_store.db_degraded) or not bool(settings.osrm_url)
        ),
        "bus_backend": settings.bus_backend,
        "ws_clients": ws_clients,
        "events_total": events_total,
        "events_published": container.bus.published_count if container else 0,
        "decision_latency_p50_ms": round(p50, 2),
        "decision_latency_p95_ms": round(p95, 2),
        "chain_tip": container.event_store.chain_tip if container else "",
    }


@router.get("/v1/schemas/{name}.json", summary="Download published JSON Schemas")
async def get_schema(name: str) -> dict[str, Any]:
    settings = get_settings()
    safe_name = name.replace("/", "").replace("..", "")
    schema_path = settings.data_dir / "schemas" / f"{safe_name}.json"
    if not schema_path.exists():
        raise AuraError(
            status=404,
            title="Schema not found",
            detail=f"JSON schema '{safe_name}.json' has not been published yet.",
        )
    data: dict[str, Any] = json.loads(schema_path.read_text(encoding="utf-8"))
    return data
