import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Route } from '@playwright/test'

// These run without a backend: every API call is answered here, so they can
// never reach a real server or database.

const user = {
  id: 'u1',
  email: 'sam@example.com',
  is_active: true,
  is_verified: true,
  mfa_enabled: false,
  created_at: '2026-01-01T00:00:00Z',
  profile: { display_name: 'Sam', timezone: 'UTC', age_confirmed: true, dob_year: 1990 },
  preferences: { notification_email: false, theme: 'light', memory_enabled: true, mic_consent: true, camera_consent: true },
}

const answers: Record<string, unknown> = {
  'POST /auth/browser/refresh': { access_token: 'test-access', csrf_token: 'test-csrf' },
  'GET /users/me': user,
  'GET /auth/sessions': [],
  'GET /notifications': { items: [], total: 0, unread: 0 },
  'GET /push/config': { enabled: false, public_key: null },
  'GET /emotion/face': [],
  'GET /emotion/voice': [],
  'GET /emotion/events': [],
  'GET /emotion/stt-providers': { chain: ['groq'], available: ['groq'] },
  'GET /chat/conversations': [],
}

/** Answer the API from `answers`, and record what the page asked for. */
async function signedIn(page: Page, extra: Record<string, unknown | ((route: Route) => Promise<void>)> = {}) {
  const calls: string[] = []
  await page.addInitScript(() => localStorage.setItem('saaya_csrf_token', 'test-csrf'))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (!['xhr', 'fetch'].includes(request.resourceType()) || pathname.startsWith('/models/')) return route.fallback()
    const key = `${request.method()} ${pathname}`
    calls.push(key)
    const answer = extra[key] ?? answers[key]
    if (typeof answer === 'function') return answer(route)
    const origin = request.headers().origin ?? new URL(page.url()).origin
    await route.fulfill({
      status: answer === undefined ? 404 : 200,
      json: answer ?? { detail: 'Not mocked' },
      headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
    })
  })
  return calls
}

test('reloading keeps you signed in, using one renewal', async ({ page }) => {
  const calls = await signedIn(page)
  await page.goto('/chat')
  await expect(page.getByPlaceholder(/Share as much/)).toBeVisible()
  calls.length = 0
  await page.reload()
  await expect(page.getByPlaceholder(/Share as much/)).toBeVisible()
  expect(calls.filter((c) => c === 'POST /auth/browser/refresh')).toHaveLength(1)
})

test('a new password that does not match is never sent', async ({ page }) => {
  const calls = await signedIn(page)
  await page.goto('/profile')
  await page.locator('input[name=current]').fill('old-password')
  await page.locator('input[name=next]').fill('new-password')
  await page.locator('input[name=confirm]').fill('different')
  await page.getByRole('button', { name: 'Update password' }).click()
  await expect(page.getByText('Passwords do not match')).toBeVisible()
  expect(calls).not.toContain('POST /auth/browser/change-password')
})

