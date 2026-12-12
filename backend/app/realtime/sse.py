from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.deps import RuntimeContainer, get_container
from app.models.events import EventEnvelope
from app.realtime.adapter import to_frontend_bus_event

router = APIRouter(tags=["realtime"])


@router.get("/sse", summary="Server-Sent Events fallback stream")
async def sse_endpoint(
    request: Request,
    role: str = Query(default="dispatcher"),
    since_seq: int = Query(default=0),
    channels: str = Query(default="global"),
    format_mode: str = Query(default="native", alias="format"),
    max_events: int = Query(default=0, ge=0),
) -> StreamingResponse:
    container: RuntimeContainer = get_container(request)
    sub_channels = {ch.strip() for ch in channels.split(",") if ch.strip()} or {"global"}
    sub = container.bus.subscribe(role=role, channels=sub_channels, format_mode=format_mode)

    async def event_stream() -> AsyncIterator[str]:
        sent = 0
        try:
            replay = container.replay_buffer.since(since_seq)
            if replay.resync_required:
                msg = json.dumps({"resync_required": True, "resync_url": "/v1/sim/state"})
                yield f"event: resync_required\ndata: {msg}\n\n"
            else:
                for ev in replay.events:
                    redacted = container.redactor(ev, role)
                    payload = (
                        to_frontend_bus_event(redacted).model_dump(mode="json")
                        if format_mode == "bus"
                        else redacted.model_dump(mode="json")
                    )
                    yield f"id: {ev.seq}\nevent: {ev.type}\ndata: {json.dumps(payload)}\n\n"
                    sent += 1
                    if max_events > 0 and sent >= max_events:
                        return

            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(sub.queue.get(), timeout=15.0)
                    if isinstance(item, EventEnvelope):
                        redacted = container.redactor(item, role)
                        payload = (
                            to_frontend_bus_event(redacted).model_dump(mode="json")
                            if format_mode == "bus"
                            else redacted.model_dump(mode="json")
                        )
                        yield f"id: {item.seq}\nevent: {item.type}\ndata: {json.dumps(payload)}\n\n"
                        sent += 1
                        if max_events > 0 and sent >= max_events:
                            break
                except TimeoutError:
                    yield f": heartbeat sim_ts={container.clock.now_min()}\n\n"
        finally:
            container.bus.unsubscribe(sub.subscriber_id)

    return StreamingResponse(event_stream(), media_type="text/event-stream")
