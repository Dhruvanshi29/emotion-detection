import { EMOTIONS, type Scores } from '../lib/emotions'

/** One labelled bar per emotion, always in the same order so rows never jump. */
export default function EmotionBars({ scores, live = false }: { scores: Partial<Scores>; live?: boolean }) {
  return (
    <div className="space-y-1.5">
      {EMOTIONS.map((k) => {
        const percent = Math.round((scores[k] ?? 0) * 100)
        return (
          <div key={k} className="flex items-center gap-2 text-sm">
            <div className="w-20 capitalize text-slate-500">{k}</div>
            <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full bg-indigo-500 ${live ? 'transition-[width] duration-150' : ''}`}
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="w-12 text-right text-xs tabular-nums text-slate-500">{percent}%</div>
          </div>
        )
      })}
    </div>
  )
}
