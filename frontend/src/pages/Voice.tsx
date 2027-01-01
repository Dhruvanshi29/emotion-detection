import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import AllowButton from '../components/AllowButton'
import EmotionBars from '../components/EmotionBars'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { EMOTION_EMOJI } from '../lib/emotions'
import { mediaErrorMessage } from '../lib/media'
import { analyzeVoiceFrame, summarizeVoice, toWav, type VoiceFrame } from '../lib/voice'

type VoiceAnalyzeResponse = {
  transcript: string
  language: string | null
  duration_seconds: number | null
  word_count: number | null
  speech_rate_wpm: number | null
  features_available: boolean
  pause_ratio: number | null
  dominant_emotion: string | null
  sentiment: string | null
  scores: Record<string, number>
  signals: string[]
}

type VoiceHistory = {
  id: string
  transcript: string
  duration_seconds: number | null
  speech_rate_wpm: number | null
  created_at: string
}

/** Everything one recording owns, so a late async step can tell it was stopped. */
type Session = {
  stopped: boolean
  stream: MediaStream | null
  recorder: MediaRecorder | null
  audio: AudioContext | null
  timer: number | undefined
  chunks: Blob[]
}

const TICK_MS = 60
const BAR_COUNT = 80
/** About twenty seconds: recent enough to be "now", long enough to be steady. */
const SUMMARY_FRAMES = 330
const MAX_SECONDS = 300

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Loudness as people hear it: half height at normal speech, not a sliver. */
function barHeight(rms: number): number {
  if (rms < 0.001) return 0
  return Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 50))
}

function describe(frames: VoiceFrame[]): { label: string; value: string }[] {
  const { pauseRatio, pitch, variation } = summarizeVoice(frames)
  return [
    { label: 'Pitch', value: pitch ? `${Math.round(pitch)} Hz` : 'Listening…' },
    {
      label: 'Melody',
      value: variation === null ? 'Listening…' : variation < 3 ? 'Even' : variation < 8 ? 'Varied' : 'Very varied',
    },
    { label: 'Pauses', value: pauseRatio === null ? 'Listening…' : `${Math.round(pauseRatio * 100)}% of the time` },
  ]
}

