import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { authorizedFetch, getAccessToken } from './api'
import { readEvents } from './sse'

/** What each server hint makes out of date. */
const STALE: Record<string, QueryKey[]> = {
  emotion: [['dashboard'], ['emotion'], ['wellness']],
  journal: [['journal'], ['dashboard']],
  chat: [['conversations'], ['conversation'], ['dashboard']],
  notification: [['notifications'], ['reminders'], ['dashboard']],
}

const MAX_RETRY_MS = 30_000

/** Keep one live connection open while signed in. Returns whether it is up. */
export function useRealtime(userId: string | undefined): boolean {
  const qc = useQueryClient()
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!userId) return
    const abort = new AbortController()
    let wake: () => void = () => {}
    const online = () => wake()
    window.addEventListener('online', online)

    void (async () => {
      let retry = 1000
      let missed = false
      while (!abort.signal.aborted) {
        try {
          const response = await authorizedFetch('/realtime/events', { signal: abort.signal })
          if (response.status === 401 && !getAccessToken()) return // Signed out.
          if (response.ok) {
            for await (const { event } of readEvents(response)) {
              if (event === 'ready') {
                setConnected(true)
                retry = 1000
                // Anything may have happened while the connection was down.
                if (missed) void qc.invalidateQueries()
                missed = false
              }
              for (const queryKey of STALE[event] ?? []) void qc.invalidateQueries({ queryKey })
            }
          }
        } catch {
          // Network trouble or abort: fall through to the retry below.
        }
        if (abort.signal.aborted) return
        setConnected(false)
        missed = true
        await new Promise<void>((resolve) => {
          wake = resolve
          window.setTimeout(resolve, retry)
        })
        retry = Math.min(retry * 2, MAX_RETRY_MS)
      }
    })()

    return () => {
      abort.abort()
      wake()
      window.removeEventListener('online', online)
      setConnected(false)
    }
  }, [userId, qc])

  return connected
}
