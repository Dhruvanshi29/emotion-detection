import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import AllowButton from '../components/AllowButton'
import EmotionBars from '../components/EmotionBars'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dominant, EMOTION_EMOJI, type Emotion, type Scores } from '../lib/emotions'
import { average, brightness, FACE_MODEL, loadFaceEngine, smooth, type FaceEngine, type FaceReading } from '../lib/face'
import { mediaErrorMessage } from '../lib/media'

type FacialAnalyzeResponse = {
  facial_analysis_id: string
  sample_count: number
  duration_seconds: number | null
  faces_detected_ratio: number | null
  dominant_emotion: string
  sentiment: string
  confidence: number
  scores: Record<string, number>
  signals: string[]
}

type FacialHistory = FacialAnalyzeResponse & { id: string; created_at: string }

/** Everything one check-in owns, so a late async step can tell it was stopped. */
type Session = {
  stopped: boolean
  stream: MediaStream | null
  startedAt: number
  frames: number
  darkFrames: number
  readings: Scores[]
}

type Live = { scores: Scores | null; face: boolean; dark: boolean }

const FRAME_MS = 120
const MOMENT_MS = 2000
const MAX_MOMENTS = 15
const MAX_SECONDS = 300
const MIN_FACE_FRAMES = 5
const NOTHING_YET: Live = { scores: null, face: false, dark: false }