export default function VoicePage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'analyzing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<VoiceAnalyzeResponse | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [frames, setFrames] = useState<VoiceFrame[]>([])

  const sessionRef = useRef<Session | null>(null)
  const consent = user?.preferences.mic_consent === true

  const history = useQuery({
    queryKey: ['emotion', 'voice', 'history'],
    enabled: consent,
    queryFn: async () => (await api.get<VoiceHistory[]>('/emotion/voice?limit=8')).data,
  })
  const providers = useQuery({
    queryKey: ['stt-providers'],
    enabled: consent,
    staleTime: Infinity,
    queryFn: async () => (await api.get<{ available: string[] }>('/emotion/stt-providers')).data,
  })
  const canTranscribe = providers.data?.available.length !== 0

  const release = useCallback(() => {
    const session = sessionRef.current
    sessionRef.current = null
    if (!session) return null
    session.stopped = true
    window.clearInterval(session.timer)
    session.stream?.getTracks().forEach((t) => t.stop())
    void session.audio?.close().catch(() => {})
    return session
  }, [])

  // Leaving the page, or turning consent off, discards the recording.
  useEffect(() => {
    if (!consent) release()
    return () => void release()
  }, [consent, release])

  function endWith(message: string | null) {
    release()
    setPhase('idle')
    setFrames([])
    setError(message)
  }

  async function start() {
    const session: Session = { stopped: false, stream: null, recorder: null, audio: null, timer: undefined, chunks: [] }
    sessionRef.current = session
    setError(null)
    setResult(null)
    setFrames([])
    setElapsed(0)
    setPhase('starting')
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      if (!session.stopped) endWith(mediaErrorMessage(e, 'microphone'))
      return
    }
    if (session.stopped) {
      // They left while the prompt was open: do not leave the microphone on.
      session.stream.getTracks().forEach((t) => t.stop())
      return
    }

    try {
      session.stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (!session.stopped) endWith('The microphone stopped. Nothing was sent.')
      })
      if (canTranscribe) {
        const recorder = new MediaRecorder(session.stream)
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) session.chunks.push(e.data)
        }
        recorder.start()
        session.recorder = recorder
      }

      const audio = new AudioContext()
      session.audio = audio
      // Browsers may start it paused, which would show a silent meter.
      void audio.resume().catch(() => {})
      const analyser = audio.createAnalyser()
      analyser.fftSize = 2048
      audio.createMediaStreamSource(session.stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      const startedAt = performance.now()

      session.timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples)
        const frame = analyzeVoiceFrame(samples, audio.sampleRate)
        setFrames((all) => [...all, frame].slice(-SUMMARY_FRAMES))
        const seconds = Math.floor((performance.now() - startedAt) / 1000)
        setElapsed(seconds)
        if (seconds >= MAX_SECONDS) void finish()
      }, TICK_MS)
      setPhase('recording')
    } catch {
      endWith('This browser could not start a recording.')
    }
  }

  async function finish() {
    const session = sessionRef.current
    const recorder = session?.recorder
    if (!session || !recorder) {
      endWith(null)
      return
    }
    // The last audio is only handed over once the recorder has stopped.
    const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }))
    if (recorder.state !== 'inactive') recorder.stop()
    else recorder.dispatchEvent(new Event('stop'))
    setPhase('analyzing')
    await stopped
    if (session.stopped) return // Left the page meanwhile.
    release()

    const recording = new Blob(session.chunks, { type: recorder.mimeType })
    if (recording.size === 0) {
      endWith('No sound was captured. Check your microphone and try again.')
      return
    }
    try {
      const upload = await toWav(recording)
      const form = new FormData()
      form.append('file', upload, upload.type.includes('wav') ? 'recording.wav' : 'recording')
      form.append('source', 'adhoc')
      const r = await api.post<VoiceAnalyzeResponse>('/emotion/audio', form)
      setResult(r.data)
      void qc.invalidateQueries({ queryKey: ['emotion'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    } catch (e) {
      setError(errorMessage(e, 'Your recording could not be understood. Please try again.'))
    } finally {
      setPhase('idle')
      setFrames([])
    }
  }

  if (!consent) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="text-2xl font-semibold mb-3">Speak only if it feels comfortable</h1>
        <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-5 text-sm">
          <p className="mb-3">
            The voice reflection is off until you turn on <strong>microphone consent</strong>.
            You see the sound of your voice live on this device. When you finish,
            the recording is sent once to be written down, and is never stored.
          </p>
          <AllowButton kind="mic" />
        </div>
      </div>
    )
  }

  const recording = phase === 'recording'
  const bars = frames.slice(-BAR_COUNT)

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-semibold mb-2">A quiet voice reflection</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
        A few words are enough. Pause whenever you need. These are gentle
        signals, not a diagnosis, and raw audio is never stored.
      </p>

      {!canTranscribe && (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          Writing down what you say is not set up on this server, so nothing is
          sent or saved. You can still see your voice live.
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 mb-6">
        <div className="flex h-20 items-center gap-px" aria-hidden="true">
          {Array.from({ length: BAR_COUNT }, (_, i) => {
            const frame = bars[i - (BAR_COUNT - bars.length)]
            return (
              <div
                key={i}
                className="flex-1 rounded-full bg-indigo-500"
                style={{ height: `${Math.max(3, barHeight(frame?.rms ?? 0) * 100)}%`, opacity: frame ? 1 : 0.25 }}
              />
            )
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {recording ? (
            <>
              <button
                onClick={() => void finish()}
                className="rounded-md bg-indigo-600 text-white px-4 py-2 hover:bg-indigo-700"
              >
                {canTranscribe ? 'Finish & reflect' : 'Stop'}
              </button>
              {canTranscribe && (
                <button
                  onClick={() => endWith(null)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Discard
                </button>
              )}
            </>
          ) : (
            <button
              onClick={() => void start()}
              disabled={phase !== 'idle' || providers.isPending}
              className="rounded-md bg-indigo-600 text-white px-4 py-2 hover:bg-indigo-700 disabled:opacity-50"
            >
              {phase === 'starting' ? 'Starting…' : phase === 'analyzing' ? 'Reflecting…' : 'Start speaking'}
            </button>
          )}
          <span className="text-sm tabular-nums text-slate-500" role="status">
            {phase === 'analyzing' ? 'Writing down what you said…' : ''}
          </span>
          {recording && <span className="ml-auto text-sm tabular-nums text-slate-500">Live · {clock(elapsed)}</span>}
        </div>

        {recording && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {describe(frames).map((s) => <Stat key={s.label} label={s.label} value={s.value} />)}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 p-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {result && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="text-4xl" aria-hidden="true">{EMOTION_EMOJI[result.dominant_emotion ?? ''] ?? '💬'}</div>
            <div>
              <div className="text-xs text-slate-500">Your words lean towards</div>
              <div className="font-semibold capitalize">{result.dominant_emotion ?? 'Not clear'}</div>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 mb-1">What we heard</div>
            <blockquote className="italic border-l-4 border-slate-300 dark:border-slate-700 pl-3 text-sm">
              {result.transcript || 'No words were recognized.'}
            </blockquote>
          </div>

          {result.dominant_emotion && <EmotionBars scores={result.scores} />}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <Stat label="Length" value={result.duration_seconds ? clock(Math.round(result.duration_seconds)) : '—'} />
            <Stat label="Words" value={result.word_count ?? '—'} />
            <Stat label="Words a minute" value={result.speech_rate_wpm ? Math.round(result.speech_rate_wpm) : '—'} />
            <Stat
              label="Pauses"
              value={result.features_available && result.pause_ratio !== null ? `${Math.round(result.pause_ratio * 100)}%` : '—'}
            />
          </div>

          {result.signals.length > 0 && (
            <ul className="list-disc pl-5 text-sm space-y-1">
              {result.signals.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          )}
        </div>
      )}

      <section className="mt-8">
        <h2 className="font-semibold">Recent voice moments</h2>
        <p className="mt-1 text-sm text-slate-500">Recordings are never saved. You can revisit only the private transcript and derived details.</p>
        <div className="mt-3 space-y-2">
          {history.isError && <p className="text-sm text-red-600">Your earlier reflections could not be loaded.</p>}
          {history.data?.length === 0 && <p className="text-sm italic text-slate-500">No earlier voice reflections.</p>}
          {history.data?.map((item) => (
            <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900">
              <p className="line-clamp-2">{item.transcript}</p>
              <small className="mt-1 block text-slate-500">
                {[
                  new Date(item.created_at).toLocaleString(),
                  item.duration_seconds && clock(Math.round(item.duration_seconds)),
                  item.speech_rate_wpm && `${Math.round(item.speech_rate_wpm)} words a minute`,
                ].filter(Boolean).join(' · ')}
              </small>
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-800 px-3 py-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-sm font-medium">{value}</div>
    </div>
  )
}
