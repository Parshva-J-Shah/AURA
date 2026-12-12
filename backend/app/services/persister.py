from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

DbWork = Callable[[AsyncSession], Awaitable[None]]


class WriteAheadPersister:
    """
    Non-blocking async write-ahead queue so crew critical-path requests never wait on DB locks.
    On failure, drops to degraded in-memory mode rather than failing a dispatch call.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession] | None) -> None:
        self._session_factory = session_factory
        self._queue: asyncio.Queue[tuple[DbWork, asyncio.Future[None] | None]] = asyncio.Queue(
            maxsize=4096
        )
        self._task: asyncio.Task[None] | None = None
        self.db_degraded: bool = False
        self.dropped_writes: int = 0

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._worker())

    async def stop(self) -> None:
        await self.flush()
        if self._task is not None and not self._task.done():
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
        self._task = None

    def enqueue(self, work: DbWork) -> None:
        """Fire-and-forget enqueue for crew path endpoints (0 ms DB wait)."""
        if self._session_factory is None:
            return
        try:
            self._queue.put_nowait((work, None))
        except asyncio.QueueFull:
            self.dropped_writes += 1
            self.db_degraded = True

    async def flush(self) -> None:
        if self._session_factory is None:
            return
        if self._task is None or self._task.done():
            while not self._queue.empty():
                work, fut = self._queue.get_nowait()
                await self._execute_work(work, fut)
                self._queue.task_done()
            return
        await self._queue.join()

    async def _execute_work(self, work: DbWork, fut: asyncio.Future[None] | None) -> None:
        assert self._session_factory is not None
        try:
            async with self._session_factory() as session:
                await work(session)
                await session.commit()
            self.db_degraded = False
        except Exception:
            self.db_degraded = True
        finally:
            if fut is not None and not fut.done():
                fut.set_result(None)

    async def _worker(self) -> None:
        while True:
            work, fut = await self._queue.get()
            try:
                await self._execute_work(work, fut)
            finally:
                self._queue.task_done()


def noop_async(_session: Any) -> Awaitable[None]:  # helper signature
    async def _inner() -> None:
        return None

    return _inner()
