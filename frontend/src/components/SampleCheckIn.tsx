import { useState } from 'react'
import { Link } from 'react-router-dom'

const MOODS = {
  Heavy: { heard: 'Heavy days are real, and you noticed this one.', idea: 'Put both feet flat on the floor and press down for five slow seconds. Let go. Do it twice more.' },
  Tender: { heard: 'Tender is a good word. It means something matters to you.', idea: 'Rest a hand on your chest and take three slow breaths, as if sitting with a friend.' },
  Steady: { heard: 'Steady counts. It is worth noticing, too.', idea: 'Name one thing that helped you get here today, however small.' },
  Light: { heard: 'Lovely. Let it stay for a moment.', idea: 'Look around and pick one detail you would like to remember from today.' },
}

type Mood = keyof typeof MOODS

/** A real taste of a check-in before signing up. It runs in the page: nothing is sent or saved. */
export default function SampleCheckIn({ signedIn }: { signedIn: boolean }) {
  const [mood, setMood] = useState<Mood | null>(null)
  return (
    <section className="mood-card" aria-labelledby="sample-title">
      <span className="mood-card__label">Try it now</span>
      <h2 id="sample-title">How are you right now?</h2>
      <p>No right answer. Just notice what is here.</p>
      <div className="mood-scale" role="group" aria-label="Choose a feeling">
        {(Object.keys(MOODS) as Mood[]).map((name) => (
          <button key={name} type="button" aria-pressed={mood === name} className={mood === name ? 'is-selected' : ''} onClick={() => setMood(name)}><i aria-hidden="true">{mood === name && '✓'}</i>{name}</button>
        ))}
      </div>
      <div className="mood-card__answer" role="status">
        {mood ? (
          <>
            <p><strong>{MOODS[mood].heard}</strong></p>
            <p>{MOODS[mood].idea}</p>
            <Link to={signedIn ? '/dashboard' : '/register'}>{signedIn ? 'Check in for real' : 'Create account to keep track'} →</Link>
          </>
        ) : <p>Tap one. Nothing you choose here is saved or sent.</p>}
      </div>
    </section>
  )
}
