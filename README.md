# Krikbuzz Live

A real-time **MERN stack** (MongoDB + Mongoose, Express, React 19, Node.js) cricket match centre featuring sub-second WebSocket fan-out, gap-free reconnect replay, over-by-over predictions, a live leaderboard, rate-limited & AI-moderated fan chat, grounded AI Q&A, wicket push alerts, and offline scorecard PWA support.

## Quick start (Setup)

```bash
npm install
cp .env.example .env   # then fill in your own local values (never commit .env)
npm run dev
```

The Express API, WebSocket hub (`/ws`), always-live `demo` ball simulator, and Vite React frontend all serve on `http://localhost:3000`.

For a production build:

```bash
npm run build
NODE_ENV=production npm start
```

## Environment variables (`.env.example`)

All configuration lives in environment variables (locally in `.env`, or in **Settings > Secrets** when hosted). `.env.example` contains placeholders only—no secrets are committed.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Optional (for AI) | — | Server-side Gemini API key (`@google/genai` Interactions API). When quota is hit or unset, Ask the Match transparently answers from the live stats engine. |
| `MONGODB_URI` | Optional | — | MongoDB Atlas or local MongoDB URI for Mongoose persistence. When omitted or unreachable, falls back cleanly to atomic JSON storage (`DATA_FILE`). |
| `APP_URL` | Optional | — | Public base URL of the running deployment. |
| `AUTH_SECRET` | Optional | Auto-generated in `data/.auth_secret` | HMAC-SHA256 signing secret for Bearer JWT tokens (set a strong random string in production). |
| `ADMIN_EMAIL` | Optional | `admin@krikbuzz.live` | Email for the seeded admin simulator account. |
| `ADMIN_PASSWORD` | Optional | `krikbuzz-admin-2026` | Password for the seeded admin simulator account (override in production). |
| `REDIS_URL` | Optional | — | Hook for multi-instance WebSocket scaling (`server/pubsub.ts`). Single-instance in-process pub/sub is active by default. |
| `DATA_FILE` | Optional | `./data/krikbuzz.json` | Atomic JSON persistence path used when `MONGODB_URI` is unset or temporarily unavailable. |

## Test logins

Incognito users can browse the live scoreboard, ball-by-ball feed, scorecard, leaderboard, chat history, and **Ask the match** immediately without logging in. Sign in to submit predictions, send fan chat messages, or access admin simulator controls.

| Role | Email | Password | Permissions |
| --- | --- | --- | --- |
| Admin | `admin@krikbuzz.live` | `krikbuzz-admin-2026` *(or `ADMIN_PASSWORD`)* | Full access, including `POST /api/matches/:id/simulate` (ball, pause, resume, reset) |
| Fan (seeded) | `rohan@demo.krikbuzz.live` | `fan-demo-2026` | Predictions, fan chat, Ask the match (`403` on simulate) |
| Fan (seeded) | `ananya@demo.krikbuzz.live` | `fan-demo-2026` | Predictions, fan chat, Ask the match (`403` on simulate) |
| Fan (seeded) | `kabir@demo.krikbuzz.live` | `fan-demo-2026` | Predictions, fan chat, Ask the match (`403` on simulate) |

You can also create a brand-new fan account via **Sign up** (`POST /api/auth/signup`); the server always enforces role `fan` and ignores any client-supplied role.

## Required API & WebSocket contract

| Method & Path | Auth | Contract |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", "stack": "MERN", "database", "pubsub", "clients", "timestamp" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { "token", "user" }` (role forced to `"fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { "token", "user" }` |
| `GET /api/auth/me` | Bearer | Current authenticated user profile |
| `POST /api/auth/forgot-password` | Public | `{ email, name }` → `200 { ok, message }` (self-contained in-app verification, rate-limited, non-enumerating, 10-min hashed 6-digit code for fan accounts) |
| `POST /api/auth/reset-password` | Public | `{ email, code, newPassword }` → `200 { ok, message }` (single-use code, max 5 tries, invalidates older tokens) |
| `GET /api/matches` | Public | `{ "matches": [...] }` (always includes live `"demo"` match + archive match) |
| `GET /api/matches/:id` | Public | Single match detail, live scorecard, latest ball, innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ "balls": [...] }` strictly ordered after `seq` |
| `GET /api/matches/:id/scorecard` | Public | Full computed scorecard and innings summaries |
| `WebSocket /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in ascending `seq` order, then pushes live JSON messages with `"type": "ball"` and increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` where `bucket` ∈ `"0-5" \| "6-10" \| "11+"`; `409` if over already started or duplicate prediction |
| `GET /api/matches/:id/predictions/me` | Bearer | Current user's predictions for the match |
| `GET /api/matches/:id/leaderboard` | Public | `{ "leaderboard": [...] }` ranked by points, exact hits, adjacent hits |
| `GET /api/matches/:id/chat` | Public | Recent match chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` → `201 { message }`; `429` over 5 messages / 10s; `422` when blocked by moderation |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ "answer": "...", "grounded": true, "source": "ai" \| "stats-engine" }` |
| `POST /api/matches/:id/simulate` | Admin Bearer | `{ action: "ball" \| "pause" \| "resume" \| "reset", ... }`; `401` unauth, `403` fan |

