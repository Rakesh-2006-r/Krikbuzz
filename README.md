# Krikbuzz Live

A real-time **MERN stack** (MongoDB + Mongoose, Express, React, Node.js) cricket match centre with ball-by-ball WebSocket fan-out, gap-free reconnect replay, over predictions, live leaderboard, moderated fan chat, grounded AI commentary & Q&A, wicket push alerts, and offline scorecard PWA support.

## Quick start

```bash
npm install
npm run dev
```

The Express API, WebSocket hub (`/ws`), ball simulator, and Vite React frontend all run on `http://localhost:3000`.

### Environment variables

Copy `.env.example` to `.env` locally (or configure secrets in **Settings > Secrets**):

- `MONGODB_URI` — MongoDB Atlas or local MongoDB connection string (activates Mongoose persistence with unique compound indexes on `{ matchId, seq }` for balls and `{ matchId, innings, over, userId }` for predictions). When omitted, the server automatically falls back to durable atomic JSON storage at `./data/krikbuzz.json` so the app remains runnable.
- `GEMINI_API_KEY` — Gemini API key for server-side commentary, chat moderation, Ask the Match, and innings summaries (`gemini-helium` via `@google/genai` Interactions API).
- `AUTH_SECRET` — optional HMAC-SHA256 secret for Bearer JWT signing. If omitted in dev, a cryptographic secret is generated and persisted under `data/.auth_secret`.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — optional credentials for the seeded admin simulator account (defaults: `admin@krikbuzz.live` / `krikbuzz-admin-2026`).
- `REDIS_URL` — optional Redis URL hook for horizontal multi-instance WebSocket scaling (see `ARCHITECTURE.md`).
- `DATA_FILE` — optional fallback file path when `MONGODB_URI` is unset (default: `./data/krikbuzz.json`).

## API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `201 { token, user }` (always role `fan`)
- `POST /api/auth/login` `{ email, password }` → `200 { token, user }`
- `GET /api/matches` → `{ matches: [...] }`
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }` strictly ordered after `seq`
- `WebSocket /ws?matchId=<id>&since=<seq>` → pushes JSON messages containing `"type": "ball"` and increasing integer `"seq"`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (Bearer token required; `bucket` ∈ `0-5 | 6-10 | 11+`; locked once over starts; 1 per fan per over)
- `GET /api/matches/:id/leaderboard` → `{ leaderboard: [...] }`
- `POST /api/matches/:id/chat` `{ text }` (Bearer token required; 5 messages / 10 seconds → `429`; abusive language → `422`)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer, grounded }`
- `POST /api/matches/:id/simulate` (Admin Bearer token required; `401` unauth, `403` fan)

## Tests

```bash
# Fast unit tests for cricket math, predictions, rate limiter, and fact sheet
npm test

# End-to-end contract test (against running server on port 3000)
# Includes 50 concurrent WebSocket clients latency (< 1000ms) and reconnect replay
npm run test:contract
```

## Features

- **Live Scoreboard & Ball-by-Ball Feed** driven by an always-live simulator on match `demo` (one ball every 2.8 seconds, looping cleanly through 6-over innings and full resets).
- **Predictions & Leaderboard** awarding `10` pts for an exact bucket, `3` pts for an adjacent bucket, and `0` otherwise.
- **Moderated Fan Chat** with real-time WebSocket broadcast, sliding-window rate limiting, and AI moderation.
- **AI Match Centre** powered server-side by Gemini: non-blocking 1-line commentary, strictly grounded "Ask the Match" (refuses out-of-scope trivia), and 3-highlight innings summaries.
- **Bonus**: browser push alerts for wickets, offline-cached PWA scorecard (`vite-plugin-pwa` + `localStorage` snapshot), and Voice "Ask the Match" via Web Speech API.
