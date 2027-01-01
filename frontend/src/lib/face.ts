import { EMOTIONS, type Emotion, type Scores } from './emotions'

type FaceApi = typeof import('@vladmandic/face-api')

export const FACE_MODEL = { provider: 'browser-face-api', name: 'tiny-face-expression-v1' }

const MODEL_URL = '/models/face'

const FROM_EXPRESSION = {
  happy: 'joy',
  sad: 'sadness',
  angry: 'anger',
  fearful: 'fear',
  surprised: 'surprise',
  disgusted: 'disgust',
  neutral: 'neutral',
} as const satisfies Record<string, Emotion>

export type FaceReading = {
  scores: Scores
  /** Position in the frame's own pixels. */
  box: { x: number; y: number; width: number; height: number }
}

export type FaceEngine = { read: (frame: HTMLVideoElement | HTMLCanvasElement) => Promise<FaceReading | null> }

let engine: Promise<FaceEngine> | null = null

/** Load the models once. Everything is served by this app and runs on-device. */
export function loadFaceEngine(): Promise<FaceEngine> {
  engine ??= create().catch((error) => {
    engine = null // Let the next attempt try again.
    throw error
  })
  return engine
}

async function create(): Promise<FaceEngine> {
  const faceapi: FaceApi = await import('@vladmandic/face-api')
  // face-api types its bundled TensorFlow loosely.
  const tf = faceapi.tf as unknown as { setBackend: (name: string) => Promise<boolean>; ready: () => Promise<void> }
  if (!(await tf.setBackend('webgl').catch(() => false))) await tf.setBackend('cpu')
  await tf.ready()
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
    faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
  ])
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })

  const read: FaceEngine['read'] = async (frame) => {
    // Landmarks straighten the face first, which the expression model expects.
    const found = await faceapi.detectSingleFace(frame, options).withFaceLandmarks(true).withFaceExpressions()
    if (!found) return null
    const scores = Object.fromEntries(EMOTIONS.map((k) => [k, 0])) as Scores
    for (const [expression, emotion] of Object.entries(FROM_EXPRESSION)) {
      const value = found.expressions[expression as keyof typeof FROM_EXPRESSION]
      scores[emotion] = Number.isFinite(value) ? value : 0
    }
    const { x, y, width, height } = found.detection.box
    return { scores, box: { x, y, width, height } }
  }

  // The first run compiles GPU programs and is slow; spend that before "live".
  const blank = document.createElement('canvas')
  blank.width = 320
  blank.height = 240
  blank.getContext('2d')?.fillRect(0, 0, 320, 240)
  await read(blank)
  return { read }
}

/** Fade between readings so one odd frame does not flip the display. */
export function smooth(previous: Scores | null, next: Scores, elapsedMs: number): Scores {
  if (!previous) return next
  const weight = 1 - Math.exp(-elapsedMs / 600)
  return Object.fromEntries(
    EMOTIONS.map((k) => [k, previous[k] + (next[k] - previous[k]) * weight]),
  ) as Scores
}

export function average(readings: Scores[]): Scores {
  return Object.fromEntries(
    EMOTIONS.map((k) => [k, readings.reduce((sum, r) => sum + r[k], 0) / Math.max(1, readings.length)]),
  ) as Scores
}

/** Mean brightness, 0 to 1, from a tiny thumbnail that is discarded at once. */
export function brightness(ctx: CanvasRenderingContext2D, frame: HTMLVideoElement): number {
  ctx.drawImage(frame, 0, 0, 32, 24)
  const { data } = ctx.getImageData(0, 0, 32, 24)
  let sum = 0
  for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  return sum / (data.length / 4) / 255
}
