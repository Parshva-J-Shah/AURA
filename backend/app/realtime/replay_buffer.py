from __future__ import annotations

from collections import deque
from dataclasses import dataclass

from app.models.events import EventEnvelope


@dataclass(frozen=True)
class ReplayQueryResult:
    resync_required: bool
    events: tuple[EventEnvelope, ...]
    oldest_seq: int
    latest_seq: int


class ReplayBuffer:
    """Bounded ring buffer allowing WebSocket/SSE clients to resume by since_seq."""

    def __init__(self, max_events: int = 2000) -> None:
        self._buf: deque[EventEnvelope] = deque(maxlen=max(1, max_events))

    def push(self, event: EventEnvelope) -> None:
        self._buf.append(event)

    def seed(self, events: list[EventEnvelope]) -> None:
        self._buf.clear()
        for ev in events:
            self._buf.append(ev)

    def since(self, since_seq: int) -> ReplayQueryResult:
        if not self._buf:
            return ReplayQueryResult(
                resync_required=False,
                events=(),
                oldest_seq=0,
                latest_seq=0,
            )
        oldest = self._buf[0].seq
        latest = self._buf[-1].seq
        if since_seq > 0 and since_seq < oldest - 1:
            return ReplayQueryResult(
                resync_required=True,
                events=(),
                oldest_seq=oldest,
                latest_seq=latest,
            )
        missed = tuple(ev for ev in self._buf if ev.seq > since_seq)
        return ReplayQueryResult(
            resync_required=False,
            events=missed,
            oldest_seq=oldest,
            latest_seq=latest,
        )
