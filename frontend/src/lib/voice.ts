export type VoiceFrame = {
  /** Loudness, 0 to 1 of full scale. */
  rms: number
  /** Speaking pitch in Hz, or null for silence and unvoiced sounds. */
  pitch: number | null
}

/** Pitch by normalized autocorrelation over the range of adult speech. */
export function detectPitch(samples: Float32Array, sampleRate: number): number | null {
  const min = Math.floor(sampleRate / 400)
  const max = Math.min(Math.floor(sampleRate / 70), samples.length >> 1)
  const window = samples.length - max
  const correlations = new Float32Array(max + 1)
  let best = 0
  for (let lag = min; lag <= max; lag++) {
    let cross = 0
    let a = 0
    let b = 0
    for (let i = 0; i < window; i++) {
      cross += samples[i] * samples[i + lag]
      a += samples[i] * samples[i]
      b += samples[i + lag] * samples[i + lag]
    }
    correlations[lag] = cross / (Math.sqrt(a * b) || 1)
    best = Math.max(best, correlations[lag])
  }
  if (best < 0.8) return null
  // Multiples of the true period score almost as well, so take the first peak
  // that is close to the best rather than the best itself.
  for (let lag = min + 1; lag < max; lag++) {
    if (
      correlations[lag] >= best * 0.95 &&
      correlations[lag] >= correlations[lag - 1] &&
      correlations[lag] >= correlations[lag + 1]
    ) {
      return sampleRate / lag
    }
  }
  return null
}

export function analyzeVoiceFrame(samples: Float32Array, sampleRate: number): VoiceFrame {
  let sum = 0
  for (const v of samples) sum += v * v
  const rms = Math.sqrt(sum / samples.length)
  return { rms, pitch: rms > 0.01 ? detectPitch(samples, sampleRate) : null }
}

export type VoiceSummary = { pauseRatio: number | null; pitch: number | null; variation: number | null }

/** Describe recent frames. These are properties of sound, not emotions. */
export function summarizeVoice(frames: VoiceFrame[]): VoiceSummary {
  const peak = frames.reduce((m, f) => Math.max(m, f.rms), 0)
  if (peak < 0.01) return { pauseRatio: null, pitch: null, variation: null }
  const pauseRatio = frames.filter((f) => f.rms < Math.max(peak * 0.12, 0.005)).length / frames.length
  const pitches = frames.flatMap((f) => (f.pitch ? [f.pitch] : [])).sort((a, b) => a - b)
  if (pitches.length < 5) return { pauseRatio, pitch: null, variation: null }
  const at = (q: number) => pitches[Math.floor(q * (pitches.length - 1))]
  // Spread in semitones, so high and low voices are judged alike.
  return { pauseRatio, pitch: at(0.5), variation: 12 * Math.log2(at(0.9) / at(0.1)) }
}

const RATE = 16_000

/**
 * Convert a recording to 16 kHz mono WAV. The server measures energy and pauses
 * from WAV only, so browser formats always came back "n/a". If the browser
 * cannot decode its own recording, send the original.
 */
export async function toWav(recording: Blob): Promise<Blob> {
  const ctx = new AudioContext()
  try {
    const decoded = await ctx.decodeAudioData(await recording.arrayBuffer())
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    return encodeWav((await offline.startRendering()).getChannelData(0))
  } catch {
    return recording
  } finally {
    void ctx.close()
  }
}

function encodeWav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((v, i) => {
    const clipped = Math.max(-1, Math.min(1, v))
    view.setInt16(44 + i * 2, clipped * (clipped < 0 ? 0x8000 : 0x7fff), true)
  })
  return new Blob([view.buffer], { type: 'audio/wav' })
}
