"""Live event stream (Server-Sent Events)."""
from __future__ import annotations

import asyncio
import json
import time

from fastapi import APIRouter
from sse_starlette.sse import EventSourceResponse

from app.api.deps import CurrentUser
from app.services import realtime

router = APIRouter(prefix="/realtime", tags=["realtime"])

# Authentication happens when the stream opens. Ending it regularly makes the
# browser reconnect with a current token, so a signed-out or revoked session
# cannot keep listening indefinitely.
STREAM_MAX_SECONDS = 10 * 60


@router.get("/events")
async def events(user: CurrentUser) -> EventSourceResponse:
    user_id = user.id

    async def source():
        deadline = time.monotonic() + STREAM_MAX_SECONDS
        async with realtime.subscribe(user_id) as queue:
            yield {"event": "ready", "data": "{}"}
            while (remaining := deadline - time.monotonic()) > 0:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=remaining)
                except asyncio.TimeoutError:
                    return
                if realtime.is_close(event):
                    return
                yield {"event": str(event["type"]), "data": json.dumps(event)}

    return EventSourceResponse(
        source(), ping=20, headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    )
