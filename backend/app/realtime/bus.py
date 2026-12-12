from __future__ import annotations

import asyncio
import contextlib
import uuid
from dataclasses import dataclass, field
from typing import Any, Protocol

from app.models.events import EventEnvelope
from app.realtime.channels import channels_for_event

DROPPABLE_EVENT_TYPES = frozenset({"ambulance.position"})


@dataclass
class SubscriberQueue:
    subscriber_id: str
    role: str
    channels: set[str]
    format_mode: str = "native"  # native | bus
    queue: asyncio.Queue[EventEnvelope | dict[str, Any]] = field(
        default_factory=lambda: asyncio.Queue(maxsize=64)
    )
    dropped_noncritical: int = 0


class EventBus(Protocol):
    published_count: int

    async def publish(self, event: EventEnvelope) -> None: ...

    def subscribe(
        self,
        *,
        role: str = "dispatcher",
        channels: set[str] | None = None,
        format_mode: str = "native",
        maxsize: int = 64,
    ) -> SubscriberQueue: ...

    def unsubscribe(self, subscriber_id: str) -> None: ...

    @property
    def client_count(self) -> int: ...


class InMemoryEventBus:
    """Default zero-dependency async pub/sub bus with drop-oldest for GPS ticks only."""

    def __init__(self) -> None:
        self._subs: dict[str, SubscriberQueue] = {}
        self.published_count: int = 0

    def subscribe(
        self,
        *,
        role: str = "dispatcher",
        channels: set[str] | None = None,
        format_mode: str = "native",
        maxsize: int = 64,
    ) -> SubscriberQueue:
        sub_id = f"sub-{uuid.uuid4().hex[:10]}"
        sub = SubscriberQueue(
            subscriber_id=sub_id,
            role=role,
            channels=set(channels or {"global"}),
            format_mode=format_mode,
            queue=asyncio.Queue(maxsize=maxsize),
        )
        self._subs[sub_id] = sub
        return sub

    def unsubscribe(self, subscriber_id: str) -> None:
        self._subs.pop(subscriber_id, None)

    @property
    def client_count(self) -> int:
        return len(self._subs)

    async def publish(self, event: EventEnvelope) -> None:
        self.published_count += 1
        ev_channels = channels_for_event(event)
        ev_type = str(event.type)
        is_droppable = ev_type in DROPPABLE_EVENT_TYPES

        for sub in list(self._subs.values()):
            if not (sub.channels & ev_channels):
                continue
            if sub.queue.full():
                if is_droppable:
                    with contextlib.suppress(asyncio.QueueEmpty):
                        sub.queue.get_nowait()
                        sub.dropped_noncritical += 1
                else:
                    # Never silently drop handshake, hold, divert, or alert events:
                    # drain an older droppable GPS tick if any, else keep critical event.
                    kept: list[EventEnvelope | dict[str, Any]] = []
                    dropped_one = False
                    while not sub.queue.empty():
                        item = sub.queue.get_nowait()
                        if (
                            not dropped_one
                            and isinstance(item, EventEnvelope)
                            and str(item.type) in DROPPABLE_EVENT_TYPES
                        ):
                            dropped_one = True
                            sub.dropped_noncritical += 1
                            continue
                        kept.append(item)
                    for item in kept:
                        with contextlib.suppress(asyncio.QueueFull):
                            sub.queue.put_nowait(item)
            with contextlib.suppress(asyncio.QueueFull):
                sub.queue.put_nowait(event)
