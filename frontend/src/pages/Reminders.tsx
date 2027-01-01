import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Skeleton } from '../components/Skeleton'
import { api, errorMessage } from '../lib/api'
import { deleteWithUndo, notify, useHidden } from '../lib/notice'
import { myTimeZone, nowIn, timeZones } from '../lib/timezone'
import { formatDateTime } from '../lib/format'
import { useAction } from '../lib/useAction'

type Reminder = {
  id: string
  title: string
  message: string | null
  kind: string
  recurrence: string
  weekdays: number[] | null
  time_of_day: string
  timezone: string
  start_date: string | null
  end_date: string | null
  is_active: boolean
  next_fire_at: string | null
  last_fired_at: string | null
  fire_count: number
  created_at: string
  updated_at: string
}

type ReminderList = { items: Reminder[]; total: number }

type Notification = {
  id: string
  reminder_id: string | null
  kind: string
  channel: string
  title: string
  body: string | null
  status: string
  scheduled_for: string
  delivered_at: string | null
  read_at: string | null
  created_at: string
}

type NotificationList = {
  items: Notification[]
  total: number
  unread: number
}

const KINDS = [
  { value: 'chat_checkin', label: 'Chat with Saaya' },
  { value: 'journal', label: 'Journal prompt' },
  { value: 'exercise', label: 'Wellness exercise' },
  { value: 'hydration', label: 'Hydration' },
  { value: 'custom', label: 'Custom' },
]

const RECURRENCES = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Specific weekdays' },
  { value: 'once', label: 'One-time' },
]

const WEEKDAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const WEEKDAY_FULL = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function fmtWhen(iso: string | null): string {
  return iso ? formatDateTime(iso) : '—'
}

