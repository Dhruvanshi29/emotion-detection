import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useDraft } from '../lib/draft'
import { useAction } from '../lib/useAction'

const GOALS = [
  ['reduce_stress', 'Feel less overwhelmed'],
  ['manage_anxiety', 'Manage anxious moments'],
  ['lift_mood', 'Support my mood'],
  ['sleep_better', 'Sleep more peacefully'],
  ['general_wellbeing', 'Understand myself better'],
] as const

export default function OnboardingPage() {
  const { user, refreshMe } = useAuth()
  const navigate = useNavigate()
  // Kept in this tab, so a refresh carries on where it was.
  const [saved, setSaved] = useDraft(`${user?.id}:onboarding`, { step: 0, goals: [] as string[], mic: false, camera: false, memory: false })
  const { step, goals, mic, camera, memory } = saved
  const [busy, setBusy] = useState(false)
  const { error, run } = useAction()

  // Start each step at its heading. Focus used to stay on the button, which had
  // turned into "Finish", past the privacy choices.
  const heading = useRef<HTMLHeadingElement>(null)
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    heading.current?.focus()
  }, [step])

  /** Skipping saves what was chosen so far, so anything not ticked stays off. */
  async function finish() {
    setBusy(true)
    const done = await run(async () => {
      await api.patch('/users/me', {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        age_confirmed: true,
        memory_enabled: memory,
        mic_consent: mic,
        camera_consent: camera,
      })
      await Promise.all(goals.map((kind) => api.post('/wellness/goals', { kind }).catch(() => undefined)))
      await refreshMe()
    }, 'Your choices could not be saved. Please try again.')
    setBusy(false)
    if (!done) return
    setSaved(null)
    navigate('/dashboard', { replace: true })
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold">Shape Saaya around you</h1>
        <p className="text-slate-600 dark:text-slate-400 mt-2">Nothing here is permanent. You can change every choice later.</p>
      </div>
      {step === 0 ? (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">What would feel supportive?</h2>
          <p className="text-sm text-slate-500 mt-1 mb-5">Choose any that resonate—or choose none.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {GOALS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={goals.includes(value)} onClick={() => setSaved({ ...saved, goals: goals.includes(value) ? goals.filter((item) => item !== value) : [...goals, value] })} className={`flex items-center justify-between gap-3 text-left rounded-lg border p-4 ${goals.includes(value) ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/30' : 'border-slate-200 dark:border-slate-700'}`}>
                <span className="text-sm font-medium">{label}</span>
                {goals.includes(value) && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">You stay in control</h2>
          <p className="text-sm text-slate-500">These optional permissions are off unless you choose them.</p>
          <label className="flex items-start gap-3 rounded-lg bg-slate-50 dark:bg-slate-800 p-4"><input type="checkbox" checked={memory} onChange={(e) => setSaved({ ...saved, memory: e.target.checked })} /><span><strong className="block text-sm">Helpful memory</strong><small className="text-slate-500">Remember details you intentionally share so conversations feel connected.</small></span></label>
          <label className="flex items-start gap-3 rounded-lg bg-slate-50 dark:bg-slate-800 p-4"><input type="checkbox" checked={mic} onChange={(e) => setSaved({ ...saved, mic: e.target.checked })} /><span><strong className="block text-sm">Voice reflections</strong><small className="text-slate-500">Allow microphone access only when you start a voice reflection.</small></span></label>
          <label className="flex items-start gap-3 rounded-lg bg-slate-50 dark:bg-slate-800 p-4"><input type="checkbox" checked={camera} onChange={(e) => setSaved({ ...saved, camera: e.target.checked })} /><span><strong className="block text-sm">Face reflections</strong><small className="text-slate-500">Your expression is read live in your browser; video is never uploaded.</small></span></label>
        </section>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {step === 1 && <button type="button" disabled={busy} className="rounded-md border border-slate-300 px-4 py-2" onClick={() => setSaved({ ...saved, step: 0 })}>Back</button>}
        <button type="button" disabled={busy} className="rounded-md bg-indigo-600 text-white px-5 py-2 disabled:opacity-50" onClick={() => step === 0 ? setSaved({ ...saved, step: 1 }) : void finish()}>
          {step === 0 ? 'Continue' : busy ? 'Saving your choices…' : 'Finish'}
        </button>
        <span className="text-sm text-slate-500">Step {step + 1} of 2</span>
        {step === 0 && <button type="button" disabled={busy} className="ml-auto underline" onClick={() => void finish()}>Skip for now</button>}
      </div>
    </div>
  )
}
