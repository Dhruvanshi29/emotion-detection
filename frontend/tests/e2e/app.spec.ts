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
  await page.getByText('Change password').click()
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
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('Your message')).toHaveValue('something that matters')
})

test('leaving the voice page discards the recording', async ({ page }) => {
  const calls = await signedIn(page)
  await page.goto('/voice')
  await page.getByRole('button', { name: 'Start speaking' }).click()
  await expect(page.getByRole('button', { name: 'Finish & reflect' })).toBeVisible()
  await page.locator('a[href="/chat"]').locator('visible=true').first().click()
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
  await page.getByRole('button', { name: /Account menu/ }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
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

const memory = { id: 'm1', kind: 'fact', title: 'Evening walks', content: 'They help me sleep', source: 'manual', source_ref_id: null, tags: null, importance: 0.5, pinned: false, is_active: true, embedding_model: null, created_at: '2026-12-30T09:00:00Z', updated_at: '2026-12-30T09:00:00Z' }

test('a deleted memory can be brought back, and is only deleted after that', async ({ page }) => {
  const calls = await signedIn(page, {
    ...filled,
    'GET /memory': { items: [memory], total: 1 },
    'DELETE /memory/m1': (route: Route) => route.fulfill({ status: 204, body: '' }),
  })
  await page.goto('/memory')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('They help me sleep')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('They help me sleep')).toBeVisible()
  expect(calls).not.toContain('DELETE /memory/m1')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await expect.poll(() => calls).toContain('DELETE /memory/m1')
})

test('a delete still happens when the page is left at once', async ({ page }) => {
  const calls = await signedIn(page, {
    ...filled,
    'GET /memory': { items: [memory], total: 1 },
    'DELETE /memory/m1': (route: Route) => route.fulfill({ status: 204, body: '' }),
  })
  await page.goto('/memory')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => calls).toContain('DELETE /memory/m1')
})

test('memories and reminders can be edited', async ({ page }) => {
  const sent: unknown[] = []
  const save = (route: Route) => { sent.push(route.request().postDataJSON()); return route.fulfill({ json: {} }) }
  await signedIn(page, {
    ...filled,
    'GET /memory': { items: [memory], total: 1 },
    'PATCH /memory/m1': save,
    'GET /reminders': { total: 1, items: [{ id: 'r9', title: 'Breathe', message: null, kind: 'custom', recurrence: 'weekly', weekdays: [1], time_of_day: '20:00', timezone: 'Europe/Paris', start_date: null, end_date: null, is_active: true, next_fire_at: null, last_fired_at: null, fire_count: 0, created_at: '2026-12-30T09:00:00Z', updated_at: '2026-12-30T09:00:00Z' }] },
    'PATCH /reminders/r9': save,
  })
  await page.goto('/memory')
  await page.getByRole('button', { name: 'Edit Evening walks' }).click()
  await page.getByLabel('Title').fill('Night walks')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Memory changed.')).toBeVisible()
  await page.goto('/reminders')
  await page.getByRole('button', { name: 'Edit Breathe' }).click()
  await expect(page.getByLabel('Time zone')).toHaveValue('Europe/Paris')
  await page.getByLabel('Time', { exact: true }).fill('21:30')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Reminder changed.')).toBeVisible()
  expect(sent).toMatchObject([{ title: 'Night walks', kind: 'fact' }, { time_of_day: '21:30', weekdays: [1], timezone: 'Europe/Paris' }])
})

test('a one-time reminder cannot be set in the past', async ({ page }) => {
  await signedIn(page, filled)
  await page.goto('/reminders')
  await page.getByLabel('Title').fill('Too late')
  await page.getByLabel('Recurrence').selectOption('once')
  await page.getByLabel('Date').fill('2020-01-01')
  await expect(page.getByText('That time has passed')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add reminder' })).toBeDisabled()
})

test('chats can be searched, and archived ones brought back', async ({ page }) => {
  let archived = true
  const chat = (id: string, title: string, gone: boolean) => ({ id, title, archived: gone, created_at: '2026-11-02T09:00:00Z', updated_at: new Date().toISOString() })
  await signedIn(page, {
    ...filled,
    'GET /chat/conversations': (route: Route) => route.fulfill({ json: [chat('c1', 'Work worries', false), chat('c2', 'Old sadness', archived)] }),
    'GET /chat/conversations/c2': { ...chat('c2', 'Old sadness', true), messages: [] },
    'PATCH /chat/conversations/c2': (route: Route) => { archived = route.request().postDataJSON().archived; return route.fulfill({ json: chat('c2', 'Old sadness', archived) }) },
  })
  await page.goto('/chat')
  await expect(page.getByLabel('Your message')).toBeVisible()
  const list = page.getByRole('button', { name: /Conversations/ })
  if (await list.isVisible()) await list.click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await page.getByLabel('Search conversations by title').fill('nothing like it')
  await expect(page.getByText('No title matches that.')).toBeVisible()
  await page.getByLabel('Search conversations by title').fill('')
  await page.getByRole('button', { name: 'Archived (1)' }).click()
  await page.getByRole('button', { name: 'Old sadness' }).click()
  await page.getByRole('button', { name: 'Conversation options' }).click()
  await page.getByRole('button', { name: 'Restore conversation' }).click()
  await expect.poll(() => archived).toBe(false)
})

test('a starter fills the box, and nothing is sent yet', async ({ page }) => {
  const calls = await signedIn(page, filled)
  await page.goto('/chat')
  await page.getByRole('button', { name: 'I feel overwhelmed' }).click()
  await expect(page.getByLabel('Your message')).toHaveValue('I feel overwhelmed')
  await expect(page.getByLabel('Your message')).toBeFocused()
  expect(calls.filter((c) => c.startsWith('POST /chat'))).toEqual([])
})

test('therapist choices stay in the address and can be cleared', async ({ page }) => {
  await signedIn(page, filled)
  await page.goto('/therapists')
  await expect(page.getByText('Test Person')).toBeVisible()
  const filters = page.getByRole('button', { name: /Filters and sorting/ })
  if (await filters.isVisible()) await filters.click()
  await page.getByLabel('Country').selectOption('IN')
  await expect(page).toHaveURL(/country=IN/)
  await page.reload()
  await expect(page.getByLabel('Country')).toHaveValue('IN')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page).toHaveURL(/therapists$/)
})

test.describe('in India', () => {
  test.use({ timezoneId: 'Asia/Kolkata' })
  test('a therapist in New York shows hours in your own time', async ({ page }) => {
    await signedIn(page, {
      ...filled,
      'GET /therapists/jo': { id: 't', slug: 'jo', full_name: 'Jo Park', title: 'Counsellor', bio: 'Hi', photo_url: null, country_code: 'US', city: null, timezone: 'America/New_York', session_price_min: null, session_price_max: null, currency: 'USD', offers_online: true, offers_in_person: false, accepts_new_clients: true, specializations: [], languages: ['en'], availability: [{ weekday: 6, start_minute: 1020, end_minute: 1140 }], verification: null, verified: true, verification_status: 'verified', contact_email: 'jo@example.com', website_url: null, disclaimer: 'Check first.' },
    })
    await page.goto('/therapists/jo')
    // Sunday 17:00 in New York is early Monday in India, half an hour later in winter.
    await expect(page.getByText(/^Mon(02:30 – 04:30|03:30 – 05:30)$/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Send an email' })).toBeInViewport()
  })
})

for (const theme of ['light', 'dark'] as const) {
  test(`inputs have an edge you can see, in ${theme}`, async ({ page }) => {
    await signedIn(page, { ...filled, 'GET /users/me': { ...user, preferences: { ...user.preferences, theme } } })
    for (const path of ['chat', 'journal', 'profile']) {
      await page.goto(`/${path}`)
      const field = page.locator('.app-content :is(input:not([type=checkbox]), textarea)').locator('visible=true').first()
      await expect(field, path).toHaveCSS('border-top-color', theme === 'light' ? 'rgb(109, 124, 117)' : 'rgb(102, 123, 114)')
    }
  })
}

/** Is the line being typed on screen, with nothing laid over it? */
const caretShows = (page: Page) => page.evaluate(() => {
  const box = document.querySelector<HTMLTextAreaElement>('#journal-how-you-feel')!
  const style = getComputedStyle(box)
  const line = parseFloat(style.lineHeight)
  const rows = box.value.split('\n').length
  const at = box.getBoundingClientRect()
  const y = at.top + parseFloat(style.paddingTop) + (rows - 0.5) * line - box.scrollTop
  return document.elementFromPoint(at.left + 20, y) === box
})

test('on a phone, the journal never hides the line being typed', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await signedIn(page, filled)
  await page.goto('/journal')
  await page.getByLabel('How you feel').focus()
  for (let n = 1; n <= 16; n++) {
    await page.keyboard.type(`line ${n}`)
    if (n % 5 === 0) await expect.poll(() => caretShows(page), `line ${n}`).toBe(true)
    await page.keyboard.press('Enter')
  }
  // Android shrinks the page when its keyboard opens.
  await page.setViewportSize({ width: 360, height: 370 })
  await page.keyboard.type('last')
  await expect.poll(() => caretShows(page)).toBe(true)
  await expect(page.getByRole('button', { name: 'Save entry' })).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.mobile-nav')).toBeHidden()
})

test('with the keyboard open, Send works and nothing covers it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 370 })
  const calls = await signedIn(page, {
    'POST /chat/message/stream': (route: Route) => route.fulfill({
      contentType: 'text/event-stream',
      body: 'event: delta\ndata: I hear you.\n\nevent: done\ndata: {"conversation_id":"c9","text":"I hear you.","risk_level":"low"}\n\n',
    }),
    'GET /chat/conversations/c9': { id: 'c9', title: 'Hi', archived: false, updated_at: '2026-11-02T09:00:00Z', messages: [
      { id: 'a', role: 'user', content: 'Hard day', risk_level: 'low' }, { id: 'b', role: 'assistant', content: 'I hear you.', risk_level: 'low' },
    ] },
  })
  await page.goto('/chat')
  await page.getByLabel('Your message').fill('Hard day')
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeInViewport({ ratio: 1 })
  await send.click()
  // Each reply is announced once, by name.
  await expect(page.getByRole('status').filter({ hasText: 'Saaya: I hear you.' })).toHaveCount(1)
  await expect(page.locator('[aria-live="polite"]')).toHaveCount(0)
  expect(calls).toContain('POST /chat/message/stream')
})

test('a new page is announced, and Tab starts inside it', async ({ page }) => {
  await signedIn(page, filled)
  await page.goto('/chat')
  await page.locator('a[href="/journal"]').locator('visible=true').first().click()
  await expect(page.getByRole('status').filter({ hasText: /^Journal$/ })).toHaveCount(1)
  await expect(page.locator('#main')).toBeFocused()
  await page.reload()
  await expect(page.getByLabel('How you feel')).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()
})

test('onboarding has no menu, and a refresh keeps the step', async ({ page }) => {
  await signedIn(page, filled)
  await page.goto('/onboarding')
  await expect(page.locator('.mobile-nav, .app-sidebar')).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue' }).click()
  // Not on "Finish", which would skip the privacy choices.
  await expect(page.getByRole('heading', { name: 'You stay in control' })).toBeFocused()
  await page.reload()
  await expect(page.getByText('Step 2 of 2')).toBeVisible()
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
        for (const el of document.querySelectorAll<HTMLElement>(':is(.app-shell, .onboarding-layout) *:not([aria-hidden=true])')) {
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
          if (own && el.offsetWidth && parseFloat(getComputedStyle(el).fontSize) < 12) found.push(`tiny: ${el.textContent?.trim().slice(0, 30)}`)
        }
        return found
      })
      // Phones zoom out to fit a page that is too wide, so innerWidth grows with it.
      if (await page.evaluate(() => document.documentElement.scrollWidth) > page.viewportSize()!.width) problems.push('scrolls sideways')
      expect(problems).toEqual([])
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([])
    })
  }
}