export default function RemindersPage() {
  const dataQuery = useQuery({
    queryKey: ['reminders', 'overview'],
    queryFn: async () => {
      const [rl, nl] = await Promise.all([
        api.get<ReminderList>('/reminders'),
        api.get<NotificationList>('/notifications?limit=20'),
      ])
      return { reminders: rl.data.items, notifications: nl.data.items, unread: nl.data.unread }
    },
  })
  const hidden = useHidden()
  const reminders = (dataQuery.data?.reminders ?? []).filter((r) => !hidden.has(r.id))
  const notifs = dataQuery.data?.notifications ?? []
  const unread = dataQuery.data?.unread ?? 0
  const loading = dataQuery.isPending
  const qc = useQueryClient()
  const action = useAction()
  const error = action.error ?? (dataQuery.error ? errorMessage(dataQuery.error, 'Failed to load') : null)

  // Form state
  const [editing, setEditing] = useState<Reminder | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [kind, setKind] = useState('chat_checkin')
  const [recurrence, setRecurrence] = useState('daily')
  const [weekdays, setWeekdays] = useState<number[]>([0, 2, 4])
  const [timeOfDay, setTimeOfDay] = useState('09:00')
  const [tz, setTz] = useState(myTimeZone)
  const [startDate, setStartDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    // The unread dot in the header comes from its own query.
    void qc.invalidateQueries({ queryKey: ['notifications'] })
    await dataQuery.refetch()
  }

  const inThePast = recurrence === 'once' && !!startDate && !!timeOfDay && `${startDate}T${timeOfDay}` <= nowIn(tz)
  const canSubmit =
    !!title.trim() && !!timeOfDay && !inThePast &&
    (recurrence !== 'weekly' || weekdays.length > 0) &&
    (recurrence !== 'once' || !!startDate)

  function startEdit(r: Reminder) {
    setEditing(r)
    setTitle(r.title)
    setMessage(r.message ?? '')
    setKind(r.kind)
    setRecurrence(r.recurrence)
    setWeekdays(r.weekdays ?? [0, 2, 4])
    setTimeOfDay(r.time_of_day)
    setTz(r.timezone)
    setStartDate(r.start_date ?? '')
    setFormError(null)
    titleRef.current?.focus()
  }

  function resetForm() {
    setEditing(null)
    setTitle('')
    setMessage('')
    setStartDate('')
    setFormError(null)
  }

  async function submit() {
    setBusy(true)
    setFormError(null)
    try {
      const body = {
        title: title.trim(),
        message: message.trim() || null,
        kind,
        recurrence,
        time_of_day: timeOfDay,
        timezone: tz,
        weekdays: recurrence === 'weekly' ? weekdays : null,
        start_date: recurrence === 'once' ? startDate : null,
      }
      if (editing) await api.patch(`/reminders/${editing.id}`, body)
      else await api.post('/reminders', body)
      notify(editing ? 'Reminder changed.' : 'Reminder added.')
      resetForm()
      await load()
    } catch (e) {
      setFormError(errorMessage(e, 'That reminder could not be saved.'))
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(r: Reminder) {
    await action.run(() => api.patch(`/reminders/${r.id}`, { is_active: !r.is_active }), 'That reminder could not be changed.')
    await load()
  }

  function removeReminder(r: Reminder) {
    if (editing?.id === r.id) resetForm()
    deleteWithUndo({ id: r.id, path: `/reminders/${r.id}`, text: `“${r.title}” deleted.`, onDone: () => void qc.invalidateQueries({ queryKey: ['reminders'] }) })
  }

  async function markRead(n: Notification) {
    await action.run(() => api.post(`/notifications/${n.id}/read`), 'That notification could not be marked as read.')
    await load()
  }

  function toggleWeekday(d: number) {
    setWeekdays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()
    )
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold mb-1">Gentle reminders</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
        Gentle nudges to check in, write, or try a wellness exercise.
        You can pause any reminder at any time.
      </p>

      {error && (
        <div className="mb-4 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 p-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[1fr_360px] gap-6">
        <section>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 mb-6">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
              {editing ? 'Edit reminder' : 'New reminder'}
            </h2>
            <div className="space-y-3">
              <input
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                ref={titleRef}
                aria-label="Title"
                maxLength={120}
                placeholder="Title (e.g. Evening reflection)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <textarea
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                aria-label="Message"
                maxLength={2000}
                placeholder="Optional message"
                rows={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="reminders-kind" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Kind</label>
                  <select
                    id="reminders-kind"
                    className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                  >
                    {KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="reminders-recurrence" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Recurrence
                  </label>
                  <select
                    id="reminders-recurrence"
                    className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value)}
                  >
                    {RECURRENCES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {recurrence === 'weekly' && (
                <div>
                  <span id="reminders-weekdays" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Weekdays
                  </span>
                  <div role="group" aria-labelledby="reminders-weekdays" className="mt-1 flex flex-wrap gap-1">
                    {WEEKDAY_LABELS.map((lbl, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => toggleWeekday(i)}
                        aria-label={WEEKDAY_FULL[i]}
                        aria-pressed={weekdays.includes(i)}
                        className={
                          'size-11 rounded-full text-sm leading-tight border ' +
                          (weekdays.includes(i)
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700')
                        }
                      >
                        {lbl}
                        {weekdays.includes(i) && <span aria-hidden="true" className="block text-xs leading-none">✓</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {recurrence === 'once' && (
                <div>
                  <label htmlFor="reminders-date" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Date
                  </label>
                  <input
                    id="reminders-date"
                    type="date"
                    min={nowIn(tz).slice(0, 10)}
                    className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="reminders-time" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Time</label>
                  <input
                    id="reminders-time"
                    type="time"
                    className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                    value={timeOfDay}
                    onChange={(e) => setTimeOfDay(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="reminders-timezone" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Time zone
                  </label>
                  <select
                    id="reminders-timezone"
                    className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                    value={tz}
                    onChange={(e) => setTz(e.target.value)}
                  >
                    {timeZones(tz).map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {inThePast && <p role="alert" className="text-sm text-rose-600">That time has passed. Please pick a later one.</p>}
              {formError && <p role="alert" className="text-sm text-rose-600">{formError}</p>}
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy || !canSubmit}
                  onClick={() => void submit()}
                  className="rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm px-4 py-2"
                >
                  {busy ? 'Saving…' : editing ? 'Save changes' : 'Add reminder'}
                </button>
                {editing && (
                  <button type="button" onClick={resetForm} className="rounded-md border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>

          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
            Your reminders ({reminders.length})
          </h2>
          {loading ? (
            <Skeleton />
          ) : reminders.length === 0 ? (
            <div className="text-sm text-slate-500 italic">
              No reminders yet. Create one above to start building a routine.
            </div>
          ) : (
            <ul className="space-y-2">
              {reminders.map((r) => (
                <li
                  key={r.id}
                  className={
                    'rounded-lg border p-3 flex items-start justify-between gap-3 ' +
                    (r.is_active
                      ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50')
                  }
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{r.title}</div>
                    {r.message && (
                      <div className="text-xs text-slate-500 truncate">
                        {r.message}
                      </div>
                    )}
                    <div className="text-xs text-slate-500 mt-1">
                      {!r.is_active && 'Paused · '}
                      {r.recurrence === 'weekly'
                        ? (r.weekdays ?? [])
                            .map((d) => WEEKDAY_FULL[d])
                            .join(', ')
                        : r.recurrence === 'once'
                          ? `Once on ${r.start_date ?? '—'}`
                          : 'Every day'}{' '}
                      · {r.time_of_day} {r.timezone}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Next: {fmtWhen(r.next_fire_at)} · fired {r.fire_count}×
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 items-end">
                    <button
                      onClick={() => void toggleActive(r)}
                      className="text-sm rounded-full border border-slate-300 dark:border-slate-700 px-4 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {r.is_active ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      onClick={() => startEdit(r)}
                      aria-label={`Edit ${r.title}`}
                      className="text-sm rounded-full border border-slate-300 dark:border-slate-700 px-4 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => removeReminder(r)}
                      className="text-sm rounded-full border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 px-4 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Notifications
            </h2>
            {unread > 0 && (
              <span className="text-xs uppercase rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200 px-2 py-0.5">
                {unread} unread
              </span>
            )}
          </div>
          {notifs.length === 0 ? (
            <div className="text-sm text-slate-500 italic">Nothing yet.</div>
          ) : (
            <ul className="space-y-2">
              {notifs.map((n) => (
                <li
                  key={n.id}
                  className={
                    'rounded-lg border p-3 ' +
                    (n.read_at
                      ? 'border-slate-200 dark:border-slate-800'
                      : 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20')
                  }
                >
                  <div className="font-medium text-sm">{n.title}</div>
                  {n.body && (
                    <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {n.body}
                    </div>
                  )}
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xs text-slate-500">
                      {fmtWhen(n.scheduled_for)}
                    </span>
                    {!n.read_at && (
                      <button
                        onClick={() => void markRead(n)}
                        className="text-xs uppercase text-indigo-600 hover:underline"
                      >
                        mark read
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  )
}
