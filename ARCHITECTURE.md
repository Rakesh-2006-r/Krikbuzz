# Krikbuzz Live — Architecture

## 1. System Diagram

```text
  Mobile / Desktop PWA (React 19 + Vite + vite-plugin-pwa Service Worker)
        │                                       │
        │ HTTPS REST (/api/*)                   │ WebSocket (/ws?matchId=<id>&since=<seq>)
        │ Offline cache (localStorage + SW)     │ Exponential backoff + seq replay
        ▼                                       ▼
┌──────────────────────────────────────────────────────────────────────┐
│              Express + ws Node.js Server (port 3000)                 │
│                                                                      │
│  ┌────────────────┐   ┌──────────────────┐   ┌────────────────────┐  │
│  │ Auth / RBAC    │   │ Match WS Hub     │   │ Ball Simulator     │  │
│  │ scrypt + JWT   │   │ PubSub rooms     │   │ demo (2.8s loop)   │  │
│  │ fan / admin    │   │ replay buffer    │   │ seasonCycle guard  │  │
│  └───────┬────────┘   └────────┬─────────┘   └─────────┬──────────┘  │
│          │                     │                       │             │
│          │   ┌─────────────────┴───────────────────┐   │             │
│          └──►│   Rate Limiter (5 msgs / 10s)       │◄──┘             │
│              │   Pure Cricket Engine               │                 │
│              │   (src/lib/cricket.ts)              │                 │
│              │   - scorecard, overs, RR, extras    │                 │
│              │   - prediction lock & scoring       │                 │
│              │   - buildMatchFactSheet()           │                 │
│              │   - answerFromMatchData()           │                 │
│              └──────────┬───────────────────┬──────┘                 │
│                         │                   │                        │
│                         ▼                   ▼                        │
│  ┌─────────────────────────────┐   ┌──────────────────────────────┐  │
│  │ MongoDB via Mongoose        │   │ Server-side Gemini AI        │  │
│  │ (bufferCommands: false)     │   │ (@google/genai Interactions) │  │
│  │ + atomic JSON fallback      │   │ - gemini-3.5-flash-lite      │  │
│  │   (data/krikbuzz.json)      │   │ - gemini-helium fallback     │  │
│  └─────────────────────────────┘   │ - 429 cooldown circuit breaker│  │
│                                    └──────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. Data Model

All persistent entities are modeled with **Mongoose** (`server/models.ts`) and mirrored identically in the atomic JSON fallback store (`server/store.ts`) when `MONGODB_URI` is unset or unreachable. `mongoose.set('bufferCommands', false)` ensures disconnected states never hang writes.

| Collection | Key Fields | Indexes & Guarantees |
| --- | --- | --- |
| `users` | `id`, `email`, `name`, `role` (`"fan" \| "admin"`), `passwordHash` (`salt:scrypt`), `createdAt` | Unique on `id`; unique lowercase `email` |
| `matches` | `id`, `title`, `series`, `venue`, `format`, `totalOvers`, `teamA`, `teamB`, `status`, `toss`, `isSimulated`, `seasonCycle`, `paused`, `updatedAt` | Unique on `id` |
| `balls` | `seq`, `matchId`, `innings` (`1 \| 2`), `over`, `ballInOver`, `overDisplay`, `batter`, `nonStriker`, `bowler`, `runsOffBat`, `extraRuns`, `totalRuns`, `extraType`, `isLegal`, `isWicket`, `wicketType?`, `dismissedBatter?`, `fielder?`, `commentary`, `commentarySource`, `timestamp` | Unique compound `{ matchId: 1, seq: 1 }` guarantees strict ordering and prevents duplicate deliveries |
| `predictions` | `id`, `matchId`, `userId`, `userName`, `innings`, `over`, `bucket` (`"0-5" \| "6-10" \| "11+"`), `status` (`"pending" \| "scored"`), `actualRuns?`, `actualBucket?`, `pointsAwarded?`, `createdAt`, `scoredAt?` | Unique on `id`; unique compound `{ matchId: 1, innings: 1, over: 1, userId: 1 }` enforces at most one prediction per fan per over |
| `chatmessages` | `id`, `matchId`, `userId`, `userName`, `userRole`, `text`, `timestamp` | Unique on `id`; compound `{ matchId: 1, timestamp: -1 }` for fast recent chat loads |
| `inningssummaries` | `id`, `matchId`, `innings`, `battingTeam`, `finalScore`, `headline`, `highlights` (3 strings), `source` (`"ai" \| "system"`), `createdAt` | Unique on `id`; unique compound `{ matchId: 1, innings: 1 }` |

### Derived State (Single Source of Truth)

Scorecards are never manually incremented and risk drifting. `computeScorecard(match, balls)` in `src/lib/cricket.ts` deterministically derives runs, wickets, legal-ball overs (`Math.floor(legalBalls / 6) + '.' + (legalBalls % 6)`), run rate, extras, fall of wickets, batters/bowlers tables, target, required run rate, and current crease batters strictly from the ordered ball log.

## 3. Gap-Free, Duplicate-Free Reconnect Replay

Every ball persisted for a match receives a strictly monotonically increasing integer `seq` (`1, 2, 3, ...`).

When a WebSocket client connects to `/ws?matchId=<id>&since=<lastSeq>`:

1. The server registers the socket in the match room with `replaying = true`, `lastSentSeq = since`, and an empty `buffered[]` queue.
2. Any live ball published during the replay window is appended to `buffered[]` instead of overtaking historical balls.
3. The server sends a `snapshot` message and then synchronously streams every stored ball with `seq > since` in strictly ascending order, updating `lastSentSeq`.
4. The server flushes `buffered[]`, skipping any ball with `seq <= lastSentSeq`, and flips `replaying = false`.
5. On the client (`src/hooks/useMatchSocket.ts`), incoming balls are idempotently merged by `seq`, and `lastSeqRef` persists across reconnects with exponential backoff. Historical replay balls also suppress wicket push alerts so reconnecting fans never get spammed with stale alerts.

Result: even if a fan loses signal on a train and a live broadcast lands mid-replay, every missed delivery arrives in order with zero gaps and zero duplicates.

## 4. Preventing the AI from Inventing Stats

- **Non-blocking ball commentary (M6a)**: Every delivery is stored and fanned out over WebSocket immediately (`< 5ms` local fan-out) with crisp deterministic commentary. Automatic Gemini enrichment runs fire-and-forget on wickets/sixes only (90s cooldown, active listeners only), passing a compact Delivery JSON and patching the ball later via `commentary_update`.
- **Ask the match (M6b)**: `buildMatchFactSheet()` generates exact totals, overs (legal balls only), extras, batting/bowling figures, fall of wickets, and recent deliveries directly from the stored ball log. Gemini (`gemini-3.5-flash-lite` with `gemini-helium` fallback, `store: false`, `8s` timeout) is instructed to answer strictly from that fact sheet and refuse anything absent (such as past World Cup winners or stadium attendance).
- **Rate-limit resilience**: When a model returns `429` / `RESOURCE_EXHAUSTED`, a per-model cooldown circuit breaker (`quotaBlockedUntil`) prevents repeated retries against the exhausted model. If all models are quota-limited or unavailable, `answerFromMatchData()` serves an exact, deterministic answer from the live scorecard (and strictly refuses out-of-scope trivia), explicitly tagged `source: "stats-engine"` with a UI note so the app never claims a fallback answer came from Gemini.
- **Innings summaries (G2)**: Generated asynchronously when an innings finishes using the deterministic innings fact sheet and protected by a `seasonCycle` guard so slow responses from a previous match cycle can never overwrite a newly reset match.

## 5. Key Trade-offs

| Decision | Chosen Approach | Alternative Considered | Rationale & Trade-off |
| --- | --- | --- | --- |
| **Database & fallback** | MongoDB (Mongoose) + atomic JSON fallback when disconnected | Hard-fail startup without MongoDB | Keeps full MERN persistence with unique indexes when MongoDB Atlas/local is reachable, while still booting reliably if an Atlas IP whitelist blocks an ephemeral container. Trade-off: in-memory state + JSON fallback is single-process only. |
| **Pub/Sub fan-out** | `PubSubAdapter` interface defaulting to `InProcessPubSub` | Mandatory Redis dependency | Zero extra infra required for local/single-node evaluation while preserving a clean swap-in boundary (`server/pubsub.ts`) for horizontal Redis pub/sub scaling. |
| **Ball commentary quota** | Deterministic instant commentary; automatic Gemini enrichment on wickets/sixes (90s cooldown) | Calling Gemini on every 2.8s ball | Calling an LLM ~21 times/min burns a 20/day free-tier quota in under a minute and starves interactive Q&A and moderation. Key-event throttling keeps the live feed instant and reserves quota for fan interactions. |
| **Ask the match on `429`** | `gemini-3.5-flash-lite` → `gemini-helium` → transparent `stats-engine` (`answerFromMatchData`) | Return HTTP `429` / `502` error screen | Preserves live match usability during free-tier quota resets while staying 100% honest via `source: "stats-engine"` and a subtle caption. Missing/rejected API keys still surface explicitly. |
| **Auth token storage** | HS256 Bearer JWT stored in `localStorage` | HttpOnly SameSite cookies | Directly satisfies the required contract (`Authorization: Bearer <token>`) for curl/contract test scripts and works reliably inside cross-origin preview iframes. Trade-off: cookies offer stronger XSS isolation when Bearer headers aren't required. |
| **Demo match format** | Looping 6-over (`T6`) match at 2.8s/ball | 20-over (`T20`) match | Fans and evaluators can witness full innings completions, prediction scoring, innings summaries, chase pressure, and automatic resets within minutes. |

## 6. What Breaks First at 100,000 Fans (and Scaling Path)

1. **Single-process WebSocket memory & event loop (first bottleneck)**: 100k concurrent TCP/TLS sockets exceed one Node.js process's practical file-descriptor and broadcast CPU budget.
   - *Fix*: Run stateless WebSocket gateway pods behind an L7 load balancer coordinated via **Redis pub/sub** implementing `PubSubAdapter` in `server/pubsub.ts`. One ingest/simulator publishes each ball once to `match:<id>`, and each gateway fans out only to its local shard (~5k–10k sockets/pod).
2. **Per-ball JSON serialization & GC pressure**: Recomputing scorecards and serializing payloads per client spikes CPU.
   - *Fix*: Serialize the broadcast frame once per ball per match (already done in `fanOutLocal`), transmit compact ball deltas, and cache the latest computed scorecard in Redis.
3. **Database hot-partition & write amplification**: Atomic JSON rewrites don't scale horizontally, and a single match document can become hot on MongoDB.
   - *Fix*: Run sharded MongoDB with compound unique index `{ matchId: 1, seq: 1 }` for balls and `{ matchId: 1, innings: 1, over: 1, userId: 1 }` for predictions, using a Redis ring buffer for the latest ~200 deliveries to absorb reconnect bursts without hitting MongoDB directly.
4. **In-memory rate limiter**: `SlidingWindowRateLimiter` resets per Node instance.
   - *Fix*: Move the 5-messages-per-10s sliding window to Redis sorted sets (`ZREMRANGEBYSCORE` + `ZCARD`) shared across API nodes.
5. **Reconnection thundering herd**: If a mobile tower blips and 20k phones reconnect at once, replay requests spike simultaneously.
   - *Fix*: Add jitter to client exponential backoff, serve `GET /api/matches/:id/balls?since=<seq>` from CDN/Redis edge caches, and cap concurrent WS replay bursts per gateway pod.