## Feature status

| Requirement | Status | Notes |
| --- | --- | --- |
| **M1** Auth and roles | Complete | `scrypt` password hashing with `timingSafeEqual`, HS256 Bearer JWT, server-enforced `fan` / `admin` RBAC |
| **M2** Live feed & scoreboard | Complete | Sequential `seq` balls, legal-ball overs (`x.0`–`x.5`, never `x.6`), exact run rate, extras, fall of wickets |
| **M3** Realtime & reconnect replay | Complete | Native `ws` hub at `/ws`, atomic replay buffering prevents gaps/duplicates, verified with 50 concurrent clients (`< 1s`) |
| **M4** Predictions & leaderboard | Complete | Locked once over starts (`409`), 1 per fan per over (unique DB index), scored `10` exact / `3` adjacent / `0` miss |
| **M5** Fan chat | Complete | Realtime WebSocket broadcast, sliding-window rate limit (`5 msgs / 10s` → `429`), abuse moderation (`422`) |
| **M6a** Non-blocking ball commentary | Complete | Ball broadcasts immediately (`< 5ms`); deterministic commentary always present, automatic Gemini enrichment on wickets/sixes (90s cooldown) |
| **M6b** Grounded "Ask the match" | Complete | Uses live match fact sheet only; refuses outside trivia; `gemini-3.5-flash-lite` → `gemini-helium` → transparent `stats-engine` fallback on `429` |
| **M7** Product quality | Complete | Mobile-first responsive layout, loading/empty/error states, keyboard focus, ARIA live regions |
| **G1** Multi-instance Redis pub/sub | Partial | `PubSubAdapter` interface isolated in `server/pubsub.ts`; single-process in-memory adapter runs by default (`REDIS_URL` hook ready for multi-node Redis wiring) |
| **G2** AI innings summary (3 highlights) | Complete | Auto-generated on innings completion with deterministic fallback and `seasonCycle` guard against stale updates after reset |
| **Bonus** Wicket push alerts | Complete | Browser Notification API alerts + in-app toast (guarded so initial replay never fires historical wicket toasts) |
| **Bonus** Offline scorecard PWA | Complete | `vite-plugin-pwa` manifest & service worker plus `localStorage` scorecard snapshot cache |
| **Bonus** Voice "Ask the match" | Complete | Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) microphone input |

## Tests

```bash
# Unit tests: overs, run rate, scorecard math, predictions, rate limiter, fact sheet, live-data Q&A fallback
npm test

# End-to-end contract tests (requires server running on port 3000)
# Verifies health, RBAC, 50 concurrent WS clients (< 1000ms), reconnect replay, chat 422/429, prediction locking
npm run test:contract

# Type check & production bundle
npm run lint
npm run build
```

## AI usage log

### Runtime AI in Krikbuzz Live (server-side only via `@google/genai` Interactions API)

| Feature | Model(s) | Grounding & Guardrails | Fallback |
| --- | --- | --- | --- |
| **Ask the match** (`POST /api/matches/:id/ask`) | `gemini-3.5-flash-lite` → `gemini-helium` | Receives `buildMatchFactSheet()` built strictly from stored balls; instructed never to invent stats and to refuse out-of-scope questions. `store: false`, `8s` timeout, per-model `429` circuit breaker. | Deterministic `answerFromMatchData()` (`source: "stats-engine"`) with visible UI caption when quota is exhausted or unset. |
| **Chat moderation** (`POST /api/matches/:id/chat`) | `gemini-3.5-flash-lite` | Fast abusive-pattern pre-filter plus structured JSON moderation (`allowed`, `reason`); `2.5s` timeout so rate limiting stays responsive. | Baseline regex filter returns `422` on clear abuse even if Gemini is unavailable. |
| **Ball commentary** (`server/simulator.ts`) | `gemini-3.5-flash-lite` | Automatic on key events only (wickets/sixes), max 1 call/90s with active WS clients, JSON delivery facts only, non-blocking patch via `commentary_update`. | Instant deterministic commentary generated from the ball record. |
| **Innings summary** (`server/simulator.ts`) | `gemini-3.5-flash-lite` | Triggered only on innings completion with structured JSON schema (headline + exactly 3 grounded highlights) and `seasonCycle` race guard. | Deterministic summary derived from the completed innings scorecard. |

### AI-assisted development

- Application code, tests, and documentation were developed with AI coding assistance and reviewed/verified against `tsc --noEmit`, `vite build`, unit tests (`npm test`), and end-to-end contract checks (`npm run test:contract`).
- No API keys, credentials, or runtime data files are stored in the repository (`data/` and `.env*` except `.env.example` are ignored in `.gitignore`).

## Submission verification notes

- Ensure the GitHub repository is **public** and **created after the brief unlocked**, with `data/` and `.env` excluded (already enforced in `.gitignore`).
- Before pushing, run a secret check on your working tree and git history.
- When opening the live link in an **incognito window**, verify public visibility/sharing is enabled on your host so unauthenticated fans land straight on the live `demo` match.
