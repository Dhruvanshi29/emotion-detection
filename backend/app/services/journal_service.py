"""Journal CRUD + AI reflection orchestration (plan §4, §10)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.journal import JournalAnalysis, JournalEntry
from app.services import emotion_service, realtime
from app.services.ai.journal import JournalReflection, JournalReflector


async def create_entry(
    db: AsyncSession,
    *,
    user_id: str,
    title: Optional[str],
    content: str,
    mood: Optional[int],
    tags: Optional[List[str]],
) -> JournalEntry:
    from app.services.ai.safety.prompt_guard import sanitize_user_text

    content = sanitize_user_text(content, max_len=20000)
    if not content:
        raise ValueError("empty entry after sanitization")
    if title:
        title = sanitize_user_text(title, max_len=200) or None
    entry = JournalEntry(
        user_id=user_id,
        title=title,
        content=content,
        mood=mood,
        tags=tags,
    )
    db.add(entry)
    await db.commit()
    fetched = await get_entry(db, user_id=user_id, entry_id=entry.id)
    assert fetched is not None
    return fetched


async def get_entry(
    db: AsyncSession, *, user_id: str, entry_id: str
) -> Optional[JournalEntry]:
    stmt = (
        select(JournalEntry)
        .where(JournalEntry.id == entry_id, JournalEntry.user_id == user_id)
        .options(selectinload(JournalEntry.analysis))
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def is_current(
    db: AsyncSession, *, user_id: str, entry_id: str, content: str
) -> bool:
    """Whether a finished analysis still applies.

    Analysis can take minutes. If the entry was edited or deleted meanwhile,
    saving the result would show a stale reflection or resurrect deleted text.
    """
    entry = await get_entry(db, user_id=user_id, entry_id=entry_id)
    return entry is not None and entry.content == content


async def list_entries(
    db: AsyncSession,
    *,
    user_id: str,
    limit: int = 50,
    offset: int = 0,
) -> List[JournalEntry]:
    stmt = (
        select(JournalEntry)
        .where(JournalEntry.user_id == user_id)
        .options(selectinload(JournalEntry.analysis))
        .order_by(desc(JournalEntry.created_at))
        .offset(max(0, offset))
        .limit(min(max(1, limit), 200))
    )
    return list((await db.execute(stmt)).scalars().all())


async def count_entries(db: AsyncSession, *, user_id: str) -> int:
    stmt = select(func.count(JournalEntry.id)).where(JournalEntry.user_id == user_id)
    return int((await db.execute(stmt)).scalar_one() or 0)


async def update_entry(
    db: AsyncSession,
    *,
    user_id: str,
    entry_id: str,
    changes: Dict[str, Any],
) -> Tuple[Optional[JournalEntry], bool]:
    """Apply the fields the client sent; ``None`` clears title, mood or tags.

    Returns the entry and whether its text changed. Changed text drops the old
    reflection, which described words that are no longer there.
    """
    from app.services.ai.safety.prompt_guard import sanitize_user_text

    entry = await get_entry(db, user_id=user_id, entry_id=entry_id)
    if entry is None:
        return None, False
    content_changed = False
    if changes.get("content") is not None:
        content = sanitize_user_text(changes["content"], max_len=20000)
        if not content:
            raise ValueError("empty entry after sanitization")
        content_changed = content != entry.content
        entry.content = content
    if "title" in changes:
        entry.title = sanitize_user_text(changes["title"] or "", max_len=200) or None
    if "mood" in changes:
        entry.mood = changes["mood"]
    if "tags" in changes:
        entry.tags = changes["tags"] or None
    if content_changed and entry.analysis is not None:
        entry.analysis = None
    await db.commit()
    db.expire(entry)
    return await get_entry(db, user_id=user_id, entry_id=entry_id), content_changed


async def delete_entry(
    db: AsyncSession, *, user_id: str, entry_id: str
) -> bool:
    entry = await get_entry(db, user_id=user_id, entry_id=entry_id)
    if entry is None:
        return False
    await emotion_service.scrub_text_for_refs(
        db, user_id=user_id, source="journal", ref_ids=[entry_id]
    )
    await db.delete(entry)
    await db.commit()
    return True


async def analyze_entry(
    db: AsyncSession,
    reflector: JournalReflector,
    *,
    user_id: str,
    entry_id: str,
) -> Tuple[Optional[JournalEntry], Optional[JournalReflection]]:
    """Load entry, run reflection outside the DB session, then upsert analysis."""
    entry = await get_entry(db, user_id=user_id, entry_id=entry_id)
    if entry is None:
        return None, None
    title = entry.title
    content = entry.content
    mood = entry.mood

    reflection = await reflector.reflect(title=title, content=content, mood=mood)
    entry = await persist_reflection(
        db, user_id=user_id, entry_id=entry_id, reflection=reflection
    )
    return entry, reflection


async def persist_reflection(
    db: AsyncSession,
    *,
    user_id: str,
    entry_id: str,
    reflection: JournalReflection,
) -> Optional[JournalEntry]:
    entry = await get_entry(db, user_id=user_id, entry_id=entry_id)
    if entry is None:
        return None
    if entry.analysis is not None:
        await db.delete(entry.analysis)
        await db.flush()

    analysis = JournalAnalysis(
        entry_id=entry.id,
        summary=reflection.summary,
        themes=reflection.themes or None,
        reflection_prompt=reflection.reflection_prompt,
        key_feelings=reflection.key_feelings or None,
        dominant_emotion=reflection.dominant_emotion,
        sentiment=reflection.sentiment,
        confidence=reflection.confidence,
        provider=reflection.provider,
        model=reflection.model,
    )
    db.add(analysis)
    await db.commit()
    db.expire(entry)
    entry = await get_entry(db, user_id=user_id, entry_id=entry_id)
    realtime.publish(user_id, "journal", entry_id=entry_id)
    return entry
