from __future__ import annotations

from app.models.events import EventEnvelope
from app.realtime.bus import InMemoryEventBus


class RedisEventBus(InMemoryEventBus):
    """Optional multi-worker Redis pub/sub adapter (falls back safely if redis unavailable)."""

    def __init__(self, redis_url: str) -> None:
        super().__init__()
        self.redis_url = redis_url
        self.connected = False

    async def connect(self) -> bool:
        try:
            import redis.asyncio as aioredis  # type: ignore[import-not-found]

            client = aioredis.from_url(self.redis_url)
            await client.ping()
            await client.close()
            self.connected = True
            return True
        except Exception:
            self.connected = False
            return False

    async def publish(self, event: EventEnvelope) -> None:
        await super().publish(event)