function drawBox(canvas: HTMLCanvasElement | null, video: HTMLVideoElement, box: FaceReading['box'] | null) {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  // Same pixel size as the video, so the same object-fit keeps them aligned.
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!box) return
  ctx.lineWidth = Math.max(2, canvas.width / 200)
  ctx.strokeStyle = '#91b99c'
  ctx.beginPath()
  ctx.roundRect(box.x, box.y, box.width, box.height, canvas.width / 50)
  ctx.stroke()
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export default function VideoPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [phase, setPhase] = useState<'idle' | 'asking' | 'loading' | 'running' | 'saving'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<FacialAnalyzeResponse | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [live, setLive] = useState<Live>(NOTHING_YET)
  const [moments, setMoments] = useState<Emotion[]>([])

  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const sessionRef = useRef<Session | null>(null)

  const consent = user?.preferences.camera_consent === true

  const history = useQuery({
    queryKey: ['emotion', 'face', 'history'],
    enabled: consent,
    queryFn: async () => (await api.get<FacialHistory[]>('/emotion/face?limit=8')).data,
  })

  const release = useCallback(() => {
    const session = sessionRef.current
    sessionRef.current = null
    if (!session) return null
    session.stopped = true
    session.stream?.getTracks().forEach((t) => t.stop())
    if (videoRef.current) videoRef.current.srcObject = null
    return session
  }, [])

  // Turning consent off elsewhere must stop the camera here too.
  useEffect(() => {
    if (!consent) release()
    return () => void release()
  }, [consent, release])

  function endWith(message: string | null) {
    release()
    setPhase('idle')
    setLive(NOTHING_YET)
    setMoments([])
    setError(message)
  }

  async function start() {
    const session: Session = { stopped: false, stream: null, startedAt: 0, frames: 0, darkFrames: 0, readings: [] }
    sessionRef.current = session
    setError(null)
    setResult(null)
    setMoments([])
    setLive(NOTHING_YET)
    setElapsed(0)
    setPhase('asking')

    // Load the model while the person answers the camera prompt.
    const loading = loadFaceEngine()
    loading.catch(() => {})

    try {
      session.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      })
    } catch (e) {
      if (!session.stopped) endWith(mediaErrorMessage(e, 'camera'))
      return
    }
    const video = videoRef.current
    if (session.stopped || !video) {
      // They left while the prompt was open: do not leave the camera on.
      session.stream.getTracks().forEach((t) => t.stop())
      return
    }
    session.stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (!session.stopped) endWith('The camera stopped. Nothing was saved.')
    })

    try {
      setPhase('loading')
      video.srcObject = session.stream
      await video.play()
      const engine = await loading
      if (session.stopped) return
      session.startedAt = performance.now()
      setPhase('running')
      void watch(session, engine, video)
    } catch {
      if (!session.stopped) endWith('Face reading could not be loaded. Check your connection and try again.')
    }
  }

  async function watch(session: Session, engine: FaceEngine, video: HTMLVideoElement) {
    const thumb = document.createElement('canvas')
    thumb.width = 32
    thumb.height = 24
    const thumbCtx = thumb.getContext('2d', { willReadFrequently: true })
    let shown: Scores | null = null
    let last = performance.now()
    let nextMoment = MOMENT_MS / 2

    while (!session.stopped) {
      const began = performance.now()
      let reading: FaceReading | null
      try {
        reading = await engine.read(video)
      } catch {
        if (!session.stopped) endWith('Face reading stopped unexpectedly. Nothing was saved.')
        return
      }
      if (session.stopped) return

      const now = performance.now()
      const dark = thumbCtx ? brightness(thumbCtx, video) < 0.2 : false
      session.frames += 1
      if (dark) session.darkFrames += 1
      if (reading) {
        session.readings.push(reading.scores)
        shown = smooth(shown, reading.scores, now - last)
      } else {
        shown = null
      }
      last = now
      drawBox(overlayRef.current, video, reading?.box ?? null)
      setLive({ scores: shown, face: !!reading, dark })

      const ms = now - session.startedAt
      setElapsed(Math.floor(ms / 1000))
      if (ms >= nextMoment) {
        nextMoment = ms + MOMENT_MS
        if (shown) {
          const moment = dominant(shown)
          setMoments((all) => [...all, moment].slice(-MAX_MOMENTS))
        }
      }
      if (ms >= MAX_SECONDS * 1000) {
        void finish()
        return
      }
      await new Promise((resolve) => window.setTimeout(resolve, Math.max(0, FRAME_MS - (now - began))))
    }
  }

  async function finish() {
    const session = release()
    if (!session) return
    setLive(NOTHING_YET)
    if (session.readings.length < MIN_FACE_FRAMES) {
      endWith('We could not see a face clearly enough, so nothing was saved. Try facing the camera in brighter light.')
      return
    }
    setPhase('saving')
    const seen = session.readings.length / session.frames
    const signals = [
      seen > 0.8 ? 'Face visible for most of it' : 'Face visible for part of it',
      ...(session.darkFrames / session.frames > 0.5 ? ['Low light, so this reading is less reliable'] : []),
    ]
    try {
      const r = await api.post<FacialAnalyzeResponse>('/emotion/video', {
        source: 'adhoc',
        sample_count: session.frames,
        duration_seconds: +((performance.now() - session.startedAt) / 1000).toFixed(2),
        faces_detected_ratio: +seen.toFixed(3),
        scores: average(session.readings),
        signals,
        model_provider: FACE_MODEL.provider,
        model_name: FACE_MODEL.name,
      })
      setResult(r.data)
      void qc.invalidateQueries({ queryKey: ['emotion'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    } catch (e) {
      setError(errorMessage(e, 'Your reflection could not be saved.'))
    } finally {
      setPhase('idle')
    }
  }

  if (!consent) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="text-2xl font-semibold mb-3">A reflection on your terms</h1>
        <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-5 text-sm">
          <p className="mb-3">
            The face reflection is off until you turn on <strong>camera consent</strong>.
            Your expression is read on this device, live.{' '}
            <strong>No video or images are ever uploaded</strong>, only the averaged
            result when you choose to save it.
          </p>
          <AllowButton kind="camera" />
        </div>
      </div>
    )
  }

  const running = phase === 'running'
  const current = live.scores ? dominant(live.scores) : null
  const hint = phase === 'loading'
    ? 'The camera is on. Getting the face reader ready. The first time can take a while on a slow connection.'
    : !running
      ? null
      : live.dark
        ? 'It is quite dark. More light will help.'
        : !live.face
          ? 'No face in view. Move so your face is in the frame.'
          : null

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold mb-2">A quiet face reflection</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
        See your expression read live, for as long as you like.{' '}
        <strong>Your video never leaves this browser.</strong> An expression is not
        the same as a feeling, so treat this as a prompt to notice, not a verdict.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black aspect-video">
          {/* Mirrored, as people expect to see themselves. */}
          <div className="absolute inset-0 -scale-x-100">
            <video ref={videoRef} playsInline muted aria-label="Your camera" className="absolute inset-0 h-full w-full object-cover" />
            {running && <canvas ref={overlayRef} aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />}
          </div>
          {!running && (
            <p className="absolute inset-0 grid place-content-center bg-black/60 px-6 text-center text-sm text-white">
              {phase === 'asking'
                ? 'Allow the camera if your browser asks…'
                : phase === 'loading'
                  ? 'Camera on. Getting ready…'
                  : phase === 'saving'
                    ? 'Saving…'
                    : 'The camera is off.'}
            </p>
          )}
          {running && (
            <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs tabular-nums text-white">
              Live · {clock(elapsed)}
            </span>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="text-4xl" aria-hidden="true">{current ? EMOTION_EMOJI[current] : '·'}</span>
            <div>
              <div className="text-xs text-slate-500">Your expression right now</div>
              <div className="font-semibold capitalize">{current ?? (running ? 'Looking…' : phase === 'loading' ? 'Getting ready…' : 'Not started')}</div>
            </div>
          </div>
          <EmotionBars scores={live.scores ?? {}} live />
          <p role="status" className="min-h-5 text-sm text-slate-600 dark:text-slate-300">{hint}</p>
          <div className="mt-auto flex flex-wrap gap-2">
            {running ? (
              <>
                <button
                  onClick={() => void finish()}
                  className="rounded-md bg-indigo-600 text-white px-4 py-2 hover:bg-indigo-700"
                >
                  Finish &amp; save
                </button>
                <button
                  onClick={() => endWith(null)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Stop without saving
                </button>
              </>
            ) : (
              <button
                onClick={() => void start()}
                disabled={phase !== 'idle'}
                className="rounded-md bg-indigo-600 text-white px-4 py-2 hover:bg-indigo-700 disabled:opacity-50"
              >
                {phase === 'asking' || phase === 'loading' ? 'Starting…' : phase === 'saving' ? 'Saving…' : 'Start camera'}
              </button>
            )}
          </div>
        </div>
      </div>

      {moments.length > 0 && (
        <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 mb-2">The last {MAX_MOMENTS * MOMENT_MS / 1000} seconds, oldest first</div>
          <ol className="flex flex-wrap gap-1.5 text-xl">
            {moments.map((m, i) => (
              <li key={i} title={m}><span role="img" aria-label={m}>{EMOTION_EMOJI[m]}</span></li>
            ))}
          </ol>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-4 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 p-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="text-4xl" aria-hidden="true">{EMOTION_EMOJI[result.dominant_emotion] ?? '💬'}</div>
            <div>
              <div className="font-semibold">Saved. Mostly <span className="lowercase">{result.dominant_emotion}</span></div>
              <div className="text-xs text-slate-500">
                Averaged over {clock(Math.round(result.duration_seconds ?? 0))}, face in view{' '}
                {Math.round((result.faces_detected_ratio ?? 0) * 100)}% of the time
              </div>
            </div>
          </div>
          <EmotionBars scores={result.scores} />
          {result.signals.length > 0 && (
            <ul className="list-disc pl-5 text-sm space-y-1">
              {result.signals.map((s) => <li key={s}>{s}</li>)}
            </ul>
          )}
          <p className="text-xs text-slate-500">This describes your expression, and is not a diagnosis.</p>
        </div>
      )}

      <section className="mt-8">
        <h2 className="font-semibold">Recent face reflections</h2>
        <p className="mt-1 text-sm text-slate-500">Only averaged results are kept, never photos or video.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {history.isError && <p className="text-sm text-red-600">Your earlier reflections could not be loaded.</p>}
          {history.data?.length === 0 && <p className="text-sm italic text-slate-500">No earlier face reflections.</p>}
          {history.data?.map((item) => (
            <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <span className="text-2xl" aria-hidden="true">{EMOTION_EMOJI[item.dominant_emotion] ?? '😐'}</span>
                <strong className="capitalize">{item.dominant_emotion}</strong>
              </div>
              <small className="mt-1 block text-slate-500">
                {new Date(item.created_at).toLocaleString()} · face in view {Math.round((item.faces_detected_ratio ?? 0) * 100)}%
              </small>
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}
