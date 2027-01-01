import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Skeleton } from '../components/Skeleton'
import { api, errorMessage } from '../lib/api'
import { EMOTION_EMOJI } from '../lib/emotions'

type Summary = {
  window_days: number
  total_chat_messages: number
  total_conversations: number
  total_journal_entries: number
  total_wellness_sessions: number
  total_emotion_events: number
  total_voice_analyses: number
  total_facial_analyses: number
  active_reminders: number
  active_goals: number
  unread_notifications: number
  dominant_emotion: string | null
  dominant_emotion_percent: number
  sentiment_positive_pct: number
  sentiment_neutral_pct: number
  sentiment_negative_pct: number
  average_journal_mood: number | null
  average_exercise_rating: number | null
  current_streak_days: number
  longest_streak_days: number
  generated_at: string
}

type EmotionsBreakdown = {
  window_days: number
  by_emotion: Record<string, number>
  by_source: Record<string, number>
  by_sentiment: Record<string, number>
  daily: { date: string; counts: Record<string, number> }[]
  total: number
}

type TrendPoint = {
  date: string
  mood_score: number | null
  events: number
  journal_entries: number
  exercise_sessions: number
  journal_mood_avg: number | null
  exercise_rating_avg: number | null
}

type Trends = {
  window_days: number
  granularity: string
  points: TrendPoint[]
  rolling_mood_7d: number | null
  momentum: 'up' | 'down' | 'steady' | 'insufficient_data'
}

type Insights = {
  window_days: number
  highlights: string[]
  top_emotion: string | null
  top_exercise_category: string | null
}

const EMOTION_COLORS: Record<string, string> = {
  joy: 'bg-amber-400',
  sadness: 'bg-blue-400',
  anger: 'bg-rose-500',
  fear: 'bg-violet-500',
  surprise: 'bg-teal-400',
  disgust: 'bg-lime-500',
  neutral: 'bg-slate-400',
}

const SOURCES: Record<string, string> = { adhoc: 'Mood check-ins', text: 'Mood check-ins', video: 'Face' }

function StatCard({
  label,
  value,
  hint,
}: {
  label: string
  value: string | number
  hint?: string
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <div className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">{label}</div>
      <div className="text-2xl font-semibold mt-1">{value}</div>
      {hint && <div className="text-xs text-slate-500 mt-1">{hint}</div>}
    </div>
  )
}

