"""Persist EmotionEvent + EmotionScore rows and query them for endpoints."""
from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from sqlalchemy import delete, desc, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.emotion import EmotionEvent, EmotionScore
from app.services import realtime
from app.services.emotion.text import EmotionAnalyzer, TextEmotionResult


async def analyze_and_persist(
    db: AsyncSession,
    analyzer: EmotionAnalyzer,
    *,
    user_id: str,
    text: str,
    source: str,
    source_ref_id: Optional[str] = None,
) -> tuple[EmotionEvent, TextEmotionResult]:
    result = await analyzer.analyze(text)
    event = await persist_result(
        db,
        user_id=user_id,
        text=text,
        source=source,
        source_ref_id=source_ref_id,
        result=result,
    )
    return event, result


async def persist_result(
    db: AsyncSession,
    *,
    user_id: str,
    text: str,
    source: str,
    source_ref_id: Optional[str],
    result: TextEmotionResult,
) -> EmotionEvent:
    """Persist a pre-computed analyzer result. Kept separate from analysis so
    endpoints can run the LLM call outside any DB transaction (Neon's SSL
    proxy will close idle connections held during long HTTP calls)."""
    if source == "journal" and source_ref_id:
        # One signal per entry. Re-reflecting or editing replaces the previous
        # one; otherwise each click counted again in every dashboard chart.
        stale = select(EmotionEvent.id).where(
            EmotionEvent.user_id == user_id,
            EmotionEvent.source == source,
            EmotionEvent.source_ref_id == source_ref_id,
        )
        await db.execute(delete(EmotionScore).where(EmotionScore.event_id.in_(stale)))
        await db.execute(
            delete(EmotionEvent).where(
                EmotionEvent.user_id == user_id,
                EmotionEvent.source == source,
                EmotionEvent.source_ref_id == source_ref_id,
            )
        )

    event = EmotionEvent(
        user_id=user_id,
        source=source,
        source_ref_id=source_ref_id,
        text=text[:4000] if text else None,
        dominant_emotion=result.dominant_emotion,
        sentiment=result.sentiment,
        confidence=result.confidence,
        signals=result.signals,
        provider=result.provider,
        model=result.model,
    )
    db.add(event)
    await db.flush()

    for emo, score in result.scores.items():
        db.add(EmotionScore(event_id=event.id, emotion=emo, score=float(score)))

    await db.commit()
    await db.refresh(event)
    realtime.publish(user_id, "emotion", source=source, ref_id=source_ref_id)
    return event


async def delete_check_in(db: AsyncSession, *, user_id: str, event_id: str) -> bool:
    """Take back a mood tap. Signals from chats or journals follow their source."""
    event = (
        await db.execute(
            select(EmotionEvent)
            .where(
                EmotionEvent.id == event_id,
                EmotionEvent.user_id == user_id,
                EmotionEvent.source == "adhoc",
                EmotionEvent.source_ref_id.is_(None),
            )
            .options(selectinload(EmotionEvent.scores))
        )
    ).scalar_one_or_none()
    if event is None:
        return False
    await db.delete(event)
    await db.commit()
    realtime.publish(user_id, "emotion", source="adhoc", ref_id=None)
    return True


async def scrub_text_for_refs(
    db: AsyncSession, *, user_id: str, source: str, ref_ids: Optional[List[str]] = None
) -> None:
    """Forget the words behind a signal when its source is deleted.

    Events keep a copy of the analyzed text plus quoted phrases. The caller
    commits. ``ref_ids=None`` covers every event of that source.
    """
    stmt = update(EmotionEvent).where(
        EmotionEvent.user_id == user_id, EmotionEvent.source == source
    )
    if ref_ids is not None:
        stmt = stmt.where(EmotionEvent.source_ref_id.in_(ref_ids))
    await db.execute(
        stmt.values(text=None, signals=None).execution_options(synchronize_session=False)
    )


async def list_events(
    db: AsyncSession,
    *,
    user_id: str,
    limit: int = 50,
    since: Optional[datetime] = None,
    source: Optional[str] = None,
) -> List[EmotionEvent]:
    stmt = (
        select(EmotionEvent)
        .where(EmotionEvent.user_id == user_id)
        .options(selectinload(EmotionEvent.scores))
        .order_by(desc(EmotionEvent.created_at))
        .limit(min(limit, 500))
    )
    if since is not None:
        stmt = stmt.where(EmotionEvent.created_at >= since)
    if source:
        stmt = stmt.where(EmotionEvent.source == source)
    return list((await db.execute(stmt)).scalars().all())


async def get_event_for_ref(
    db: AsyncSession,
    *,
    user_id: str,
    source_ref_id: str,
) -> Optional[EmotionEvent]:
    stmt = (
        select(EmotionEvent)
        .where(
            EmotionEvent.user_id == user_id,
            EmotionEvent.source_ref_id == source_ref_id,
        )
        .options(selectinload(EmotionEvent.scores))
        .order_by(desc(EmotionEvent.created_at))
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()
