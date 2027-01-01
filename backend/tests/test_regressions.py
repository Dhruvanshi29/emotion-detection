"""Regressions for defects found while adding live updates."""
from __future__ import annotations

import io
import json
import math
import struct
import wave

import pytest
from sqlalchemy import select

from app.models.emotion import EmotionEvent
from app.models.task_job import TaskJob
from app.models.user import User
from app.services import realtime, task_queue
from app.services.ai.llm import LLMResponse
from app.services.audio.features import extract_features
from app.services.emotion.text import LLMEmotionAnalyzer, _coerce_result, _lexicon_analyze
from app.services.safety import classify


async def _headers(client, email: str) -> dict:
    creds = {"email": email, "password": "wellness123"}
    await client.post("/auth/register", json=creds)
    r = await client.post("/auth/login", json=creds)
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _events_of(client, db_session, headers) -> list[EmotionEvent]:
    uid = (await client.get("/users/me", headers=headers)).json()["id"]
    stmt = select(EmotionEvent).where(EmotionEvent.user_id == uid)
    return list((await db_session.execute(stmt)).scalars().all())


FACE = {
    "sample_count": 20,
    "faces_detected_ratio": 0.9,
    "scores": {"joy": 0.7, "neutral": 0.3},
}


# ---------- safety ----------


@pytest.mark.parametrize(
    "text",
    [
        "I keep thinking about killing myself",
        "I've been hurting myself",
        "I want to end it all",
        "everyone would be better off without me",
        "i wanna die",
        "I do not want to live",
        "I don't want to be here anymore",
        "I just don't want to be.",
        "I've thought about ending my life",
    ],
)
def test_crisis_language_is_high_risk(text):
    assert classify(text).level == "high"


@pytest.mark.parametrize("text", ["I don't want to be late", "I don't want to be a burden at work"])
def test_ordinary_reluctance_is_not_high_risk(text):
    assert classify(text).level != "high"


@pytest.mark.asyncio
async def test_crisis_journal_entry_gets_safety_copy_without_llm():
    from app.services.ai.journal import LLMJournalReflector

    class Explodes:
        async def complete(self, *a, **k):
            raise AssertionError("the model must not be called")

    result = await LLMJournalReflector(Explodes()).reflect(
        title=None, content="I keep thinking about killing myself", mood=1
    )
    assert result.provider == "safety"
    assert "988" in result.summary


# ---------- text emotion ----------


@pytest.mark.parametrize(
    "text,expected",
    [
        ("I am not happy", "sadness"),
        ("I'm not angry anymore", "neutral"),
        ("I don\u2019t feel sad", "neutral"),
        ("I went down the stairs", "neutral"),
        ("I'm not angry, I'm just scared", "fear"),
        ("I feel heavy today.", "sadness"),
        ("I feel light today.", "joy"),
    ],
)
def test_lexicon_understands_negation_and_checkin_words(text, expected):
    assert _lexicon_analyze(text).dominant_emotion == expected


def test_nan_from_model_is_not_treated_as_certainty():
    data = json.loads('{"scores":{"joy":NaN,"sadness":0.9},"confidence":Infinity}')
    result = _coerce_result(data, provider="p", model="m")
    assert result.dominant_emotion == "sadness"
    assert result.scores["joy"] == 0.0
    assert math.isfinite(result.confidence)


@pytest.mark.asyncio
@pytest.mark.parametrize("payload", ["[1, 2]", '{"scores": [1, 2]}', '"joy"', "no json"])
async def test_malformed_model_output_never_crashes(payload):
    class Router:
        async def complete(self, *a, **k):
            return LLMResponse(text=payload, provider="nvidia", model="m")

    result = await LLMEmotionAnalyzer(Router()).analyze("I am sad")
    assert abs(sum(result.scores.values()) - 1) < 1e-6
    if not payload.startswith("{"):
        assert result.provider == "lexicon"


# ---------- face ----------


@pytest.mark.asyncio
async def test_face_submission_needs_a_face(client):
    h = await _headers(client, "noface@example.com")
    await client.patch("/users/me", headers=h, json={"camera_consent": True})
    r = await client.post("/emotion/video", headers=h, json={**FACE, "faces_detected_ratio": 0})
    assert r.status_code == 422
    assert (await client.get("/emotion/face", headers=h)).json() == []


@pytest.mark.asyncio
async def test_surprise_is_not_negative(client):
    h = await _headers(client, "surprise@example.com")
    await client.patch("/users/me", headers=h, json={"camera_consent": True})
    r = await client.post("/emotion/video", headers=h, json={**FACE, "scores": {"surprise": 1.0}})
    assert r.json()["sentiment"] == "neutral"


