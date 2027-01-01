import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Skeleton } from '../components/Skeleton'
import { api, errorMessage } from '../lib/api'
import { deleteWithUndo, notify, useHidden } from '../lib/notice'
import { useAction } from '../lib/useAction'

type Memory = {
  id: string
  kind: string
  title: string
  content: string
  source: string
  source_ref_id: string | null
  tags: string[] | null
  importance: number
  pinned: boolean
  is_active: boolean
  embedding_model: string | null
  created_at: string
  updated_at: string
}

type MemoryList = { items: Memory[]; total: number }

type Hit = { memory: Memory; score: number; reasons: string[] }

type Candidate = {
  kind: string
  title: string
  content: string
  confidence: number
}

const KINDS = [
  { value: 'preference', label: 'Preference' },
  { value: 'fact', label: 'Fact' },
  { value: 'goal', label: 'Goal' },
  { value: 'theme', label: 'Theme' },
  { value: 'custom', label: 'Custom' },
]

const KIND_COLORS: Record<string, string> = {
  preference: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  fact: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  goal: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200',
  theme: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-200',
  custom: 'bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-200',
}

export default function MemoryPage() {
  const memoryQuery = useQuery({
    queryKey: ['memory', 'list'],
    queryFn: async () => {
      const r = await api.get<MemoryList>('/memory')
      return r.data.items
    },
  })
  const qc = useQueryClient()
  const hidden = useHidden()
  const memories = (memoryQuery.data ?? []).filter((m) => !hidden.has(m.id))
  const loading = memoryQuery.isPending
  const action = useAction()
  const error = action.error ?? (memoryQuery.error ? errorMessage(memoryQuery.error, 'Failed to load') : null)

  // Create form
  const [editing, setEditing] = useState<Memory | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [kind, setKind] = useState('custom')
  const [pinned, setPinned] = useState(false)
  const [busy, setBusy] = useState(false)

  // Search
  const [query, setQuery] = useState('')
  const [found, setHits] = useState<Hit[] | null>(null)
  const hits = found && found.filter((h) => !hidden.has(h.memory.id))
  const [searching, setSearching] = useState(false)

  // Extract
  const [extractText, setExtractText] = useState('')
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [extracting, setExtracting] = useState(false)

  async function load() {
    await memoryQuery.refetch()
  }

  function startEdit(m: Memory) {
    setEditing(m)
    setTitle(m.title)
    setContent(m.content)
    setKind(m.kind)
    setPinned(m.pinned)
    titleRef.current?.focus()
  }

  function resetForm() {
    setEditing(null)
    setTitle('')
    setContent('')
    setKind('custom')
    setPinned(false)
  }

  async function submit() {
    if (!title.trim() || !content.trim()) return
    setBusy(true)
    await action.run(async () => {
      const body = { kind, title: title.trim(), content: content.trim(), pinned }
      if (editing) await api.patch(`/memory/${editing.id}`, body)
      else await api.post('/memory', body)
      notify(editing ? 'Memory changed.' : 'Memory saved.')
      resetForm()
      await load()
    }, 'That memory could not be saved.')
    setBusy(false)
  }

  async function togglePin(m: Memory) {
    await action.run(() => api.patch(`/memory/${m.id}`, { pinned: !m.pinned }), 'That memory could not be changed.')
    await load()
  }

  function removeMemory(m: Memory) {
    if (editing?.id === m.id) resetForm()
    deleteWithUndo({ id: m.id, path: `/memory/${m.id}`, text: `“${m.title}” deleted.`, onDone: () => void qc.invalidateQueries({ queryKey: ['memory'] }) })
  }

  async function deleteAll() {
    if (
      !window.confirm(
        'Permanently delete ALL your saved memories? This cannot be undone.',
      )
    )
      return
    if (await action.run(() => api.delete('/memory'), 'Your memories could not be deleted.')) setHits(null)
    await load()
  }

  async function runSearch() {
    if (!query.trim()) return
    setSearching(true)
    await action.run(async () => {
      const r = await api.post<{ hits: Hit[] }>('/memory/search', {
        query: query.trim(),
        k: 5,
      })
      setHits(r.data.hits)
    }, 'The search did not work. Please try again.')
    setSearching(false)
  }

  async function runExtract() {
    if (!extractText.trim()) return
    setExtracting(true)
    await action.run(async () => {
      const r = await api.post<{ candidates: Candidate[] }>('/memory/extract', {
        text: extractText.trim(),
        source: 'chat',
      })
      setCandidates(r.data.candidates)
    }, 'That text could not be read. Please try again.')
    setExtracting(false)
  }

  async function saveCandidate(c: Candidate) {
    const saved = await action.run(() => api.post('/memory', {
      kind: c.kind,
      title: c.title,
      content: c.content,
      source: 'auto',
      importance: c.confidence,
    }), 'That memory could not be saved.')
    if (saved) {
      setCandidates((prev) => prev && prev.filter((x) => x !== c))
      notify('Memory saved.')
    }
    await load()
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold mb-1">What Saaya remembers</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
        Notes Saaya keeps about you. You are always in control —
        pin what matters, edit anything, or wipe it all.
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
              {editing ? 'Edit memory' : 'Add memory'}
            </h2>
            <div className="space-y-3">
              <div>
                <label htmlFor="memory-title" className="mb-1 block text-sm">Title</label>
                <input
                  id="memory-title"
                  maxLength={160}
                  ref={titleRef}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  placeholder="Evening walks help"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="memory-content" className="mb-1 block text-sm">What to remember</label>
                <textarea
                  id="memory-content"
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  rows={3}
                  placeholder="A short walk after dinner helps me sleep."
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="memory-kind" className="mb-1 block text-sm">Kind</label>
                  <select
                    id="memory-kind"
                    className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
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
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                  />
                  Keep at the top
                </label>
                {editing && (
                  <button type="button" onClick={resetForm} className="ml-auto rounded-md border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">
                    Cancel
                  </button>
                )}
                <button
                  onClick={() => void submit()}
                  disabled={busy || !title.trim() || !content.trim()}
                  className={`${editing ? '' : 'ml-auto'} rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm px-4 py-2`}
                >
                  {busy ? 'Saving…' : editing ? 'Save changes' : 'Add memory'}
                </button>
              </div>
            </div>
          </div>

          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
            Saved memories ({memories.length})
          </h2>
          {loading ? (
            <Skeleton />
          ) : memories.length === 0 ? (
            <div className="text-sm text-slate-500 italic">
              Nothing here yet. Add a memory or find some in your own text.
            </div>
          ) : (
            <ul className="space-y-2">
              {memories.map((m) => (
                <li
                  key={m.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs uppercase rounded-full px-2 py-0.5 ${KIND_COLORS[m.kind] ?? ''}`}
                        >
                          {m.kind}
                        </span>
                        {m.pinned && (
                          <span className="text-xs uppercase rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200 px-2 py-0.5">
                            pinned
                          </span>
                        )}
                      </div>
                      <div className="font-medium mt-1">{m.title}</div>
                      <div className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                        {m.content}
                      </div>
                      {m.tags && m.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {m.tags.map((t) => (
                            <span
                              key={t}
                              className="text-xs rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 items-end">
                      <button
                        onClick={() => void togglePin(m)}
                        className="text-sm rounded-full border border-slate-300 dark:border-slate-700 px-4 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {m.pinned ? 'Unpin' : 'Pin'}
                      </button>
                      <button
                        onClick={() => startEdit(m)}
                        aria-label={`Edit ${m.title}`}
                        className="text-sm rounded-full border border-slate-300 dark:border-slate-700 px-4 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => removeMemory(m)}
                        className="text-sm rounded-full border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 px-4 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
              Search
            </h2>
            <div className="flex gap-2">
              <input
                className="min-w-0 flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                aria-label="Search your memories"
                placeholder="What are you looking for?"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
              />
              <button
                onClick={() => void runSearch()}
                disabled={searching || !query.trim()}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {searching ? 'Searching…' : 'Search'}
              </button>
            </div>
            {hits && (
              <div className="mt-3">
                {hits.length === 0 ? (
                  <div className="text-xs text-slate-500 italic">
                    No matches.
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {hits.map((h) => (
                      <li
                        key={h.memory.id}
                        className="rounded-md border border-slate-200 dark:border-slate-800 p-2"
                      >
                        <div className="text-sm font-medium">{h.memory.title}</div>
                        <div className="text-xs text-slate-500 line-clamp-2">
                          {h.memory.content}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3">
              Find memories in text
            </h2>
            <textarea
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
              rows={4}
              aria-label="Text to look through"
              placeholder="Paste part of a chat or journal entry…"
              value={extractText}
              onChange={(e) => setExtractText(e.target.value)}
            />
            <button
              onClick={() => void runExtract()}
              disabled={extracting || !extractText.trim()}
              className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {extracting ? 'Reading…' : 'Suggest memories'}
            </button>
            {candidates && (
              <div className="mt-3">
                {candidates.length === 0 ? (
                  <div className="text-xs text-slate-500 italic">
                    Nothing to remember was found in that text.
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {candidates.map((c, i) => (
                      <li
                        key={i}
                        className="rounded-md border border-slate-200 dark:border-slate-800 p-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs uppercase rounded-full px-2 py-0.5 ${KIND_COLORS[c.kind] ?? ''}`}
                          >
                            {c.kind}
                          </span>
                        </div>
                        <div className="text-sm font-medium mt-1">{c.title}</div>
                        <div className="text-xs text-slate-500">{c.content}</div>
                        <button
                          onClick={() => void saveCandidate(c)}
                          className="mt-1 text-xs uppercase text-indigo-600 hover:underline"
                        >
                          save
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {memories.length > 0 && (
        <section className="mt-10 border-t border-slate-200 pt-6 dark:border-slate-800">
          <h2 className="font-medium">Start over</h2>
          <p className="mt-1 mb-3 text-sm text-slate-600 dark:text-slate-400">This removes every memory for good. Your chats and journal stay.</p>
          <button
            type="button"
            onClick={() => void deleteAll()}
            className="rounded-md border border-rose-300 px-4 py-2 text-sm text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/30"
          >
            Delete all memories
          </button>
        </section>
      )}
    </div>
  )
}