function MoodSparkline({ points }: { points: TrendPoint[] }) {
  if (points.length === 0) return null
  const w = 480
  const h = 80
  const pad = 4
  const vals = points.map((p) => p.mood_score)
  // Map [-1, 1] → [h - pad, pad], nulls skipped.
  const path: string[] = []
  const zeroY = h / 2
  let last: { x: number; y: number } | null = null
  vals.forEach((v, i) => {
    if (v == null) return
    const x = pad + (i / Math.max(points.length - 1, 1)) * (w - pad * 2)
    const y = pad + (1 - (v + 1) / 2) * (h - pad * 2)
    last = { x, y }
    path.push(`${path.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
  })
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} className="text-indigo-500">
      <line
        x1={0}
        x2={w}
        y1={zeroY}
        y2={zeroY}
        stroke="currentColor"
        strokeOpacity={0.2}
        strokeDasharray="4 4"
      />
      {path.length > 0 && (
        <path
          d={path.join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        />
      )}
      {/* A line needs two days; the dot makes the first one visible too. */}
      {last && <circle cx={(last as { x: number }).x} cy={(last as { y: number }).y} r={4} fill="currentColor" />}
    </svg>
  )
}

function EmotionDistribution({ counts }: { counts: Record<string, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  if (total === 0) {
    return <div className="text-sm text-slate-500 italic">Nothing yet.</div>
  }
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1])
  return (
    <div className="space-y-2">
      {entries.map(([e, n]) => {
        const pct = Math.round((100 * n) / total)
        return (
          <div key={e}>
            <div className="flex items-center justify-between text-xs mb-1">
              <span>
                <span className="mr-1">{EMOTION_EMOJI[e] ?? '•'}</span>
                {e}
              </span>
              <span className="text-slate-500">
                {n} · {pct}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full ${EMOTION_COLORS[e] ?? 'bg-slate-400'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function SentimentBar({ summary }: { summary: Summary }) {
  const total =
    summary.sentiment_positive_pct +
    summary.sentiment_neutral_pct +
    summary.sentiment_negative_pct
  if (total === 0) {
    return <div className="text-sm text-slate-500 italic">Nothing yet.</div>
  }
  return (
    <div>
      <div className="h-3 w-full flex rounded-full overflow-hidden">
        <div
          className="bg-emerald-500"
          style={{ width: `${summary.sentiment_positive_pct}%` }}
        />
        <div
          className="bg-slate-400"
          style={{ width: `${summary.sentiment_neutral_pct}%` }}
        />
        <div
          className="bg-rose-500"
          style={{ width: `${summary.sentiment_negative_pct}%` }}
        />
      </div>
      <div className="flex justify-between text-xs mt-1 text-slate-500">
        <span>positive {summary.sentiment_positive_pct}%</span>
        <span>neutral {summary.sentiment_neutral_pct}%</span>
        <span>negative {summary.sentiment_negative_pct}%</span>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const [windowDays, setWindowDays] = useState(7)
  const [moodNote, setMoodNote] = useState('')
  const [saved, setSaved] = useState<{ id: string; mood: string; noted: boolean } | null>(null)
  const dashboardQuery = useQuery({
    queryKey: ['dashboard', windowDays],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const trendWindow = Math.max(windowDays, 14)
      const [s, e, t, i] = await Promise.all([
        api.get<Summary>(`/dashboard/summary?window_days=${windowDays}`),
        api.get<EmotionsBreakdown>(
          `/dashboard/emotions?window_days=${windowDays}`,
        ),
        api.get<Trends>(`/dashboard/trends?window_days=${trendWindow}`),
        api.get<Insights>(`/dashboard/insights?window_days=${windowDays}`),
      ])
      return { summary: s.data, emotions: e.data, trends: t.data, insights: i.data }
    },
  })
  const summary = dashboardQuery.data?.summary ?? null
  const emotions = dashboardQuery.data?.emotions ?? null
  const trends = dashboardQuery.data?.trends ?? null
  const insights = dashboardQuery.data?.insights ?? null
  const loading = dashboardQuery.isPending
  const error = dashboardQuery.error ? errorMessage(dashboardQuery.error, 'Failed to load') : null

  const checkIn = useMutation({
    mutationFn: async ({ mood, note }: { mood: string; note?: string }) => {
      const text = `I feel ${mood} today.${note ? ` ${note}` : ''}`
      const id = (await api.post<{ event_id: string }>('/emotion/text', { text, source: 'adhoc' })).data.event_id
      // A note replaces the bare tap, so one feeling is not counted twice.
      if (note && saved) await api.delete(`/emotion/events/${saved.id}`).catch(() => undefined)
      return { id, mood, noted: !!note }
    },
    onSuccess: (entry) => {
      setSaved(entry)
      setMoodNote('')
      void dashboardQuery.refetch()
    },
  })
  const undo = useMutation({
    mutationFn: (id: string) => api.delete(`/emotion/events/${id}`),
    onSuccess: () => {
      setSaved(null)
      setMoodNote('')
      void dashboardQuery.refetch()
    },
  })
  const busy = checkIn.isPending || undo.isPending
  // The tapped feeling lights up at once, before the server has answered.
  const chosen = checkIn.isPending ? checkIn.variables.mood : saved?.mood

  const momentumLabel = {
    up: 'Your mood has been lifting.',
    down: 'The last days look harder than the ones before.',
    steady: 'Your mood has been about the same.',
    insufficient_data: 'A few more days will show a direction.',
  }[trends?.momentum ?? 'insufficient_data']

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-semibold mb-4">A gentle place to begin</h1>

      <section className="mb-6 rounded-2xl border border-emerald-900/10 bg-emerald-50/70 p-4 dark:border-emerald-200/10 dark:bg-emerald-950/20" aria-labelledby="quick-check-in-title">
        <h2 id="quick-check-in-title" className="text-xl font-semibold">How are you right now?</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">One tap is enough.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Choose today's feeling">
          {[
            ['heavy', '😔'],
            ['tender', '🥹'],
            ['steady', '😌'],
            ['hopeful', '🌤️'],
            ['light', '😊'],
          ].map(([label, emoji]) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              onClick={() => { undo.reset(); checkIn.mutate({ mood: label }) }}
              className={`rounded-full border px-4 py-2 capitalize transition hover:-translate-y-0.5 hover:shadow-sm disabled:opacity-60 ${chosen === label ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-emerald-900/15 bg-white dark:bg-slate-900'}`}
              aria-pressed={chosen === label}
            >
              <span aria-hidden="true">{emoji}</span> {label}
            </button>
          ))}
        </div>
        {saved && !checkIn.isPending && (
          <>
            <p role="status" className="mt-4 flex flex-wrap items-center gap-x-3">
              <span>✓ Saved: feeling {saved.mood}{saved.noted ? ', with your note' : ''}.</span>
              <button type="button" disabled={busy} onClick={() => undo.mutate(saved.id)} className="font-semibold underline">Undo</button>
            </p>
            {!saved.noted && (
              <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); checkIn.mutate({ mood: saved.mood, note: moodNote.trim() }) }}>
                <input
                  value={moodNote}
                  onChange={(event) => setMoodNote(event.target.value)}
                  maxLength={240}
                  placeholder="Add a few words, if you want…"
                  className="min-w-0 flex-1 basis-48 rounded-xl border border-slate-300 bg-white/80 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                  aria-label="Optional mood note"
                />
                <button type="submit" disabled={busy || !moodNote.trim()} className="button button--ghost disabled:opacity-50">Add note</button>
              </form>
            )}
          </>
        )}
        {checkIn.isPending && <p role="status" className="mt-4">Saving…</p>}
        {checkIn.isError && <p role="alert" className="mt-3 text-sm text-rose-700">That did not save. Please try once more.</p>}
        {undo.isError && <p role="alert" className="mt-3 text-sm text-rose-700">That could not be undone. Please try once more.</p>}
      </section>

      {error && (
        <div className="mb-4 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 p-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}
      {loading && !summary && (
        <Skeleton />
      )}

      {summary && (
        <>
          <section className="mb-6 flex items-center gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5" aria-labelledby="insight-title">
            {summary.dominant_emotion && <span className="text-4xl" aria-hidden="true">{EMOTION_EMOJI[summary.dominant_emotion] ?? '•'}</span>}
            <div>
              <h2 id="insight-title" className="text-lg font-semibold">
                {summary.dominant_emotion ? `Mostly ${summary.dominant_emotion} lately` : 'Your patterns will appear here'}
              </h2>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                {summary.dominant_emotion
                  ? `The feeling that came up most in what you shared over the last ${windowDays} days.`
                  : 'Tap how you feel above. That is enough to begin.'}
              </p>
            </div>
          </section>

          <details>
            <summary className="w-fit cursor-pointer rounded-md py-2 font-semibold text-indigo-600">See more about your days</summary>
            <div className="my-4">
              <label htmlFor="dashboard-window" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300 mr-2">
                Show the last
              </label>
              <select
                id="dashboard-window"
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-sm"
                value={windowDays}
                onChange={(e) => setWindowDays(parseInt(e.target.value, 10))}
              >
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
              </select>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
              <StatCard
                label="Chat messages"
                value={summary.total_chat_messages}
                hint={`in ${summary.total_conversations} conversation${summary.total_conversations === 1 ? '' : 's'}`}
              />
              <StatCard
                label="Journal entries"
                value={summary.total_journal_entries}
                hint={
                  summary.average_journal_mood != null
                    ? `average mood ${summary.average_journal_mood.toFixed(1)} out of 5`
                    : undefined
                }
              />
              <StatCard
                label="Wellness sessions"
                value={summary.total_wellness_sessions}
                hint={
                  summary.average_exercise_rating != null
                    ? `you rated them ${summary.average_exercise_rating.toFixed(1)} out of 5`
                    : undefined
                }
              />
              <StatCard
                label="Days in a row"
                value={summary.current_streak_days}
                hint={`your longest: ${summary.longest_streak_days}`}
              />
              <StatCard
                label="Voice reflections"
                value={summary.total_voice_analyses}
              />
              <StatCard
                label="Face reflections"
                value={summary.total_facial_analyses}
              />
              <StatCard
                label="Reminders on"
                value={summary.active_reminders}
                hint={
                  summary.unread_notifications > 0
                    ? `${summary.unread_notifications} unread`
                    : undefined
                }
              />
              <StatCard label="Goals" value={summary.active_goals} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
                  How your words leaned
                </h2>
                <SentimentBar summary={summary} />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
                  Your mood, day by day
                </h2>
                {trends && trends.points.length > 0 ? (
                  <>
                    <MoodSparkline points={trends.points} />
                    <p className="mt-2 text-sm text-slate-500">{momentumLabel}</p>
                  </>
                ) : (
                  <div className="text-sm text-slate-500 italic">
                    Your mood will show here after a few days.
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
                  Feelings that came up
                </h2>
                {emotions && <EmotionDistribution counts={emotions.by_emotion} />}
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
                  Where they came up
                </h2>
                {emotions && (
                  <ul className="text-sm space-y-1">
                    {Object.entries(emotions.by_source)
                      .sort((a, b) => b[1] - a[1])
                      .map(([src, n]) => (
                        <li
                          key={src}
                          className="flex items-center justify-between"
                        >
                          <span className="capitalize">{SOURCES[src] ?? src}</span>
                          <span className="text-slate-500">{n}</span>
                        </li>
                      ))}
                    {Object.keys(emotions.by_source).length === 0 && (
                      <li className="text-slate-500 italic">Nothing yet.</li>
                    )}
                  </ul>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
                What stands out
              </h2>
              {insights && insights.highlights.length > 0 ? (
                <ul className="text-sm space-y-2 list-disc pl-5">
                  {insights.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-sm text-slate-500 italic">
                  Try a check-in, journal entry or wellness exercise to see
                  patterns here.
                </div>
              )}
            </div>
          </details>
        </>
      )}
    </div>
  )
}