# ---------- journal ----------


@pytest.mark.asyncio
async def test_editing_entry_refreshes_reflection_and_clears_fields(client):
    h = await _headers(client, "edit@example.com")
    entry = (
        await client.post(
            "/journal", headers=h, json={"title": "T", "content": "so happy", "mood": 5, "tags": ["a"]}
        )
    ).json()
    calls = len(client.stub_emotion.calls)
    r = await client.patch(
        f"/journal/{entry['id']}",
        headers=h,
        json={"title": None, "content": "now sad", "mood": None, "tags": []},
    )
    assert r.status_code == 200
    body = r.json()
    assert (body["title"], body["mood"], body["tags"]) == (None, None, None)
    assert body["analysis"] is None  # The old one described different words.
    assert client.stub_emotion.calls[calls:] == ["now sad"]
    assert (await client.get(f"/journal/{entry['id']}", headers=h)).json()["analysis"]

    events = (await client.get("/emotion/events?source=journal", headers=h)).json()
    assert [e["dominant_emotion"] for e in events] == ["sadness"]


@pytest.mark.asyncio
async def test_re_reflecting_does_not_inflate_the_dashboard(client):
    h = await _headers(client, "reflect@example.com")
    entry = (await client.post("/journal", headers=h, json={"content": "so happy"})).json()
    for _ in range(3):
        await client.post(f"/journal/{entry['id']}/analyze", headers=h)
    summary = (await client.get("/dashboard/summary", headers=h)).json()
    assert summary["total_emotion_events"] == 1


@pytest.mark.asyncio
async def test_invisible_only_text_is_rejected_not_a_server_error(client):
    h = await _headers(client, "invisible@example.com")
    assert (await client.post("/journal", headers=h, json={"content": "\u200b"})).status_code == 422
    for path in ("/chat/message", "/chat/message/stream"):
        assert (await client.post(path, headers=h, json={"content": "\u200b"})).status_code == 422


# ---------- privacy ----------


@pytest.mark.asyncio
async def test_deleting_sources_also_forgets_their_words(client, db_session):
    h = await _headers(client, "forget@example.com")
    entry = (await client.post("/journal", headers=h, json={"content": "happy secret"})).json()
    chat = (await client.post("/chat/message", headers=h, json={"content": "sad secret"})).json()
    await client.delete(f"/journal/{entry['id']}", headers=h)
    await client.delete(f"/chat/conversations/{chat['conversation_id']}", headers=h)
    events = await _events_of(client, db_session, h)
    assert len(events) == 2
    assert all(e.text is None and e.signals is None for e in events)


@pytest.mark.asyncio
async def test_result_for_a_deleted_entry_is_discarded(client, db_session):
    from app.api.journal import _analyze_entry_bg

    h = await _headers(client, "late@example.com")
    entry = (
        await client.post("/journal", headers=h, json={"content": "happy", "analyze": False})
    ).json()
    user_id = (await client.get("/users/me", headers=h)).json()["id"]
    await client.delete(f"/journal/{entry['id']}", headers=h)
    await _analyze_entry_bg(
        client.stub_journal, client.stub_emotion,
        user_id=user_id, entry_id=entry["id"], title=None, content="happy", mood=None,
    )
    assert await _events_of(client, db_session, h) == []


@pytest.mark.asyncio
async def test_export_omits_authenticator_secret(client):
    h = await _headers(client, "export@example.com")
    secret = (
        await client.post("/auth/mfa/setup", headers=h, json={"password": "wellness123"})
    ).json()["secret"]
    export = await client.get("/privacy/export", headers=h)
    assert export.status_code == 200
    assert secret not in export.text
    assert "mfa_secret" not in export.json()["user"]


@pytest.mark.asyncio
async def test_profile_consent_changes_are_recorded_once(client):
    h = await _headers(client, "ledger@example.com")
    for _ in range(2):
        await client.patch("/users/me", headers=h, json={"camera_consent": True})
    history = (await client.get("/consent", headers=h)).json()["history"]
    assert [(e["kind"], e["granted"], e["source"]) for e in history] == [("camera", True, "profile")]


# ---------- chat ----------


@pytest.mark.asyncio
async def test_replying_moves_conversation_to_the_top(client):
    h = await _headers(client, "order@example.com")
    first = (await client.post("/chat/message", headers=h, json={"content": "one"})).json()
    await client.post("/chat/message", headers=h, json={"content": "two"})
    await client.post(
        "/chat/message", headers=h,
        json={"content": "again", "conversation_id": first["conversation_id"]},
    )
    listed = (await client.get("/chat/conversations", headers=h)).json()
    assert listed[0]["id"] == first["conversation_id"]


