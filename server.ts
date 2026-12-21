import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  buildMatchFactSheet,
  canPlacePrediction,
  computeLeaderboard,
  computeScorecard,
  SlidingWindowRateLimiter,
} from './src/lib/cricket';
import type { MatchWithSummary } from './src/lib/types';
import { askMatchQuestion, moderateChatMessage } from './server/ai';
import {
  createAuthMiddleware,
  signToken,
  toPublicUser,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth';
import { MatchWebSocketHub } from './server/hub';
import { createPubSub } from './server/pubsub';
import { BallSimulator } from './server/simulator';
import { DataStore } from './server/store';

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const isProd = process.env.NODE_ENV === 'production';

const store = new DataStore();
const pubsub = createPubSub();
const hub = new MatchWebSocketHub(store, pubsub);
const simulator = new BallSimulator(store, hub, 2800);
const chatLimiter = new SlidingWindowRateLimiter(5, 10_000);

const { requireAuth, requireAdmin } = createAuthMiddleware((id) => store.getUserById(id));

const app = express();
app.use(express.json({ limit: '1mb' }));

// --- Validation Schemas ---
const signupSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(2).max(60),
});

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
});

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]).optional(),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1).max(400),
});

const askSchema = z.object({
  question: z.string().trim().min(2).max(400),
});

const simulateSchema = z.object({
  action: z.enum(['ball', 'reset', 'pause', 'resume']).default('ball'),
  runs: z.number().int().min(0).max(6).optional(),
  isWicket: z.boolean().optional(),
  wicketType: z.enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped']).optional(),
  extraType: z.enum(['none', 'wide', 'no_ball', 'bye', 'leg_bye']).optional(),
  batter: z.string().trim().min(1).max(60).optional(),
  bowler: z.string().trim().min(1).max(60).optional(),
  commentary: z.string().trim().min(1).max(240).optional(),
});

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    stack: 'MERN',
    database: store.dbMode,
    ...(store.dbHint ? { databaseNote: store.dbHint } : {}),
    pubsub: pubsub.mode,
    clients: hub.getClientCount('demo'),
    timestamp: new Date().toISOString(),
  });
});

// --- Auth ---
app.post('/api/auth/signup', (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid signup details.', details: parsed.error.flatten() });
    return;
  }
  const { email, password, name } = parsed.data;
  if (store.getUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  // Role is strictly enforced server-side as 'fan'
  const created = store.createUser({ email, password, name, role: 'fan' });
  const publicUser = toPublicUser(created);
  const token = signToken(publicUser);
  res.status(201).json({ token, user: publicUser });
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  const { email, password } = parsed.data;
  const existing = store.getUserByEmail(email);
  if (!existing || !verifyPassword(password, existing.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const publicUser = toPublicUser(existing);
  const token = signToken(publicUser);
  res.json({ token, user: publicUser });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// --- Matches ---
app.get('/api/matches', (_req, res) => {
  const list: MatchWithSummary[] = store.getMatches().map((match) => {
    const balls = store.getBalls(match.id, 0);
    const scorecard = computeScorecard(match, balls);
    const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;
    const summaries = store.getSummaries(match.id);
    return {
      ...match,
      scorecard,
      latestBall,
      summaries,
    };
  });
  res.json({ matches: list });
});

app.get('/api/matches/:id', (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const balls = store.getBalls(match.id, 0);
  const scorecard = computeScorecard(match, balls);
  res.json({
    match: {
      ...match,
      scorecard,
      latestBall: balls.length > 0 ? balls[balls.length - 1] : null,
      summaries: store.getSummaries(match.id),
    },
  });
});

app.get('/api/matches/:id/balls', (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const rawSince = req.query.since;
  const parsedSince = typeof rawSince === 'string' ? Number.parseInt(rawSince, 10) : 0;
  const since = Number.isFinite(parsedSince) && parsedSince > 0 ? parsedSince : 0;
  const balls = store.getBalls(match.id, since);
  res.json({ balls });
});

app.get('/api/matches/:id/scorecard', (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const balls = store.getBalls(match.id, 0);
  res.json({
    scorecard: computeScorecard(match, balls),
    summaries: store.getSummaries(match.id),
  });
});

// --- Predictions & Leaderboard ---
app.post('/api/matches/:id/predictions', requireAuth, (req: AuthenticatedRequest, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide valid innings (1 or 2), over (integer), and bucket (0-5, 6-10, or 11+).',
      details: parsed.error.flatten(),
    });
    return;
  }
  const user = req.user!;
  const balls = store.getBalls(match.id, 0);
  const scorecard = computeScorecard(match, balls);
  const innings: 1 | 2 = parsed.data.innings ?? scorecard.currentInnings;
  const over = parsed.data.over;

  const check = canPlacePrediction(
    match,
    balls,
    store.getPredictions(match.id),
    user.id,
    innings,
    over,
  );
  if (!check.ok) {
    res.status(check.status).json({ error: check.error });
    return;
  }

  const created = store.addPrediction({
    matchId: match.id,
    userId: user.id,
    userName: user.name,
    innings,
    over,
    bucket: parsed.data.bucket,
  });

  const leaderboard = computeLeaderboard(store.getPredictions(match.id));
  res.status(201).json({ prediction: created, leaderboard });
});

app.get('/api/matches/:id/predictions/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  res.json({ predictions: store.getUserPredictions(match.id, req.user!.id) });
});

