from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from fastapi import Request

from app.audit.eventstore import EventStore
from app.benchmark.runner import BenchmarkManager
from app.cities.loader import CityPackConfig, load_city_pack
from app.config import Settings, get_settings
from app.engine.clock import SimClock
from app.engine.rng import Mulberry32
from app.models.db import Base, build_async_engine, build_session_factory
from app.models.events import EventEnvelope
from app.models.schemas import Provenance, Role
from app.privacy.redaction import redact_event_for_role
from app.realtime.bus import EventBus, InMemoryEventBus
from app.realtime.replay_buffer import ReplayBuffer
from app.routing.bundled import BundledRouteCatalog
from app.routing.provider import ChainedRoutingProvider
from app.services.persister import WriteAheadPersister
from app.services.world import WorldService

EventRedactor = Callable[[EventEnvelope, str], EventEnvelope]


def _passthrough_redactor(event: EventEnvelope, _role: str) -> EventEnvelope:
    return event


@dataclass
class RuntimeContainer:
    """Shared singleton holding DB session factory, event store, bus, and WorldService."""

    settings: Settings
    city_pack: CityPackConfig
    clock: SimClock
    rng: Mulberry32
    engine: Any
    session_factory: Any
    event_store: EventStore
    replay_buffer: ReplayBuffer
    bus: EventBus
    persister: WriteAheadPersister
    world: WorldService
    routing_provider: ChainedRoutingProvider
    route_catalog: BundledRouteCatalog
    benchmark_manager: BenchmarkManager
    redactor: EventRedactor = redact_event_for_role
    decision_latencies_ms: list[float] = field(default_factory=list)
    degraded_engine: bool = False
    osrm_degraded: bool = True

    async def emit_event(
        self,
        *,
        event_id: str,
        event_type: str,
        actor_role: Role | str = Role.ADMIN,
        case_id: str | None = None,
        cause_id: str | None = None,
        payload: dict[str, Any] | None = None,
        provenance: Provenance = Provenance.SIMULATED,
    ) -> EventEnvelope:
        env = await self.event_store.append(
            event_id=event_id,
            event_type=event_type,
            sim_ts=self.clock.now_min(),
            wall_ts=self.clock.wall_ts_iso(),
            actor_role=actor_role,
            case_id=case_id,
            cause_id=cause_id,
            payload=payload,
            provenance=provenance,
        )
        self.replay_buffer.push(env)
        await self.bus.publish(env)
        return env

    async def close(self) -> None:
        await self.persister.stop()
        if self.engine is not None:
            await self.engine.dispose()


async def build_runtime_container(settings: Settings | None = None) -> RuntimeContainer:
    cfg = settings or get_settings()
    city = load_city_pack(cfg.city)
    db_engine = build_async_engine(cfg.resolved_database_url)
    async with db_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = build_session_factory(db_engine)
    event_store = EventStore(session_factory=session_factory)
    await event_store.bootstrap_from_db()

    replay_buf = ReplayBuffer(max_events=cfg.replay_buffer_size)
    existing = await event_store.list_events()
    replay_buf.seed(existing)

    clock = SimClock(sim_time_min=100.0)
    rng = Mulberry32(cfg.seed)
    bus = InMemoryEventBus()
    persister = WriteAheadPersister(session_factory=session_factory)
    persister.start()
    route_catalog = BundledRouteCatalog(cfg.data_dir)
    routing_provider = ChainedRoutingProvider(osrm_url=cfg.osrm_url, data_dir=cfg.data_dir)

    world = WorldService(
        city_pack=city,
        clock=clock,
        rng=rng,
        event_store=event_store,
        replay_buffer=replay_buf,
        bus=bus,
        persister=persister,
        token_secret=cfg.token_secret,
        data_dir=cfg.data_dir,
    )
    await world.bootstrap_from_db(session_factory)

    return RuntimeContainer(
        settings=cfg,
        city_pack=city,
        clock=clock,
        rng=rng,
        engine=db_engine,
        session_factory=session_factory,
        event_store=event_store,
        replay_buffer=replay_buf,
        bus=bus,
        persister=persister,
        world=world,
        routing_provider=routing_provider,
        route_catalog=route_catalog,
        benchmark_manager=BenchmarkManager(),
        osrm_degraded=routing_provider.osrm_degraded,
    )


def get_container(request: Request) -> RuntimeContainer:
    container: RuntimeContainer = request.app.state.container
    return container

