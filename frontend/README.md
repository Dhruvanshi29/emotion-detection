# Emotional Wellness — Frontend

Vite + React + TypeScript + Tailwind v4 + TanStack Query + React Hook Form + Zod
+ React Router. Talks to the FastAPI backend at `VITE_API_URL` (default
`http://127.0.0.1:8000`). Leave it blank in dev to go through the Vite proxy.

## Scripts

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build
npm run test:e2e  # no backend needed, the API is mocked
```

## Pages

- `/`           — landing
- `/register`   — create account
- `/login`      — sign in
- `/chat`, `/journal`, `/voice`, `/video`, `/wellness`, `/therapists`,
  `/reminders`, `/memory`, `/privacy`, `/profile`, `/dashboard` — signed in only

## Live updates

- `src/lib/realtime.ts` keeps one connection to `GET /realtime/events` open while
  signed in. Events only say *what kind* of thing changed; React Query then
  refetches it, so no private content travels in the stream.
- `/video` reads expressions in the browser with `@vladmandic/face-api`. The
  models are served from `public/models/face`; no frame leaves the device.
- `/voice` measures loudness, pitch, and pauses in the browser. The recording is
  uploaded once, as WAV, only when you finish and transcription is configured.

## Tokens

The access token lives in memory. The refresh token is an HttpOnly cookie the
page cannot read, and is renewed once at a time across tabs (`src/lib/api.ts`).