# ---------- queue ----------


@pytest.mark.asyncio
async def test_failed_job_does_not_block_the_rest(db_session, monkeypatch):
    done: list[str] = []

    async def run(db, row):
        if row.dedupe_key == "bad":
            db.add(User(email=None, hashed_password=None))  # Violates NOT NULL.
            await db.flush()
        done.append(row.dedupe_key)

    monkeypatch.setattr(task_queue, "_run_payload", run)
    for key in ("bad", "good"):
        await task_queue.enqueue(db_session, kind="x", dedupe_key=key, payload={})
    assert await task_queue.process_pending(db_session) == 1
    rows = (await db_session.execute(select(TaskJob))).scalars().all()
    assert done == ["good"]
    assert {r.dedupe_key: r.status for r in rows} == {"bad": "queued", "good": "completed"}
    assert all(r.locked_at is None for r in rows)


# ---------- audio ----------


@pytest.mark.parametrize("width,channels", [(1, 1), (2, 1), (2, 2), (4, 1)])
def test_wav_features_across_formats(width, channels):
    rate, peak = 16000, {1: 127, 2: 32767, 4: 2**31 - 1}[width]
    code = {1: "B", 2: "h", 4: "i"}[width]
    body = bytearray()
    for i in range(rate * 2):  # One second of tone, one of silence.
        v = int(0.5 * peak * math.sin(2 * math.pi * 200 * i / rate)) if i < rate else 0
        body += struct.pack("<" + code, v + (128 if width == 1 else 0)) * channels
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(width)
        wf.setframerate(rate)
        wf.writeframes(bytes(body))
    f = extract_features(buf.getvalue(), content_type="audio/wav")
    assert f.duration_seconds == pytest.approx(2.0)
    assert f.energy_rms == pytest.approx(0.25, abs=0.01)
    assert f.pause_ratio == pytest.approx(0.5, abs=0.03)


# ---------- live events ----------


@pytest.mark.asyncio
async def test_saving_signals_notifies_only_their_owner(client):
    h = await _headers(client, "live@example.com")
    other = await _headers(client, "other@example.com")
    uid = (await client.get("/users/me", headers=h)).json()["id"]
    other_uid = (await client.get("/users/me", headers=other)).json()["id"]
    async with realtime.subscribe(uid) as mine, realtime.subscribe(other_uid) as theirs:
        await client.post("/emotion/text", headers=h, json={"text": "a happy secret"})
        event = mine.get_nowait()
        assert event["type"] == "emotion"
        assert "secret" not in json.dumps(event)
        assert theirs.empty()
    assert realtime.stream_count(uid) == 0


@pytest.mark.asyncio
async def test_slow_reader_and_extra_streams_stay_bounded():
    async with realtime.subscribe("u") as queue:
        for i in range(500):
            realtime.publish("u", "emotion", n=i)
        assert queue.qsize() == queue.maxsize
    streams = [realtime.subscribe("u") for _ in range(realtime.MAX_STREAMS_PER_USER + 1)]
    queues = [await s.__aenter__() for s in streams]
    assert realtime.is_close(queues[0].get_nowait())
    assert realtime.stream_count("u") == realtime.MAX_STREAMS_PER_USER
    for s in streams:
        await s.__aexit__(None, None, None)
    assert realtime.stream_count("u") == 0


@pytest.mark.asyncio
async def test_live_stream_requires_sign_in(client):
    assert (await client.get("/realtime/events")).status_code == 401


@pytest.mark.asyncio
async def test_a_mood_check_in_can_be_undone_only_by_its_owner(client, db_session):
    mine = await _headers(client, "undo-mine@example.com")
    other = await _headers(client, "undo-other@example.com")
    tap = {"text": "I feel steady today.", "source": "adhoc"}
    event_id = (await client.post("/emotion/text", headers=mine, json=tap)).json()["event_id"]
    from_chat = {**tap, "source": "chat", "source_ref_id": "m1"}
    chat_id = (await client.post("/emotion/text", headers=mine, json=from_chat)).json()["event_id"]

    assert (await client.delete(f"/emotion/events/{event_id}", headers=other)).status_code == 404
    assert (await client.delete(f"/emotion/events/{chat_id}", headers=mine)).status_code == 404
    assert (await client.delete(f"/emotion/events/{event_id}", headers=mine)).status_code == 204
    assert [e.id for e in await _events_of(client, db_session, mine)] == [chat_id]
