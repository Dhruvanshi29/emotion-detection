export const EMOTIONS = ['joy', 'sadness', 'anger', 'fear', 'surprise', 'disgust', 'neutral'] as const
export type Emotion = (typeof EMOTIONS)[number]
export type Scores = Record<Emotion, number>

export const EMOTION_EMOJI: Record<string, string> = {
  joy: '😊',
  sadness: '😢',
  anger: '😠',
  fear: '😨',
  surprise: '😮',
  disgust: '🤢',
  neutral: '😐',
}

export function dominant(scores: Scores): Emotion {
  return EMOTIONS.reduce((best, k) => (scores[k] > scores[best] ? k : best))
}
