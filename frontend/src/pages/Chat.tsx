import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect, useRef, useState } from 'react'
import { HelpCard } from '../components/HelpLines'
import { useSearchParams } from 'react-router-dom'
import { Skeleton } from '../components/Skeleton'
import { api, authorizedFetch, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useDraft, writeDraft } from '../lib/draft'
import { EMOTION_EMOJI } from '../lib/emotions'
import { readEvents } from '../lib/sse'

type Msg = {
  id?: string
  role: 'user' | 'assistant' | 'system'
  content: string
  risk_level?: string | null
}

type ChatResp = {
  conversation_id: string
  user_message_id: string
  assistant_message_id: string
  text: string
  risk_level: string
  provider?: string | null
  model?: string | null
}

type Conversation = {
  id: string
  title: string | null
  archived: boolean
  updated_at: string
}

type ChatEmotion = { source_ref_id: string | null; dominant_emotion: string }

/** A turn being sent, and which conversation it was typed into. */
type Pending = { slot: string; content: string; reply: string; before: number }

type ConversationDetail = Conversation & { messages: Msg[] }

const WELCOME: Msg = {
  role: 'assistant',
  content:
    "Hi. I’m here with you, and there’s no rush. You can share a feeling, a thought, or simply say you’re not sure where to begin.",
}

