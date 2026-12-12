from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text, event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.config import get_settings


class Base(DeclarativeBase):
    """SQLAlchemy 2 declarative base for AURA Backend tables."""


class HospitalORM(Base):
    __tablename__ = "hospitals"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    short_label: Mapped[str] = mapped_column(String(80), nullable=False)
    area: Mapped[str] = mapped_column(String(120), nullable=False)
    zone: Mapped[str] = mapped_column(String(64), nullable=False, default="Central")
    ward: Mapped[str] = mapped_column(String(64), nullable=False, default="Unknown")
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    type: Mapped[str] = mapped_column(String(24), nullable=False)
    is_illustrative_scenario: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    capabilities_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    capacity_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    confirmed_use_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    feed_status: Mapped[str] = mapped_column(String(16), nullable=False, default="none")
    persona: Mapped[str] = mapped_column(String(32), nullable=False, default="reliable")
    door_to_treatment_min: Mapped[float] = mapped_column(Float, nullable=False, default=16.0)
    detour_penalty_min: Mapped[float] = mapped_column(Float, nullable=False, default=16.0)
    base_eta_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    provenance: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")


class ClaimORM(Base):
    __tablename__ = "claims"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    hospital_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    resource: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    available: Mapped[bool] = mapped_column(Boolean, nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    observed_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    reliability: Mapped[float] = mapped_column(Float, nullable=False)
    tau_minutes: Mapped[float] = mapped_column(Float, nullable=False, default=30.0)
    p_prior: Mapped[float] = mapped_column(Float, nullable=False, default=0.5)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="CONFIRMED")
    provenance: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")


class ResourceConfirmationORM(Base):
    __tablename__ = "resource_confirmations"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    hospital_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    resource: Mapped[str] = mapped_column(String(32), nullable=False)
    available: Mapped[bool] = mapped_column(Boolean, nullable=False)
    state: Mapped[str] = mapped_column(String(24), nullable=False, default="CONFIRMED")
    confirmed_by_role: Mapped[str] = mapped_column(String(32), nullable=False)
    confirmed_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    expires_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    provenance: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")


class CaseORM(Base):
    __tablename__ = "cases"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    token_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    condition: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    age_band: Mapped[str] = mapped_column(String(32), nullable=False)
    severity: Mapped[str] = mapped_column(String(24), nullable=False)
    location_name: Mapped[str] = mapped_column(String(160), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    state: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    primary_hospital_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    backup_hospital_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    baseline_nearest_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    disclosure_tier: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    green_corridor_status: Mapped[str] = mapped_column(String(24), nullable=False, default="none")
    playbook_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    pnr_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    closed_at_sim: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_golden: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    provenance: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")


class HandshakeORM(Base):
    __tablename__ = "handshakes"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    case_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("cases.id", ondelete="CASCADE"), nullable=False, index=True
    )
    hospital_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    state: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING")
    reason: Mapped[str | None] = mapped_column(String(240), nullable=True)
    asked_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    replied_at_sim: Mapped[float | None] = mapped_column(Float, nullable=True)
    timeout_at_sim: Mapped[float] = mapped_column(Float, nullable=False)


class AmbulanceORM(Base):
    __tablename__ = "ambulances"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    callsign: Mapped[str] = mapped_column(String(64), nullable=False)
    operator: Mapped[str] = mapped_column(String(24), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    bearing: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    speed_kmh: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="idle")
    case_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    route_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    progress: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    connectivity: Mapped[str] = mapped_column(String(24), nullable=False, default="online")
    last_seen_sim: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    extrapolated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    provenance: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")


class SoftHoldORM(Base):
    __tablename__ = "soft_holds"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    case_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    ambulance_id: Mapped[str] = mapped_column(String(64), nullable=False)
    hospital_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    resource: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="active", index=True)
    created_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    expires_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    released_reason: Mapped[str | None] = mapped_column(String(160), nullable=True)


class EventORM(Base):
    __tablename__ = "events"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String(96), unique=True, nullable=False)
    sim_ts: Mapped[float] = mapped_column(Float, nullable=False)
    wall_ts: Mapped[str] = mapped_column(String(64), nullable=False)
    type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    cause_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    actor_role: Mapped[str] = mapped_column(String(32), nullable=False)
    case_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    provenance: Mapped[str] = mapped_column(String(24), nullable=False, default="simulated")
    prev_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    hash: Mapped[str] = mapped_column(String(64), nullable=False)


class DisclosureRecordORM(Base):
    __tablename__ = "disclosure_records"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    case_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    field: Mapped[str] = mapped_column(String(64), nullable=False)
    tier: Mapped[int] = mapped_column(Integer, nullable=False)
    disclosed_to_role: Mapped[str] = mapped_column(String(32), nullable=False)
    disclosed_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    reason: Mapped[str] = mapped_column(String(160), nullable=False)


class ConsentORM(Base):
    __tablename__ = "consents"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    case_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(160), nullable=False)
    basis: Mapped[str] = mapped_column(String(64), nullable=False, default="synthetic_prototype")
    granted_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    expires_at_sim: Mapped[float] = mapped_column(Float, nullable=False)
    purged_at_sim: Mapped[float | None] = mapped_column(Float, nullable=True)


class ReliabilityStatORM(Base):
    __tablename__ = "reliability_stats"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    hospital_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    confirmed_n: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    contradicted_n: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    r_current: Mapped[float] = mapped_column(Float, nullable=False, default=0.75)


class ResponsivenessStatORM(Base):
    __tablename__ = "responsiveness_stats"

    hospital_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    replied_in_time_n: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_n: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    median_reply_s: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)


class ScenarioRunORM(Base):
    __tablename__ = "scenario_runs"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    scenario_id: Mapped[str] = mapped_column(String(64), nullable=False)
    seed: Mapped[int] = mapped_column(Integer, nullable=False)
    params_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    started_at_wall: Mapped[str] = mapped_column(String(64), nullable=False)
    final_chain_hash: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class BenchmarkCacheORM(Base):
    __tablename__ = "benchmark_cache"

    cache_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    result_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at_wall: Mapped[str] = mapped_column(String(64), nullable=False)


class IdempotencyKeyORM(Base):
    __tablename__ = "idempotency_keys"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    endpoint: Mapped[str] = mapped_column(String(120), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    response_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at_wall: Mapped[str] = mapped_column(String(64), nullable=False)


def build_async_engine(database_url: str | None = None) -> AsyncEngine:
    url = database_url or get_settings().resolved_database_url
    connect_args: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["timeout"] = 30
    engine = create_async_engine(url, echo=False, future=True, connect_args=connect_args)

    if url.startswith("sqlite"):

        @event.listens_for(engine.sync_engine, "connect")
        def _set_sqlite_pragmas(dbapi_conn: Any, _conn_record: Any) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.close()

    return engine


def build_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


@asynccontextmanager
async def session_scope(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    async with session_factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