test('a message that fails to send is kept', async ({ page }) => {
  await signedIn(page)
  await page.goto('/chat')
  await page.getByLabel('Your message').fill('something that matters')
  await page.getByRole('button', { name: 'Share' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('Your message')).toHaveValue('something that matters')
})

test('leaving the voice page discards the recording', async ({ page }) => {
  const calls = await signedIn(page)
  await page.goto('/voice')
  await page.getByRole('button', { name: 'Start speaking' }).click()
  await expect(page.getByRole('button', { name: 'Finish & reflect' })).toBeVisible()
  await page.getByRole('link', { name: 'Start a check-in' }).or(page.locator('.mobile-nav a[href="/chat"]')).locator('visible=true').first().click()
  await expect(page.getByPlaceholder(/Share as much/)).toBeVisible()
  await page.waitForTimeout(500)
  expect(calls).not.toContain('POST /emotion/audio')
})

test('a face check-in with nobody in view saves nothing', async ({ page }) => {
  test.slow() // The model has to load, on the CPU in CI.
  const calls = await signedIn(page)
  await page.goto('/video')
  await page.getByRole('button', { name: 'Start camera' }).click()
  await expect(page.getByText('No face in view')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Finish & save' }).click()
  await expect(page.getByRole('alert')).toContainText('nothing was saved')
  expect(calls).not.toContain('POST /emotion/video')
})

test('pitch is measured correctly across voices', async ({ page }) => {
  await page.goto('/')
  const measured = await page.evaluate(async () => {
    const path = '/src/lib/voice.ts'
    const { detectPitch } = await import(/* @vite-ignore */ path)
    return [90, 150, 220, 320].map((hz) => {
      // A fundamental with overtones, like a voice.
      const wave = Float32Array.from({ length: 2048 }, (_, i) =>
        [1, 0.6, 0.4].reduce((sum, level, n) => sum + level * 0.2 * Math.sin((2 * Math.PI * hz * (n + 1) * i) / 48_000), 0))
      return detectPitch(wave, 48_000)
    })
  })
  for (const [i, hz] of [90, 150, 220, 320].entries()) expect(Math.abs(measured[i] - hz) / hz).toBeLessThan(0.03)
})

const when = '2026-12-01T10:00:00Z'
const filled: Record<string, unknown> = {
  'GET /chat/conversations': [{ id: 'c1', title: 'Hard night', archived: false, updated_at: when }],
  'GET /chat/conversations/c1': {
    id: 'c1', title: 'Hard night', archived: false, updated_at: when,
    messages: [
      { id: 'm1', role: 'user', content: 'I do not feel safe', risk_level: 'high' },
      { id: 'm2', role: 'assistant', content: 'I am glad you told me.', risk_level: 'high' },
    ],
  },
  'GET /journal': [{ id: 'j1', title: 'Monday', mood: 3, tags: [], created_at: when, updated_at: when, has_analysis: false, preview: 'A day' }],
  'GET /dashboard/summary': {
    window_days: 7, total_chat_messages: 4, total_conversations: 1, total_journal_entries: 2, total_wellness_sessions: 1,
    total_emotion_events: 6, total_voice_analyses: 0, total_facial_analyses: 0, active_reminders: 1, active_goals: 1,
    unread_notifications: 0, dominant_emotion: 'joy', dominant_emotion_percent: 50, sentiment_positive_pct: 50,
    sentiment_neutral_pct: 30, sentiment_negative_pct: 20, average_journal_mood: 3.5, average_exercise_rating: 4,
    current_streak_days: 2, longest_streak_days: 5, generated_at: when,
  },
  'GET /dashboard/emotions': { window_days: 7, by_emotion: { joy: 3, fear: 1 }, by_source: { chat: 4 }, by_sentiment: {}, daily: [], total: 4 },
  'GET /dashboard/trends': { window_days: 14, granularity: 'day', points: [], rolling_mood_7d: null, momentum: 'steady' },
  'GET /dashboard/insights': { window_days: 7, highlights: ['Completed 1 wellness exercise session(s).'], top_emotion: 'joy', top_exercise_category: null },
  'GET /wellness/exercises': [{ id: 'e1', slug: 'box', title: 'Box breathing', summary: 'Slow down', category: 'breathing', duration_seconds: 60, body: 'Breathe in.\n'.repeat(12), target_emotions: [], target_goals: [], tags: [] }],
  'GET /wellness/recommendations': { items: [], recent_dominant_emotion: null, active_goals: [] },
  'GET /wellness/goals': [],
  'GET /wellness/sessions': [{ id: 's0', exercise_id: 'e1', exercise_slug: 'box', exercise_title: 'Box breathing', started_at: when, completed_at: when, rating: 3, notes: null }],
  'POST /wellness/sessions': { id: 's1', exercise_id: 'e1', exercise_slug: 'box', exercise_title: 'Box breathing', started_at: when, completed_at: null, rating: null, notes: null },
  'GET /reminders': { total: 1, items: [{ id: 'r1', title: 'Evening', message: null, kind: 'custom', recurrence: 'daily', weekdays: null, time_of_day: '20:00', timezone: 'UTC', start_date: null, end_date: null, is_active: false, next_fire_at: when, last_fired_at: null, fire_count: 2, created_at: when, updated_at: when }] },
  'GET /memory': { total: 1, items: [{ id: 'y1', kind: 'goal', title: 'Walk daily', content: 'After lunch', source: 'manual', source_ref_id: null, tags: ['health'], importance: 0.5, pinned: true, is_active: true, embedding_model: null, created_at: when, updated_at: when }] },
  'GET /consent': { mic: true, camera: false, memory: true, data_processing: true, terms: true, history: [] },
  'GET /audit': { items: [{ id: 'a1', category: 'auth', action: 'login', details: null, created_at: when }] },
  'GET /therapists': { total: 1, skip: 0, limit: 50, items: [{ id: 't1', slug: 'x', full_name: 'Test Person', title: 'Counsellor', country_code: 'IN', city: 'Pune', session_price_min: 10, session_price_max: 20, currency: 'USD', offers_online: true, offers_in_person: false, accepts_new_clients: true, specializations: ['anxiety'], languages: ['en'], verified: true, verification_status: 'verified' }] },
}

test.describe('in India', () => {
  test.use({ timezoneId: 'Asia/Kolkata' })

  test('help is one tap away, in a crisis and on every page', async ({ page }) => {
    await signedIn(page, filled)
    await page.goto('/chat?c=c1')
    const card = page.getByRole('region', { name: 'Help right now' })
    await expect(card).toHaveCount(1)
    await expect(card.getByRole('link', { name: 'Call 14416' })).toHaveAttribute('href', 'tel:14416')
    await expect(page.getByText(/signal:/)).toHaveCount(0)
    await page.goto('/reminders')
    await page.getByRole('button', { name: 'Get help now' }).click()
    await expect(page.getByRole('dialog').getByRole('link', { name: /Call 112/ })).toBeVisible()
  })
})

test.describe('in Brazil', () => {
  test.use({ timezoneId: 'America/Sao_Paulo' })

  test('an unknown country gets the worldwide directory, not a guess', async ({ page }) => {
    await signedIn(page, filled)
    await page.goto('/chat?c=c1')
    const card = page.getByRole('region', { name: 'Help right now' })
    await expect(card.getByRole('link', { name: /Find a free helpline/ })).toBeVisible()
    await expect(card.locator('a[href^="tel:"]')).toHaveCount(0)
  })
})

test('chat keeps your place and your unsent words', async ({ page }) => {
  await signedIn(page, filled)
  await page.goto('/chat?c=c1')
  await page.getByLabel('Your message').fill('half a thought')
  await page.goto('/reminders')
  await page.goBack()
  await expect(page.getByText('I do not feel safe')).toBeVisible()
  await expect(page.getByLabel('Your message')).toHaveValue('half a thought')
})

test('a journal draft survives leaving the page, until you sign out', async ({ page }) => {
  await signedIn(page, { ...filled, 'POST /auth/browser/logout': { message: 'ok' } })
  await page.goto('/journal')
  await page.getByLabel('How you feel').fill('Something private')
  await page.goto('/reminders')
  await page.goto('/journal')
  await expect(page.getByLabel('How you feel')).toHaveValue('Something private')
  const more = page.getByRole('button', { name: 'More' })
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: 'Sign out' }).locator('visible=true').click()
  await expect(page).toHaveURL(/login/)
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('draft:')))).toEqual([])
})