/** "Today", "Yesterday", "Last 7 days", then months. */
function dayGroup(iso: string): string {
  const then = new Date(iso)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return 'Last 7 days'
  return then.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

const STARTERS = ['I feel overwhelmed', 'Something is on my mind', 'Help me slow down', 'I do not know where to start']

export default function ChatPage() {
  const qc = useQueryClient()
  const { user } = useAuth()
  // In the address, so reload, Back and bookmarks return to the same conversation.
  const [params, setParams] = useSearchParams()
  const activeId = params.get('c')
  const [draft, setDraft] = useState(0)
  const [input, setInput] = useDraft(`${user?.id}:chat:${activeId ?? 'new'}`, '')
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [spoken, setSpoken] = useState('')
  const [listOpen, setListOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Names what is on screen, so a reply can tell whether it still belongs there.
  const slot = activeId ?? `draft-${draft}`
  const slotRef = useRef(slot)
  useEffect(() => {
    slotRef.current = slot
  }, [slot])

  const convs = useQuery({
    queryKey: ['conversations'],
    queryFn: async () => (await api.get<Conversation[]>('/chat/conversations?include_archived=true')).data,
  })

  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const archivedCount = convs.data?.filter((c) => c.archived).length ?? 0
  const needle = search.trim().toLowerCase()
  const listed = (convs.data ?? []).filter((c) => c.archived === showArchived && (c.title ?? 'Untitled').toLowerCase().includes(needle))
  const isArchived = convs.data?.find((c) => c.id === activeId)?.archived ?? false

  const loadConversation = async (id: string) =>
    (await api.get<ConversationDetail>(`/chat/conversations/${id}`)).data

  const active = useQuery({
    queryKey: ['conversation', activeId],
    enabled: !!activeId,
    queryFn: () => loadConversation(activeId!),
  })

  // Each message's feeling is worked out just after it is sent; the live
  // connection refreshes this the moment it is ready.
  const emotions = useQuery({
    queryKey: ['emotion', 'chat-messages'],
    queryFn: async () => (await api.get<ChatEmotion[]>('/emotion/events?source=chat&limit=200')).data,
  })
  const emotionOf = new Map(emotions.data?.map((e) => [e.source_ref_id, e.dominant_emotion]))

  const stored: Msg[] = activeId ? active.data?.messages ?? [] : [WELCOME]
  // The saved turn can arrive over the live connection before the reply has
  // finished appearing; never show both copies.
  const sending = pending?.slot === slot && stored.length <= pending.before ? pending : null
  const messages: Msg[] = [
    ...stored,
    ...(sending ? [{ role: 'user' as const, content: sending.content }] : []),
    ...(sending?.reply ? [{ role: 'assistant' as const, content: sending.reply }] : []),
  ]

  // One card, at the most recent message that signals danger, rather than one for each.
  const helpAt = messages.findLastIndex((m) => m.risk_level === 'high')

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight })
  }, [slot, messages.length, sending?.reply])

  // Long enough to be picked up, then gone, so nobody meets the same reply twice while reading the page.
  useEffect(() => {
    if (!spoken) return
    const timer = window.setTimeout(() => setSpoken(''), 5_000)
    return () => window.clearTimeout(timer)
  }, [spoken])

  const send = useMutation({
    mutationFn: async ({ content }: { content: string; slot: string }) => {
      const response = await authorizedFetch('/chat/message/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation_id: activeId ?? undefined, content, max_tokens: 1024 }),
      })
      if (!response.ok) {
        const detail = (await response.json().catch(() => null))?.detail
        throw new Error(typeof detail === 'string' ? detail : 'Saaya could not answer just now.')
      }
      for await (const { event, data } of readEvents(response)) {
        if (event === 'delta') setPending((p) => p && { ...p, reply: p.reply + data })
        if (event === 'done') return JSON.parse(data) as ChatResp
        if (event === 'error') throw new Error('Saaya could not answer just now.')
      }
      throw new Error('The reply was cut short.')
    },
    onSuccess: async (data, sent) => {
      const id = data.conversation_id
      if (slotRef.current === sent.slot) setSpoken(`Saaya: ${data.text}${data.risk_level === 'high' ? ' Numbers you can call right now are in the conversation.' : ''}`)
      await qc.fetchQuery({ queryKey: ['conversation', id], queryFn: () => loadConversation(id), staleTime: 0 }).catch(() => {})
      // Follow the new conversation only if they are still looking at it.
      if (slotRef.current === sent.slot) setParams({ c: id }, { replace: true })
      setPending(null)
    },
    onError: (e, sent) => {
      setPending(null)
      setSpoken('')
      // `fetch` reports a lost connection as a bare TypeError.
      setError(e instanceof TypeError ? 'Could not reach Saaya. Your message is still here to send again.' : e.message)
      if (slotRef.current === sent.slot) setInput(input || sent.content)
      else writeDraft(`${user?.id}:chat:${sent.slot.startsWith('draft-') ? 'new' : sent.slot}`, sent.content)
      if (activeId) void qc.invalidateQueries({ queryKey: ['conversation', activeId] })
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['conversations'] }),
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const content = input.trim()
    if (!content || send.isPending) return
    setInput(null)
    setError(null)
    setSpoken('Saaya is thinking…')
    setPending({ slot, content, reply: '', before: stored.length })
    send.mutate({ content, slot })
  }

  function open(id: string | null, replace = false) {
    setParams(id ? { c: id } : {}, { replace })
    if (!id) setDraft((n) => n + 1)
    setError(null)
    setSpoken('')
    setListOpen(false)
  }

  async function change(action: () => Promise<unknown>, failure: string) {
    try {
      await action()
      open(null, true) // Back must not lead to a conversation that is gone.
    } catch (e) {
      setError(errorMessage(e, failure))
    }
    await qc.invalidateQueries({ queryKey: ['conversations'] })
  }

  function archiveActive() {
    void change(() => api.patch(`/chat/conversations/${activeId}`, { archived: true }), 'This conversation could not be archived.')
  }

  async function restoreActive() {
    try {
      await api.patch(`/chat/conversations/${activeId}`, { archived: false })
      setShowArchived(false)
    } catch (e) {
      setError(errorMessage(e, 'This conversation could not be restored.'))
    }
    await qc.invalidateQueries({ queryKey: ['conversations'] })
  }

  function deleteActive() {
    if (!confirm('Delete this conversation permanently?')) return
    void change(() => api.delete(`/chat/conversations/${activeId}`), 'This conversation could not be deleted.')
  }

  return (
    <div className="writing-panel mx-auto max-w-6xl h-[calc(100vh-132px)] max-[820px]:h-[calc(100dvh-190px)] min-h-[420px] flex sm:gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 overflow-hidden">
      {/* Sidebar */}
      <aside className={`${listOpen ? 'flex w-full' : 'hidden'} sm:flex sm:w-60 shrink-0 py-4 flex-col sm:border-r border-slate-200 dark:border-slate-800 px-3`}>
        <button
          onClick={() => open(null)}
          className="w-full rounded-md bg-indigo-600 text-white py-2 mb-3 hover:bg-indigo-700"
        >
          + A fresh conversation
        </button>
        {!!convs.data?.length && (
          <input
            type="search"
            aria-label="Search conversations by title"
            placeholder="Search by title"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="mb-3 w-full rounded-md border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
          />
        )}
        <div className="flex-1 overflow-y-auto space-y-1 text-sm">
          {convs.isError && <div className="text-red-600 px-2 py-3">Your conversations could not be loaded.</div>}
          {convs.isSuccess && listed.length === 0 && (
            <div className="text-slate-500 italic px-2 py-3">
              {needle ? 'No title matches that.' : showArchived ? 'Nothing is archived.' : 'Your conversations will rest here.'}
            </div>
          )}
          {listed.map((c, i) => (
            <Fragment key={c.id}>
              {(i === 0 || dayGroup(listed[i - 1].updated_at) !== dayGroup(c.updated_at)) && (
                <h2 className="px-2 pt-3 text-xs font-semibold text-slate-500">{dayGroup(c.updated_at)}</h2>
              )}
              <button
                onClick={() => open(c.id)}
                className={
                  'w-full text-left rounded-md px-2 py-1.5 truncate ' +
                  (activeId === c.id
                    ? 'bg-slate-200 dark:bg-slate-800'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800')
                }
                title={c.title ?? 'Untitled'}
              >
                {c.title ?? 'Untitled'}
              </button>
            </Fragment>
          ))}
        </div>
        {(archivedCount > 0 || showArchived) && (
          <button type="button" onClick={() => setShowArchived((on) => !on)} className="mt-2 rounded-md px-2 text-left text-sm underline">
            {showArchived ? '← Back to conversations' : `Archived (${archivedCount})`}
          </button>
        )}
      </aside>

      {/* Main */}
      <section className={`${listOpen ? 'hidden sm:flex' : 'flex'} flex-1 flex-col min-w-0`}>
        <h1 className="sr-only">Chat with Saaya</h1>
        <div className={`${activeId ? 'flex' : 'flex sm:hidden'} items-center gap-2 border-b border-slate-200 px-2 dark:border-slate-800`}>
          <button type="button" onClick={() => setListOpen(true)} className="sm:hidden px-1 py-2.5 text-sm">
            ☰ Conversations
          </button>
          {activeId && (
            <>
              <button type="button" popoverTarget="chat-options" aria-label="Conversation options" className="ml-auto min-w-11 py-2 text-xl">⋯</button>
              <div id="chat-options" popover="auto" className="options-menu">
                {isArchived
                  ? <button type="button" popoverTarget="chat-options" onClick={() => void restoreActive()}>Restore conversation</button>
                  : <button type="button" popoverTarget="chat-options" onClick={archiveActive}>Archive conversation</button>}
                <button type="button" popoverTarget="chat-options" onClick={deleteActive} className="text-rose-700 dark:text-rose-300">Delete conversation</button>
              </div>
            </>
          )}
        </div>
        <div
          ref={boxRef}
          className="flex-1 overflow-y-auto py-4 space-y-3 px-2"
        >
          {messages.map((m, i) => (
            <Fragment key={m.id ?? i}>
              <div
                className={
                  m.role === 'user' ? 'flex justify-end' : 'flex justify-start'
                }
              >
                <div
                  className={
                    'max-w-[80%] rounded-2xl px-4 py-2 whitespace-pre-wrap ' +
                    (m.role === 'user'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100')
                  }
                >
                  <span className="sr-only">{m.role === 'user' ? 'You: ' : 'Saaya: '}</span>
                  {m.content}
                  {m.role === 'user' && m.id && EMOTION_EMOJI[emotionOf.get(m.id) ?? ''] && (
                    <div className="mt-1 text-xs capitalize text-white/80">
                      <span aria-hidden="true">{EMOTION_EMOJI[emotionOf.get(m.id)!]}</span> {emotionOf.get(m.id)}
                    </div>
                  )}
                </div>
              </div>
              {i === helpAt && <HelpCard />}
            </Fragment>
          ))}
          {active.isPending && activeId && <Skeleton />}
          {active.isError && <div className="text-sm text-red-600 px-2">This conversation could not be loaded.</div>}
          {sending && !sending.reply && (
            <div className="text-sm text-slate-500 italic px-2">Thinking…</div>
          )}
        </div>
        {/* Reads each reply once, when it is whole. The list itself would repeat it, and read old chats aloud. */}
        <p role="status" className="sr-only">{spoken}</p>
        {error && (
          <div role="alert" className="mx-2 rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
            {error}
          </div>
        )}
        {!activeId && !sending && !input && (
          <div role="group" aria-label="Ways to begin" className="flex flex-wrap gap-2 px-2">
            {STARTERS.map((text) => (
              <button
                key={text}
                type="button"
                onClick={() => {
                  setInput(text)
                  inputRef.current?.focus()
                }}
                className="rounded-full border border-slate-300 bg-white px-4 text-sm hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
              >
                {text}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={submit} className="py-3 flex flex-wrap justify-end gap-2 px-2">
          <input
            ref={inputRef}
            aria-label="Your message"
            maxLength={8000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Share as much or as little as you like…"
            className="min-w-0 basis-48 flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          />
          <button
            type="submit"
            disabled={send.isPending || !input.trim()}
            className="rounded-md bg-indigo-600 text-white px-4 py-2 hover:bg-indigo-700 disabled:opacity-50"
          >
            {send.isPending ? 'Sending…' : 'Send'}
          </button>
        </form>
        <p className="text-xs text-slate-500 pb-3 text-center px-2">
          This is not medical or crisis care. If you are in immediate danger,
          contact local emergency services.
        </p>
      </section>
    </div>
  )
}
