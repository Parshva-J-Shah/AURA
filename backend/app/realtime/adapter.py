from __future__ import annotations

from typing import Any

from app.models.events import EventEnvelope, FrontendBusEvent


def to_frontend_bus_event(
    event: EventEnvelope, *, timestamp_ms: int | None = None
) -> FrontendBusEvent:
    """Wrap canonical domain EventEnvelope inside frozen frontend BusEvent envelope."""
    ts = timestamp_ms if timestamp_ms is not None else int(event.sim_ts * 60_000)
    return FrontendBusEvent(
        type="ENGINE_EVENT",
        senderTabId="aura-backend",
        timestamp=ts,
        payload=event.model_dump(mode="json"),
    )


def build_state_sync_bus_event(
    syncable_state: dict[str, Any], *, timestamp_ms: int
) -> FrontendBusEvent:
    """Emit STATE_SYNC compatible directly with useSimStore.hydrateFromSync()."""
    return FrontendBusEvent(
        type="STATE_SYNC",
        senderTabId="aura-backend",
        timestamp=timestamp_ms,
        payload=syncable_state,
    )
