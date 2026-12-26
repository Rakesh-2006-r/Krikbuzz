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
import { buildBallsForManualScore, parseOversToLegalBalls } from './src/lib/scoreBuilder';
import type { AdminMatchSummary, AdminUserSummary, MatchWithSummary } from './src/lib/types';
import { askMatchQuestion, moderateChatMessage } from './server/ai';
import {
  createAuthMiddleware,
  generateResetCode,
  hashResetCode,
  signToken,
  toPublicUser,
  verifyPassword,
  verifyResetCode,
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
const forgotEmailLimiter = new SlidingWindowRateLimiter(3, 10 * 60_000);
const forgotIpLimiter = new SlidingWindowRateLimiter(10, 10 * 60_000);
const resetAttemptLimiter = new SlidingWindowRateLimiter(5, 10 * 60_000);

interface PendingReset {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}
const pendingResets = new Map<string, PendingReset>();
const RESET_TTL_MS = 10 * 60_000;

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

const forgotPasswordSchema = z.object({
  email: z.string().email().max(160),
  name: z.string().trim().min(2).max(60),
});

const resetPasswordSchema = z.object({
  email: z.string().email().max(160),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit reset code.'),
  newPassword: z.string().min(6).max(128),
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

const adminMatchPatchSchema = z.object({
  title: z.string().trim().min(3).max(80).optional(),
  series: z.string().trim().min(2).max(80).optional(),
  venue: z.string().trim().min(2).max(100).optional(),
  toss: z.string().trim().min(3).max(140).optional(),
});

const adminAnnounceSchema = z.object({
  text: z.string().trim().min(2).max(320),
});

const adminRoleSchema = z.object({
  role: z.enum(['fan', 'admin']),
});

const manualInningsSchema = z.object({
  runs: z.number().int().min(0).max(999),
  wickets: z.number().int().min(0).max(10),
  overs: z.string().trim().regex(/^\d+(\.\d)?$/, 'Use overs format like 10.3'),
});

const adminCreateMatchSchema = z.object({
  teamAName: z.string().trim().min(2).max(40),
  teamACode: z.string().trim().min(2).max(5),
  teamBName: z.string().trim().min(2).max(40),
  teamBCode: z.string().trim().min(2).max(5),
  series: z.string().trim().min(2).max(80).default('Custom Match Series'),
  venue: z.string().trim().min(2).max(100).default('National Cricket Stadium'),
  format: z.string().trim().min(2).max(24).default('T20'),
  totalOvers: z.number().int().min(1).max(50).default(20),
  toss: z.string().trim().max(140).optional(),
  status: z.enum(['live', 'upcoming', 'completed']).default('live'),
  teamAPlayers: z.string().max(400).optional(),
  teamBPlayers: z.string().max(400).optional(),
  innings1: manualInningsSchema.optional(),
  innings2: manualInningsSchema.optional(),
});

const adminUpdateScoreSchema = z.object({
  innings1: manualInningsSchema,
  innings2: manualInningsSchema.optional(),
  status: z.enum(['live', 'upcoming', 'completed']).optional(),
});

function buildDefaultPlayers(code: string, customCsv?: string): { players: string[]; bowlers: string[] } {
  const cleaned = (customCsv || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 11);
  if (cleaned.length >= 2) {
    return {
      players: cleaned,
      bowlers: cleaned.slice(-Math.min(5, cleaned.length)),
    };
  }
  const players = Array.from({ length: 11 }, (_, i) => `${code} Player ${i + 1}`);
  return {
    players,
    bowlers: players.slice(6, 11),
  };
}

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

app.post('/api/auth/forgot-password', (req, res) => {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter both your email address and display name.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const normalizedName = parsed.data.name.trim().toLowerCase();
  const ipKey = req.ip || 'unknown';
  const ipCheck = forgotIpLimiter.check(ipKey);
  const emailCheck = forgotEmailLimiter.check(normalizedEmail);
  if (!ipCheck.allowed || !emailCheck.allowed) {
    res.status(429).json({
      error: 'Too many reset requests. Please wait a few minutes before trying again.',
    });
    return;
  }

  // Prune expired reset codes opportunistically
  const now = Date.now();
  for (const [k, entry] of pendingResets.entries()) {
    if (entry.expiresAt <= now) pendingResets.delete(k);
  }

  const genericMessage =
    'If a fan account matches that email and display name, your one-time 6-digit reset code is ready.';
  const user = store.getUserByEmail(normalizedEmail);

  // Never disclose account existence; never allow self-service reset of admin accounts
  if (!user || user.role === 'admin' || user.name.trim().toLowerCase() !== normalizedName) {
    res.json({ ok: true, message: genericMessage });
    return;
  }

  const code = generateResetCode();
  pendingResets.set(normalizedEmail, {
    codeHash: hashResetCode(code),
    expiresAt: now + RESET_TTL_MS,
    attempts: 0,
  });

  res.json({
    ok: true,
    message: genericMessage,
    resetCode: code,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Provide email, 6-digit code, and new password (6+ chars).',
    });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const limit = resetAttemptLimiter.check(normalizedEmail);
  if (!limit.allowed) {
    res.status(429).json({
      error: 'Too many reset attempts. Please wait a few minutes and request a new code.',
    });
    return;
  }

  const pending = pendingResets.get(normalizedEmail);
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingResets.delete(normalizedEmail);
    res.status(400).json({ error: 'Invalid or expired reset code. Please request a new code.' });
    return;
  }

  if (pending.attempts >= 5) {
    pendingResets.delete(normalizedEmail);
    res.status(400).json({ error: 'Too many invalid attempts. Please request a new reset code.' });
    return;
  }

  if (!verifyResetCode(parsed.data.code, pending.codeHash)) {
    pending.attempts += 1;
    if (pending.attempts >= 5) {
      pendingResets.delete(normalizedEmail);
    }
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }

  const user = store.getUserByEmail(normalizedEmail);
  pendingResets.delete(normalizedEmail); // Single-use token
  if (!user || user.role === 'admin') {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }

  store.updateUserPassword(user.id, parsed.data.newPassword);
  res.json({
    ok: true,
    message: 'Password updated successfully. You can now sign in with your new password.',
  });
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

// --- Admin Control Centre APIs (strictly requireAdmin) ---
app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const matchId = typeof req.query.matchId === 'string' && req.query.matchId.trim()
    ? req.query.matchId.trim()
    : 'demo';
  const match = store.getMatch(matchId) || store.getMatch('demo');
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }

  const balls = store.getBalls(match.id, 0);
  const scorecard = computeScorecard(match, balls);
  const matchPredictions = store.getPredictions(match.id);
  const pendingPredictions = matchPredictions.filter((p) => p.status === 'pending').length;
  const recentChat = store.getChat(match.id, 60);

  const allPredictions = store.getAllPredictions();
  const allChatByMatch = store.getAllChat();
  const predCounts = new Map<string, number>();
  for (const p of allPredictions) {
    predCounts.set(p.userId, (predCounts.get(p.userId) ?? 0) + 1);
  }
  const chatCounts = new Map<string, number>();
  for (const msgs of Object.values(allChatByMatch)) {
    for (const m of msgs) {
      chatCounts.set(m.userId, (chatCounts.get(m.userId) ?? 0) + 1);
    }
  }

  const users: AdminUserSummary[] = store.getUsers().map((u) => ({
    ...toPublicUser(u),
    predictionsCount: predCounts.get(u.id) ?? 0,
    chatCount: chatCounts.get(u.id) ?? 0,
  }));

  const battingSquad = scorecard.currentInnings === 1 ? match.teamA.players : match.teamB.players;
  const bowlingSquad = scorecard.currentInnings === 1 ? match.teamB.bowlers : match.teamA.bowlers;

  const matchesSummary: AdminMatchSummary[] = store.getMatches().map((m) => {
    const mBalls = store.getBalls(m.id, 0);
    const mSc = computeScorecard(m, mBalls);
    const inn1 = mSc.innings[0];
    const inn2 = mSc.innings[1] ?? null;
    const scoreLine = inn2
      ? `${inn1.battingTeamCode} ${inn1.runs}/${inn1.wickets} (${inn1.overs}) · ${inn2.battingTeamCode} ${inn2.runs}/${inn2.wickets} (${inn2.overs})`
      : `${inn1.battingTeamCode} ${inn1.runs}/${inn1.wickets} (${inn1.overs})`;
    return {
      id: m.id,
      title: m.title,
      series: m.series,
      venue: m.venue,
      format: m.format,
      totalOvers: m.totalOvers,
      status: m.status,
      isSimulated: m.isSimulated,
      teamACode: m.teamA.code,
      teamBCode: m.teamB.code,
      scoreLine,
      innings1: { runs: inn1.runs, wickets: inn1.wickets, overs: inn1.overs },
      innings2: inn2 ? { runs: inn2.runs, wickets: inn2.wickets, overs: inn2.overs } : null,
    };
  });

  res.json({
    match,
    matches: matchesSummary,
    stats: {
      connectedViewers: hub.getClientCount(match.id),
      database: store.dbMode,
      pubsub: pubsub.mode,
      totalBalls: balls.length,
      lastSeq: scorecard.lastSeq,
      totalPredictions: matchPredictions.length,
      pendingPredictions,
      totalChatMessages: recentChat.length,
      totalUsers: users.length,
      adminCount: users.filter((u) => u.role === 'admin').length,
    },
    users,
    recentChat: [...recentChat].reverse(),
    activeSquad: {
      batters: battingSquad,
      bowlers: bowlingSquad,
      striker: scorecard.striker,
      nonStriker: scorecard.nonStriker,
      currentBowler: scorecard.currentBowler,
    },
  });
});

app.post('/api/admin/matches', requireAdmin, async (req, res) => {
  const parsed = adminCreateMatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid match details.',
    });
    return;
  }

  const d = parsed.data;
  const maxLegal = d.totalOvers * 6;
  if (d.innings1) {
    const l1 = parseOversToLegalBalls(d.innings1.overs);
    if (l1 === null || l1 > maxLegal) {
      res.status(400).json({
        error: `Innings 1 overs must be valid (0.0 to ${d.totalOvers}.0, balls .0-.5).`,
      });
      return;
    }
  }
  if (d.innings2) {
    const l2 = parseOversToLegalBalls(d.innings2.overs);
    if (l2 === null || l2 > maxLegal) {
      res.status(400).json({
        error: `Innings 2 overs must be valid (0.0 to ${d.totalOvers}.0, balls .0-.5).`,
      });
      return;
    }
  }

  const codeA = d.teamACode.toUpperCase();
  const codeB = d.teamBCode.toUpperCase();
  const slugBase = `${codeA}-vs-${codeB}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const id = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;
  const squadA = buildDefaultPlayers(codeA, d.teamAPlayers);
  const squadB = buildDefaultPlayers(codeB, d.teamBPlayers);

  const matchInfo = {
    id,
    title: `${d.teamAName} vs ${d.teamBName}`,
    series: d.series,
    venue: d.venue,
    format: d.format,
    totalOvers: d.totalOvers,
    teamA: {
      code: codeA,
      name: d.teamAName,
      color: '#1D4ED8',
      players: squadA.players,
      bowlers: squadA.bowlers,
    },
    teamB: {
      code: codeB,
      name: d.teamBName,
      color: '#B45309',
      players: squadB.players,
      bowlers: squadB.bowlers,
    },
    status: d.status,
    toss: d.toss?.trim() || `${d.teamAName} won the toss and elected to bat first`,
    isSimulated: false,
    seasonCycle: 1,
    paused: true,
    updatedAt: new Date().toISOString(),
  };

  const initialBalls = d.innings1
    ? buildBallsForManualScore(matchInfo, d.innings1, d.innings2)
    : [];

  store.createMatch(matchInfo, initialBalls);
  await hub.broadcastAll({ type: 'matches_changed', matchId: id });
  res.status(201).json({
    match: matchInfo,
    scorecard: computeScorecard(matchInfo, initialBalls),
  });
});

app.post('/api/admin/matches/:id/score', requireAdmin, async (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = adminUpdateScoreSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Provide valid score values.',
    });
    return;
  }
  const maxLegal = match.totalOvers * 6;
  const l1 = parseOversToLegalBalls(parsed.data.innings1.overs);
  if (l1 === null || l1 > maxLegal) {
    res.status(400).json({
      error: `Innings 1 overs must be between 0.0 and ${match.totalOvers}.0 (balls .0-.5).`,
    });
    return;
  }
  if (parsed.data.innings2) {
    const l2 = parseOversToLegalBalls(parsed.data.innings2.overs);
    if (l2 === null || l2 > maxLegal) {
      res.status(400).json({
        error: `Innings 2 overs must be between 0.0 and ${match.totalOvers}.0 (balls .0-.5).`,
      });
      return;
    }
  }

  const balls = buildBallsForManualScore(match, parsed.data.innings1, parsed.data.innings2);
  const updated = store.replaceMatchBalls(match.id, balls, parsed.data.status)!;
  const scorecard = computeScorecard(updated, balls);

  await hub.broadcast(match.id, {
    type: 'match_reset',
    matchId: match.id,
    match: updated,
    scorecard,
  });
  for (const b of balls) {
    await hub.broadcastBall(match.id, b);
  }
  await hub.broadcastAll({ type: 'matches_changed', matchId: match.id });

  res.json({ match: updated, scorecard });
});

app.delete('/api/admin/matches/:id', requireAdmin, async (req, res) => {
  if (req.params.id === 'demo') {
    res.status(400).json({ error: 'The always-live demo match cannot be deleted.' });
    return;
  }
  const deleted = store.deleteMatch(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  await hub.broadcastAll({ type: 'matches_changed', matchId: req.params.id });
  res.json({ ok: true, id: req.params.id });
});

app.patch('/api/admin/matches/:id/info', requireAdmin, async (req, res) => {
  const parsed = adminMatchPatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid match details provided.' });
    return;
  }
  const patch = Object.fromEntries(
    Object.entries(parsed.data).filter(([, v]) => v !== undefined),
  );
  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: 'Provide at least one field to update.' });
    return;
  }
  const updated = store.updateMatch(req.params.id, patch);
  if (!updated) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  await hub.broadcast(updated.id, {
    type: 'match_updated',
    matchId: updated.id,
    match: updated,
  });
  res.json({ match: updated });
});

app.post('/api/admin/matches/:id/announce', requireAdmin, async (req: AuthenticatedRequest, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = adminAnnounceSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Announcement text must be 2 to 320 characters.' });
    return;
  }
  const adminUser = req.user!;
  const message = store.appendChat(match.id, {
    matchId: match.id,
    userId: adminUser.id,
    userName: adminUser.name,
    userRole: 'admin',
    text: parsed.data.text,
  });
  await hub.broadcast(match.id, {
    type: 'chat',
    matchId: match.id,
    message,
  });
  res.status(201).json({ message });
});

app.delete('/api/admin/matches/:id/chat/:messageId', requireAdmin, async (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const deleted = store.deleteChatMessage(match.id, req.params.messageId);
  if (!deleted) {
    res.status(404).json({ error: 'Chat message not found.' });
    return;
  }
  await hub.broadcast(match.id, {
    type: 'chat_deleted',
    matchId: match.id,
    messageId: req.params.messageId,
  });
  res.json({ ok: true, messageId: req.params.messageId });
});

app.post('/api/admin/matches/:id/chat/clear', requireAdmin, async (req, res) => {
  const match = store.getMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const removed = store.clearChat(match.id);
  await hub.broadcast(match.id, {
    type: 'chat_cleared',
    matchId: match.id,
  });
  res.json({ ok: true, removed });
});

app.patch('/api/admin/users/:userId/role', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = adminRoleSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Role must be either fan or admin.' });
    return;
  }
  if (req.user?.id === req.params.userId && parsed.data.role !== 'admin') {
    res.status(400).json({ error: 'You cannot remove your own admin role.' });
    return;
  }
  const updated = store.updateUserRole(req.params.userId, parsed.data.role);
  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: toPublicUser(updated) });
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