app.get('/api/matches/:id/leaderboard', (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const leaderboard = computeLeaderboard(store.getPredictions(match.id));
  res.json({ leaderboard });
});

// --- Fan Chat (Rate Limit + AI Moderation) ---
app.get('/api/matches/:id/chat', (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  res.json({ messages: store.getChat(match.id, 80) });
});

app.post('/api/matches/:id/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message text must be between 1 and 400 characters.' });
    return;
  }

  const user = req.user!;
  const rateCheck = chatLimiter.check(`${user.id}:${match.id}`);
  if (!rateCheck.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(rateCheck.retryAfterMs / 1000)));
    res.status(429).json({
      error: `Rate limit exceeded (max 5 messages per 10 seconds). Try again in ${Math.ceil(rateCheck.retryAfterMs / 1000)}s.`,
      retryAfterMs: rateCheck.retryAfterMs,
    });
    return;
  }

  const moderation = await moderateChatMessage(parsed.data.text);
  if (!moderation.allowed) {
    res.status(422).json({
      error: moderation.reason || 'Message blocked by AI moderation.',
      reason: moderation.reason,
      moderated: true,
    });
    return;
  }

  const message = store.appendChat(match.id, {
    matchId: match.id,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    text: parsed.data.text,
  });

  await hub.broadcast(match.id, {
    type: 'chat',
    matchId: match.id,
    message,
  });

  res.status(201).json({ message, remainingInWindow: rateCheck.remaining });
});

// --- Ask the Match (Grounded AI Q&A) ---
app.post('/api/matches/:id/ask', async (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a question (at least 2 characters).' });
    return;
  }
  const balls = store.getBalls(match.id, 0);
  const factSheet = buildMatchFactSheet(match, balls);

  try {
    const result = await askMatchQuestion(parsed.data.question, factSheet, match, balls);
    res.json({
      answer: result.answer,
      grounded: result.grounded,
      source: result.source,
      ...(result.note ? { note: result.note } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to answer right now.';
    const status = msg.includes('not configured') ? 503 : msg.includes('rejected') ? 401 : 502;
    res.status(status).json({ error: msg });
  }
});

// --- Admin Simulator Control ---
app.post('/api/matches/:id/simulate', requireAdmin, async (req: AuthenticatedRequest, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = simulateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulation parameters.', details: parsed.error.flatten() });
    return;
  }

  const { action, ...opts } = parsed.data;
  if (action === 'pause') {
    const updated = store.updateMatch(match.id, { paused: true });
    res.json({ status: 'paused', match: updated });
    return;
  }
  if (action === 'resume') {
    const updated = store.updateMatch(match.id, { paused: false });
    res.json({ status: 'running', match: updated });
    return;
  }
  if (action === 'reset') {
    const updated = await simulator.resetMatch(match.id);
    res.json({ status: 'reset', match: updated });
    return;
  }

  const ball = await simulator.deliverNextBall(match.id, opts);
  if (!ball) {
    res.status(409).json({ error: 'Match is completed. Reset the match to simulate new deliveries.' });
    return;
  }
  const scorecard = computeScorecard(match, store.getBalls(match.id, 0));
  res.status(201).json({ ball, scorecard });
});

// --- Attach Vite or static assets ---
async function start() {
  const server = http.createServer(app);
  hub.attach(server);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Initialize MongoDB (via Mongoose) when MONGODB_URI is set, then start simulator
  await store.init();
  simulator.start();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[krikbuzz] MERN server listening on http://localhost:${PORT} (DB: ${store.dbMode}, WebSocket: /ws)`,
    );
  });

  const shutdown = () => {
    simulator.stop();
    hub.close();
    void store.close().finally(() => {
      server.close(() => process.exit(0));
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

void start();
