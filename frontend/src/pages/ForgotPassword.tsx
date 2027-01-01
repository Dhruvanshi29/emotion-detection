import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useAction } from '../lib/useAction'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const { error, run } = useAction()
  return <div className="mx-auto max-w-md px-4 py-12"><h1 className="text-2xl font-semibold mb-2">Let’s help you back in</h1><p className="text-sm text-slate-600 mb-6">Enter your email and we’ll send a private reset link if an account exists.</p>{sent ? <div className="rounded-lg bg-indigo-50 p-4 text-sm">Check your inbox when you are ready. <Link className="text-indigo-700 underline" to="/login">Return to sign in</Link></div> : <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setSent(await run(() => api.post('/auth/password/forgot', { email }), 'We could not send that just now. Please try again.')); setBusy(false) }}><label className="block text-sm">Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2" /></label>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<button disabled={busy} className="w-full rounded-md bg-indigo-600 text-white py-2 disabled:opacity-50">{busy ? 'Sending…' : 'Send reset link'}</button></form>}</div>
}
