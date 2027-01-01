import { useSyncExternalStore } from 'react'
import { authorizedFetch } from './api'

type Notice = { text: string; undo?: () => void; failed?: boolean }
type Pending = { id: string; path: string; onDone: () => void }
type State = { notice: Notice | null; hidden: ReadonlySet<string> }

const SHOWN_MS = 8000

let state: State = { notice: null, hidden: new Set() }
let pending: Pending | null = null
let timer = 0
const listeners = new Set<() => void>()

function update(next: Partial<State>) {
  state = { ...state, ...next }
  listeners.forEach((listener) => listener())
}

function setHidden(id: string, hide: boolean) {
  const hidden = new Set(state.hidden)
  if (hide) hidden.add(id)
  else hidden.delete(id)
  update({ hidden })
}

function show(notice: Notice, then: () => void = dismissNotice) {
  window.clearTimeout(timer)
  update({ notice })
  timer = window.setTimeout(then, SHOWN_MS)
}

export function dismissNotice() {
  void finishDelete()
  window.clearTimeout(timer)
  update({ notice: null })
}

/** A short confirmation at the bottom of the screen. */
export function notify(text: string) {
  void finishDelete()
  show({ text })
}

/** Hide something now, and delete it for good once there was time to undo. */
export function deleteWithUndo(item: Pending & { text: string }) {
  void finishDelete()
  pending = item
  setHidden(item.id, true)
  show({
    text: item.text,
    undo: () => {
      pending = null
      setHidden(item.id, false)
      dismissNotice()
    },
  })
}

/** Send a waiting delete without waiting any longer. */
export async function finishDelete() {
  const item = pending
  if (!item) return
  pending = null
  // `keepalive` lets it finish even while the tab is closing.
  const gone = await authorizedFetch(item.path, { method: 'DELETE', keepalive: true }).then((r) => r.ok || r.status === 404, () => false)
  if (!gone) {
    setHidden(item.id, false)
    show({ text: 'That could not be deleted. Please try again.', failed: true })
  }
  item.onDone()
}

// Closing the tab or switching away must not quietly cancel a delete someone asked for.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && pending) dismissNotice()
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useNotice = () => useSyncExternalStore(subscribe, () => state.notice)
/** What is waiting to be deleted, so lists can leave it out. */
export const useHidden = () => useSyncExternalStore(subscribe, () => state.hidden)
