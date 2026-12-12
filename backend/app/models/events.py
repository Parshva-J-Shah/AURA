from __future__ import annotations

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field

from app.models.schemas import Provenance, Role


class DomainEventType(StrEnum):
    CASE_CREATED = "case.created"
    CASE_RANKED = "case.ranked"
    CASE_ALERTED = "case.alerted"
    CASE_STATE_CHANGED = "case.state_changed"
    CASE_CONFIRMED = "case.confirmed"
    CASE_OVERRIDDEN = "case.overridden"
    CASE_DIVERTED = "case.diverted"
    CASE_ARRIVED = "case.arrived"
    CASE_CLOSED = "case.closed"
    HOSPITAL_TWIN_UPDATED = "hospital.twin_updated"
    HOSPITAL_CONFIDENCE_CHANGED = "hospital.confidence_changed"
    HANDSHAKE_REQUESTED = "handshake.requested"
    HANDSHAKE_REPLIED = "handshake.replied"
    HANDSHAKE_UNCONFIRMED = "handshake.unconfirmed"
    RESOURCE_CONFIRMED = "resource.confirmed"
    RESOURCE_CONTRADICTED = "resource.contradicted"
    HOLD_PLACED = "hold.placed"
    HOLD_CONFLICT = "hold.conflict"
    HOLD_RELEASED = "hold.released"
    HOLD_EXPIRED = "hold.expired"
    ROUTE_UPDATED = "route.updated"
    ETA_WIDENED = "eta.widened"
    RANKING_CHANGED = "ranking.changed"
    PNR_APPROACHING = "pnr.approaching"
    BACKUP_ACTIVATED = "backup.activated"
    AMBULANCE_POSITION = "ambulance.position"
    AMBULANCE_OFFLINE = "ambulance.offline"
    AMBULANCE_RECONNECTED = "ambulance.reconnected"
    WEATHER_CHANGED = "weather.changed"
    FLOOD_ZONE_ACTIVATED = "flood.zone_activated"
    DISCLOSURE_UNLOCKED = "disclosure.unlocked"
    RETENTION_EXPIRED = "retention.expired"
    CHAOS_TRIGGERED = "chaos.triggered"
    SIM_RESET = "sim.reset"
    SIM_SPEED_CHANGED = "sim.speed_changed"
    BENCHMARK_PROGRESS = "benchmark.progress"
    BENCHMARK_COMPLETED = "benchmark.completed"
    AUDIT_CHAIN_VERIFIED = "audit.chain_verified"


class EventEnvelope(BaseModel):
    """Canonical Section 10 realtime + event-store envelope."""

    seq: int
    id: str
    type: DomainEventType | str
    sim_ts: float
    wall_ts: str
    cause_id: str | None = None
    actor_role: Role | str = Role.ADMIN
    case_id: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)
    provenance: Provenance = Provenance.SIMULATED
    prev_hash: str = ""
    hash: str = ""


class FrontendBusEvent(BaseModel):
    """Exact frozen BusEvent shape from src/engine/eventBus.ts."""

    type: str  # 'STATE_SYNC' | 'ENGINE_EVENT'
    senderTabId: str = "aura-backend"
    timestamp: int
    payload: dict[str, Any]
