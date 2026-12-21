# Krikbuzz Live — Architecture

## System Overview

```text
Mobile / Desktop PWA (React 19 + Vite + Service Worker)
        │                          │
        │ HTTPS REST (/api/*)      │ WebSocket (/ws?matchId=...&since=seq)
        ▼                          ▼
┌────────────────────────────────────────────────────────┐
│           Express + ws Node.js Server (port 3000)      │
│  ┌──────────────┐  ┌────────────────┐  ┌────────────┐ │
│  │ Auth / RBAC  │  │  Match Hub     │  │ Simulator  │ │
│  │ scrypt + JWT │  │ (PubSub rooms) │  │ (2.8s loop)│ │
│  └──────┬───────┘  └───────┬────────┘  └─────┬──────┘ │
│         │                  │                 │        │
│         ▼                  ▼                 ▼        │
│  ┌──────────────────────────────────────────────────┐ │
│  │        Pure Cricket Engine (src/lib/cricket.ts)  │ │
│  └────────────────────────┬─────────────────────────┘ │
│                           ▼                           │
│  ┌──────────────────────┐   ┌───────────────────────┐ │
│  │ MongoDB (Mongoose)   │   │ Server-side Gemini AI │ │
│  │ + atomic file fallback   │ (@google/genai)       │ │
│  └──────────────────────┘   └───────────────────────┘ │
└────────────────────────────────────────────────────────┘
```

## 1. Gap-Free, Duplicate-Free Reconnect Replay

Every ball persisted for a match receives a strictly monotonically increasing integer `seq` (`1, 2, 3, ...`).

When a WebSocket client connects to `/ws?matchId=<id>&since=<lastSeq>`:

1. The server registers the socket in the match room with `replaying = true`, `lastSentSeq = since`, and an empty `buffered[]` queue.
2. Any live ball published during the replay window is appended to `buffered[]` instead of overtaking historical balls.
3. The server sends a `snapshot` message and then synchronously streams every stored ball with `seq > since` in strictly ascending order, updating `lastSentSeq`.
4. The server flushes `buffered[]`, skipping any ball with `seq <= lastSentSeq`, and flips `replaying = false`.
5. On the client (`useMatchSocket.ts`), incoming balls are idempotently merged by `seq`, and `lastSeqRef` persists across reconnects with exponential backoff.

Result: even if a fan loses signal on a train for 40 seconds or a live broadcast lands mid-replay, every missed delivery arrives in order with zero gaps and zero duplicates.

## 2. Preventing the AI from Inventing Stats

- **Ball commentary (M6a)**: Never blocks the live feed. The ball is persisted and fanned out to all WebSocket clients first (`< 5ms` local fan-out). A fire-and-forget call to `gemini-helium` receives only a compact JSON object containing the exact ball event and post-ball score. When it returns, a `commentary_update` event patches that ball in place.
- **Ask the match (M6b)**: `buildMatchFactSheet()` computes exact totals, overs (legal balls only), extras, batting/bowling tables, fall of wickets, and recent deliveries directly from the stored ball log. Gemini is instructed to answer strictly from that fact sheet and refuse anything absent (for example, external World Cup history or stadium attendance).
- **Innings summaries (G2)**: Automatically generated on innings completion using the same deterministic innings fact sheet, emitting a headline and 3 grounded highlights.

## 3. What Breaks First at 100,000 Fans (and Scaling Path)

1. **Single-process WebSocket memory & event loop (first bottleneck)**: 100k concurrent TCP/TLS sockets exceed a single Node.js instance's practical file descriptor and broadcast CPU budget.
   - *Fix*: Run a fleet of stateless WebSocket gateway pods behind an L7 load balancer, coordinated via **Redis pub/sub** (`server/pubsub.ts` already isolates the `PubSubAdapter` interface for this). A single simulator/ingest service publishes each ball once to `match:<id>`, and each gateway fans out only to its local shard of sockets (e.g., ~5k–10k per pod).
2. **Per-ball JSON serialization & GC pressure**: Recomputing `computeScorecard()` for every ball and serializing large payloads per client creates CPU spikes.
   - *Fix*: Compute and serialize the broadcast frame once per ball per match (already done in `fanOutLocal`), send delta ball payloads instead of full scorecards on every frame, and cache the latest scorecard in Redis.
3. **File-backed persistence write amplification**: Atomic JSON rewrites serialize the entire match history on flush.
   - *Fix*: Move durable storage to PostgreSQL (indexed `(match_id, seq)` unique key for balls, `(match_id, innings, over, user_id)` unique constraint for predictions) and read-through Redis cache for `balls?since=<seq>` replay bursts during reconnect storms.
4. **In-memory rate limiter**: Sliding windows inside Node memory reset per instance.
   - *Fix*: Move the 5-messages-per-10s limiter to Redis sorted sets (`ZREMRANGEBYSCORE` + `ZCARD`) or token buckets shared across API instances.
5. **Reconnection thundering herd**: If a tower blips and 20k phones reconnect at once, replay queries spike.
   - *Fix*: Add jitter to client exponential backoff, serve recent ring-buffered balls (`last 200 seq`) from Redis memory, and fall back to HTTP `GET /api/matches/:id/balls?since=<seq>` via CDN edge caching.
