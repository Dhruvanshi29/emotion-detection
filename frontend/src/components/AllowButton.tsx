import { useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useAction } from '../lib/useAction'

/** Turns on microphone or camera consent in place. The page follows the signed-in user. */
export default function AllowButton({ kind }: { kind: 'mic' | 'camera' }) {
  const { refreshMe } = useAuth()
  const { error, run } = useAction()
  const [busy, setBusy] = useState(false)

  async function allow() {
    setBusy(true)
    await run(async () => {
      await api.post('/consent', { kind, granted: true, source: 'settings' })
      await refreshMe()
    }, 'That choice could not be saved. Please try again.')
    setBusy(false)
  }

  return (
    <>
      <button type="button" disabled={busy} onClick={() => void allow()} className="rounded-md bg-indigo-600 text-white px-4 py-2 hover:bg-indigo-700 disabled:opacity-50">
        {busy ? 'Turning on…' : kind === 'mic' ? 'Allow microphone' : 'Allow camera'}
      </button>
      <p className="mt-3">You can turn this off at any time in Privacy &amp; safety.</p>
      {error && <p role="alert" className="mt-3 text-red-600">{error}</p>}
    </>
  )
}