test('a mood tap saves at once, takes a note, and can be undone', async ({ page }) => {
  let saved = 0
  const done = (route: Route) => route.fulfill({ status: 204, body: '' })
  const calls = await signedIn(page, {
    ...filled,
    'POST /emotion/text': (route: Route) => route.fulfill({ json: { event_id: `e${++saved}` } }),
    'DELETE /emotion/events/e1': done,
    'DELETE /emotion/events/e2': done,
  })
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'steady' }).click()
  await page.getByLabel('Optional mood note').fill('slept well')
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByText(/with your note/)).toBeVisible()
  expect(calls).toContain('DELETE /emotion/events/e1')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText(/Saved: feeling/)).toHaveCount(0)
  expect(calls).toContain('DELETE /emotion/events/e2')
})

test('starting an exercise shows the whole timer', async ({ page }) => {
  await signedIn(page, filled)
  await page.goto('/wellness')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByText('In progress')).toBeInViewport()
  // A trial click fails if the phone's bottom bar covers the button.
  await expect(page.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Done' }).click({ trial: true })
})

test('the microphone can be allowed without leaving the page', async ({ page }) => {
  let allowed = false
  await signedIn(page, {
    ...filled,
    'GET /users/me': (route: Route) => route.fulfill({ json: { ...user, preferences: { ...user.preferences, mic_consent: allowed } } }),
    'POST /consent': (route: Route) => { allowed = true; return route.fulfill({ status: 201, json: {} }) },
  })
  await page.goto('/voice')
  await page.getByRole('button', { name: 'Allow microphone' }).click()
  await expect(page.getByRole('button', { name: 'Start speaking' })).toBeVisible()
})

test('the authenticator code is asked for only when needed', async ({ page }) => {
  await page.route('**/auth/browser/login', (route) => route.fulfill({ status: 401, json: { detail: 'A valid 6-digit authenticator code is required' } }))
  await page.goto('/login')
  await expect(page.getByLabel('Authenticator code')).toHaveCount(0)
  await page.getByLabel('Email').fill('sam@example.com')
  await page.getByLabel('Password').fill('long-enough')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByLabel('Authenticator code')).toBeFocused()
})

for (const path of ['dashboard', 'chat?c=c1', 'journal', 'voice', 'video', 'wellness', 'therapists', 'reminders', 'memory', 'privacy', 'profile', 'onboarding']) {
  for (const theme of ['light', 'dark']) {
    test(`/${path} is readable and tappable in ${theme}`, async ({ page }) => {
      await signedIn(page, { ...filled, 'GET /users/me': { ...user, preferences: { ...user.preferences, theme } } })
      await page.goto(`/${path}`)
      await expect(page.locator('.app-content h1, .app-content form').first()).toBeVisible()
      await page.waitForLoadState('networkidle')
      await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)))
      const problems = await page.evaluate(() => {
        const found: string[] = []
        for (const el of document.querySelectorAll<HTMLElement>('button, select, summary, input:not([type=checkbox])')) {
          const { width, height } = el.getBoundingClientRect()
          if (width && (width < 43.5 || height < 43.5)) found.push(`small: ${el.textContent?.trim().slice(0, 30)} ${Math.round(width)}x${Math.round(height)}`)
        }
        for (const el of document.querySelectorAll<HTMLElement>('.app-shell *:not([aria-hidden=true])')) {
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
          if (own && el.offsetWidth && parseFloat(getComputedStyle(el).fontSize) < 12) found.push(`tiny: ${el.textContent?.trim().slice(0, 30)}`)
        }
        if (document.documentElement.scrollWidth > innerWidth) found.push('scrolls sideways')
        return found
      })
      expect(problems).toEqual([])
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([])
    })
  }
}
