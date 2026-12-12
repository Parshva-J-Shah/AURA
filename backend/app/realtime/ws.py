from __future__ import annotations

import asyncio
import contextlib
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.deps import RuntimeContainer
from app.models.events import EventEnvelope
from app.realtime.adapter import to_frontend_bus_event

router = APIRouter(tags=["realtime"])


def _serialize_ws_item(
    item: EventEnvelope | dict[str, Any],
    *,
    role: str,
    format_mode: str,
    container: RuntimeContainer,
) -> dict[str, Any]:
    if isinstance(item, dict):
        return item
    redacted = container.redactor(item, role)
    if format_mode == "bus":
        return to_frontend_bus_event(redacted).model_dump(mode="json")
    return redacted.model_dump(mode="json")


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    role: str = Query(default="dispatcher"),
    token: str = Query(default=""),  # noqa: ARG001
    since_seq: int = Query(default=0),
    channels: str = Query(default="global"),
    format_mode: str = Query(default="native", alias="format"),
    heartbeat_s: float = Query(default=15.0, ge=0.2, le=60.0),
) -> None:
    await websocket.accept()
    container: RuntimeContainer = websocket.app.state.container
    sub_channels = {ch.strip() for ch in channels.split(",") if ch.strip()} or {"global"}
    sub = container.bus.subscribe(
        role=role,
        channels=sub_channels,
        format_mode=format_mode,
    )

    try:
        # 1. Replay missed events by since_seq if requested
        if since_seq > 0:
            replay = container.replay_buffer.since(since_seq)
            if replay.resync_required:
                await websocket.send_json(
                    {
                        "type": "resync_required",
                        "since_seq": since_seq,
                        "oldest_seq": replay.oldest_seq,
                        "latest_seq": replay.latest_seq,
                        "resync_url": "/v1/sim/state",
                    }
                )
            else:
                for ev in replay.events:
                    await websocket.send_json(
                        _serialize_ws_item(
                            ev, role=role, format_mode=format_mode, container=container
                        )
                    )

        async def _reader() -> None:
            while True:
                msg = await websocket.receive_json()
                if isinstance(msg, dict) and msg.get("type") == "ping":
                    await websocket.send_json({"type": "pong", "sim_ts": container.clock.now_min()})

        async def _writer() -> None:
            while True:
                try:
                    item = await asyncio.wait_for(sub.queue.get(), timeout=heartbeat_s)
                    await websocket.send_json(
                        _serialize_ws_item(
                            item, role=role, format_mode=format_mode, container=container
                        )
                    )
                except TimeoutError:
                    await websocket.send_json(
                        {"type": "heartbeat", "sim_ts": container.clock.now_min()}
                    )

        reader_task = asyncio.create_task(_reader())
        writer_task = asyncio.create_task(_writer())
        done, pending = await asyncio.wait(
            {reader_task, writer_task}, return_when=asyncio.FIRST_COMPLETED
        )
        for t in pending:
            t.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await t
        for t in done:
            with contextlib.suppress(WebSocketDisconnect, asyncio.CancelledError):
                t.result()
    except WebSocketDisconnect:
        pass
    finally:
        container.bus.unsubscribe(sub.subscriber_id)
