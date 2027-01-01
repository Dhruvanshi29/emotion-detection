"""In-process pub/sub for live UI updates.

Events are *hints*, never content: they say that something changed (an emotion
signal was saved, a reminder fired) and the browser re-reads the normal,
authorized REST endpoints. No journal, chat or transcript text passes through.

The hub is process-local, matching the single-instance deployment in
``render.yaml``. With several web replicas a browser only hears events raised
by its own replica; the UI's slow polling covers the rest.
"""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator, Dict, List

log = logging.getLogger(__name__)

# A browser that stops reading must not grow memory without bound.
_QUEUE_SIZE = 64
# Roughly "tabs plus devices"; the oldest stream is closed beyond this.
MAX_STREAMS_PER_USER = 8

Event = Dict[str, object]
_CLOSE: Event = {"type": "close"}

_subscribers: Dict[str, List["asyncio.Queue[Event]"]] = {}


def _offer(queue: "asyncio.Queue[Event]", event: Event) -> None:
    if queue.full():
        # Every event only means "re-read", so dropping the oldest is safe.
        queue.get_nowait()
    queue.put_nowait(event)


def publish(user_id: str, event_type: str, **data: object) -> None:
    """Notify every open stream of one user. Never raises, never blocks."""
    for queue in list(_subscribers.get(user_id, ())):
        _offer(queue, {"type": event_type, **data})


def is_close(event: Event) -> bool:
    return event is _CLOSE


@asynccontextmanager
async def subscribe(user_id: str) -> AsyncIterator["asyncio.Queue[Event]"]:
    queue: "asyncio.Queue[Event]" = asyncio.Queue(maxsize=_QUEUE_SIZE)
    streams = _subscribers.setdefault(user_id, [])
    streams.append(queue)
    while len(streams) > MAX_STREAMS_PER_USER:
        _offer(streams.pop(0), _CLOSE)
    try:
        yield queue
    finally:
        current = _subscribers.get(user_id)
        if current is not None:
            if queue in current:
                current.remove(queue)
            if not current:
                _subscribers.pop(user_id, None)


def stream_count(user_id: str) -> int:
    return len(_subscribers.get(user_id, ()))
