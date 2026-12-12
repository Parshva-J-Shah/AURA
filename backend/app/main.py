from __future__ import annotations

import time
import uuid
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import __version__
from app.api.ambulances import router as ambulances_router
from app.api.analytics import router as analytics_router
from app.api.audit import router as audit_router
from app.api.auth import router as auth_router
from app.api.benchmark import router as benchmark_router
from app.api.cases import router as cases_router
from app.api.chaos import router as chaos_router
from app.api.crew_sync import router as crew_sync_router
from app.api.family import router as family_router
from app.api.handshake import router as handshake_router
from app.api.holds import router as holds_router
from app.api.hospitals import router as hospitals_router
from app.api.meta import REQUEST_COUNT
from app.api.meta import router as meta_router
from app.api.playground import router as playground_router
from app.api.resources import router as resources_router
from app.api.sim import router as sim_router
from app.api.timemachine import router as timemachine_router
from app.api.trust import router as trust_router
from app.api.weather import router as weather_router
from app.config import get_settings
from app.deps import build_runtime_container
from app.logging import configure_logging, request_id_ctx
from app.models.errors import register_exception_handlers
from app.realtime.sse import router as sse_router
from app.realtime.ws import router as ws_router

logger = configure_logging()


@asynccontextmanager
async def lifespan(app: FastAPI):  # type: ignore[no-untyped-def]
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    container = await build_runtime_container(settings)
    app.state.container = container
    logger.info(
        "AURA backend startup",
        extra={
            "extra_data": {
                "env": settings.env,
                "city": settings.city,
                "bus_backend": settings.bus_backend,
                "events_loaded": container.event_store.count,
            }
        },
    )
    try:
        yield
    finally:
        await container.close()
        logger.info("AURA backend shutdown")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="AURA Backend API",
        version=__version__,
        description=(
            "Decision-support backend for Golden-Hour Ambulance Routing & Hospital Pre-Alert "
            "(Mumbai Edition). Hospital capability/availability data is simulated to a documented "
            "schema. Not live hospital data. Decision support only."
        ),
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_context_and_security(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or f"req-{uuid.uuid4().hex[:12]}"
        request.state.request_id = req_id
        token = request_id_ctx.set(req_id)

        content_length = request.headers.get("content-length")
        if content_length and int(content_length) > settings.max_request_bytes:
            request_id_ctx.reset(token)
            return JSONResponse(
                status_code=413,
                content={
                    "type": "https://aura.mumbai/errors/payload-too-large",
                    "title": "Payload too large",
                    "status": 413,
                    "detail": f"Request exceeds max limit of {settings.max_request_bytes} bytes.",
                    "request_id": req_id,
                },
                media_type="application/problem+json",
            )

        started = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            request_id_ctx.reset(token)

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        REQUEST_COUNT.labels(request.method, request.url.path, str(response.status_code)).inc()
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    register_exception_handlers(app)
    app.include_router(meta_router)
    app.include_router(auth_router)
    app.include_router(hospitals_router)
    app.include_router(cases_router)
    app.include_router(handshake_router)
    app.include_router(resources_router)
    app.include_router(holds_router)
    app.include_router(ambulances_router)
    app.include_router(weather_router)
    app.include_router(chaos_router)
    app.include_router(sim_router)
    app.include_router(timemachine_router)
    app.include_router(analytics_router)
    app.include_router(benchmark_router)
    app.include_router(crew_sync_router)
    app.include_router(family_router)
    app.include_router(trust_router)
    app.include_router(audit_router)
    app.include_router(playground_router)
    app.include_router(ws_router)
    app.include_router(sse_router)
    return app


app = create_app()
