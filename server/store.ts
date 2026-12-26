import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  MatchInfo,
  PredictionRecord,
  StoredUser,
  TeamInfo,
} from '../src/lib/types';
import { hashPassword } from './auth';
import {
  BallModel,
  ChatMessageModel,
  InningsSummaryModel,
  MatchModel,
  PredictionModel,
  UserModel,
} from './models';

// Never silently buffer Mongoose operations when disconnected from MongoDB
mongoose.set('bufferCommands', false);

export interface DatabaseState {
  version: number;
  users: StoredUser[];
  matches: MatchInfo[];
  balls: Record<string, BallEvent[]>;
  predictions: PredictionRecord[];
  chat: Record<string, ChatMessage[]>;
  summaries: Record<string, InningsSummary[]>;
}

const INDIA_TEAM: TeamInfo = {
  code: 'IND',
  name: 'India',
  color: '#1D4ED8',
  players: [
    'R. Sharma',
    'Y. Jaiswal',
    'V. Kohli',
    'S. Yadav',
    'H. Pandya',
    'R. Pant',
    'R. Jadeja',
    'A. Patel',
    'J. Bumrah',
    'A. Singh',
    'K. Yadav',
  ],
  bowlers: ['J. Bumrah', 'A. Singh', 'H. Pandya', 'K. Yadav', 'A. Patel'],
};

const AUSTRALIA_TEAM: TeamInfo = {
  code: 'AUS',
  name: 'Australia',
  color: '#B45309',
  players: [
    'T. Head',
    'D. Warner',
    'M. Marsh',
    'G. Maxwell',
    'M. Stoinis',
    'T. David',
    'M. Wade',
    'P. Cummins',
    'M. Starc',
    'A. Zampa',
    'J. Hazlewood',
  ],
  bowlers: ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell'],
};

const ENGLAND_TEAM: TeamInfo = {
  code: 'ENG',
  name: 'England',
  color: '#B91C1C',
  players: [
    'J. Buttler',
    'P. Salt',
    'W. Jacks',
    'J. Bairstow',
    'H. Brook',
    'L. Livingstone',
    'S. Curran',
    'J. Archer',
    'A. Rashid',
    'M. Wood',
    'R. Topley',
  ],
  bowlers: ['J. Archer', 'M. Wood', 'S. Curran', 'A. Rashid', 'R. Topley'],
};

const SOUTH_AFRICA_TEAM: TeamInfo = {
  code: 'SA',
  name: 'South Africa',
  color: '#15803D',
  players: [
    'Q. de Kock',
    'R. Hendricks',
    'A. Markram',
    'H. Klaasen',
    'D. Miller',
    'T. Stubbs',
    'M. Jansen',
    'K. Rabada',
    'A. Nortje',
    'K. Maharaj',
    'T. Shamsi',
  ],
  bowlers: ['K. Rabada', 'M. Jansen', 'A. Nortje', 'K. Maharaj', 'T. Shamsi'],
};

function createSeedMatches(): MatchInfo[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo',
      title: 'India vs Australia',
      series: 'Krikbuzz Super Sixes Series',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T6 Live Demo',
      totalOvers: 6,
      teamA: INDIA_TEAM,
      teamB: AUSTRALIA_TEAM,
      status: 'live',
      toss: 'India won the toss and elected to bat first',
      isSimulated: true,
      seasonCycle: 1,
      paused: false,
      updatedAt: now,
    },
    {
      id: 'eng-sa-classic',
      title: 'England vs South Africa',
      series: 'Champions Archive Match',
      venue: 'Newlands, Cape Town',
      format: 'T6 Archive',
      totalOvers: 6,
      teamA: ENGLAND_TEAM,
      teamB: SOUTH_AFRICA_TEAM,
      status: 'completed',
      toss: 'England won the toss and elected to bat first',
      isSimulated: false,
      seasonCycle: 1,
      paused: true,
      updatedAt: now,
    },
  ];
}

function createSeedArchiveBalls(): BallEvent[] {
  const t = Date.now() - 1000 * 60 * 30;
  const rows: Array<Partial<BallEvent> & { inn: 1 | 2; ov: number; bio: number; bat: string; ns: string; bowl: string; runs: number }> = [
    // Quick 1-over sample archive innings won by SA
    { inn: 1, ov: 1, bio: 1, bat: 'J. Buttler', ns: 'P. Salt', bowl: 'K. Rabada', runs: 4, commentary: 'Buttler punches on the up through extra cover for four.' },
    { inn: 1, ov: 1, bio: 2, bat: 'J. Buttler', ns: 'P. Salt', bowl: 'K. Rabada', runs: 0, commentary: 'Sharp back-of-a-length delivery, defended to point.' },
    { inn: 1, ov: 1, bio: 3, bat: 'J. Buttler', ns: 'P. Salt', bowl: 'K. Rabada', runs: 6, commentary: 'High pull over deep square leg, sails cleanly into the stands.' },
    { inn: 1, ov: 1, bio: 4, bat: 'J. Buttler', ns: 'P. Salt', bowl: 'K. Rabada', runs: 1, commentary: 'Worked gently behind square for a single.' },
    { inn: 1, ov: 1, bio: 5, bat: 'P. Salt', ns: 'J. Buttler', bowl: 'K. Rabada', runs: 0, isWicket: true, wicketType: 'bowled', dismissedBatter: 'P. Salt', commentary: 'Timber! Full yorker sneaks past the inside edge and takes off stump.' },
    { inn: 1, ov: 1, bio: 6, bat: 'W. Jacks', ns: 'J. Buttler', bowl: 'K. Rabada', runs: 2, commentary: 'Whipped firmly into the gap at mid-wicket for a brace.' },
  ];
  return rows.map((r, idx) => ({
    seq: idx + 1,
    matchId: 'eng-sa-classic',
    innings: r.inn,
    over: r.ov,
    ballInOver: r.bio,
    overDisplay: `${r.ov - 1}.${r.bio}`,
    batter: r.bat,
    nonStriker: r.ns,
    bowler: r.bowl,
    runsOffBat: r.runs,
    extraRuns: 0,
    totalRuns: r.runs,
    extraType: 'none',
    isLegal: true,
    isWicket: Boolean(r.isWicket),
    wicketType: r.wicketType,
    dismissedBatter: r.dismissedBatter,
    commentary: r.commentary ?? '',
    commentarySource: 'system',
    timestamp: new Date(t + idx * 3000).toISOString(),
  }));
}

function createSeedUsers(): StoredUser[] {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase();
  const adminPass = process.env.ADMIN_PASSWORD || 'krikbuzz-admin-2026';
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin-1',
      email: adminEmail,
      name: 'Match Director',
      role: 'admin',
      passwordHash: hashPassword(adminPass),
      createdAt: now,
    },
    {
      id: 'usr-fan-rohan',
      email: 'rohan@demo.krikbuzz.live',
      name: 'Rohan Iyer',
      role: 'fan',
      passwordHash: hashPassword('fan-demo-2026'),
      createdAt: now,
    },
    {
      id: 'usr-fan-ananya',
      email: 'ananya@demo.krikbuzz.live',
      name: 'Ananya Nair',
      role: 'fan',
      passwordHash: hashPassword('fan-demo-2026'),
      createdAt: now,
    },
    {
      id: 'usr-fan-kabir',
      email: 'kabir@demo.krikbuzz.live',
      name: 'Kabir Mehta',
      role: 'fan',
      passwordHash: hashPassword('fan-demo-2026'),
      createdAt: now,
    },
  ];
}

function createSeedChat(): ChatMessage[] {
  const now = Date.now();
  return [
    {
      id: 'chat-seed-1',
      matchId: 'demo',
      userId: 'usr-fan-rohan',
      userName: 'Rohan Iyer',
      userRole: 'fan',
      text: 'Electric atmosphere at Wankhede tonight! Predicting 11+ in the next over.',
      timestamp: new Date(now - 90_000).toISOString(),
    },
    {
      id: 'chat-seed-2',
      matchId: 'demo',
      userId: 'usr-fan-ananya',
      userName: 'Ananya Nair',
      userRole: 'fan',
      text: 'Bowling has been tight so far, I locked in 6–10.',
      timestamp: new Date(now - 45_000).toISOString(),
    },
  ];
}

export class DataStore {
  private readonly filePath: string;
  private state: DatabaseState;
  private flushTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retryAttempts = 0;
  private dirty = false;
  public dbMode: 'mongodb' | 'file-fallback' = 'file-fallback';
  public dbHint: string | null = null;

  constructor(customPath?: string) {
    this.filePath = customPath || process.env.DATA_FILE || path.resolve(process.cwd(), 'data', 'krikbuzz.json');
    this.state = this.load();
  }

  /**
   * Connects to MongoDB via Mongoose when MONGODB_URI is configured, creates unique
   * compound indexes, seeds default records if empty, and hydrates in-memory read cache
   * so WebSocket fan-out remains sub-50ms while every mutation writes through to MongoDB.
   */
  async init(isRetry = false): Promise<'mongodb' | 'file-fallback'> {
    const uri = process.env.MONGODB_URI?.trim();
    if (!uri) {
      if (!isRetry) {
        console.info(
          '[store] MONGODB_URI not set — running with atomic file persistence fallback (./data/krikbuzz.json).',
        );
      }
      this.dbMode = 'file-fallback';
      this.dbHint = null;
      return this.dbMode;
    }

    try {
      mongoose.connection.removeAllListeners('disconnected');
      mongoose.connection.on('disconnected', () => {
        if (this.dbMode === 'mongodb') {
          this.dbMode = 'file-fallback';
          this.dbHint = 'MongoDB connection lost; operating on local fallback while reconnecting.';
          console.warn(`[store] ${this.dbHint}`);
        }
      });

      await mongoose.connect(uri, {
        family: 4, // Prefer IPv4 to avoid Node/Cloud Run SRV IPv6 hangs against MongoDB Atlas
        bufferCommands: false,
        serverSelectionTimeoutMS: isRetry ? 8000 : 3500,
        connectTimeoutMS: isRetry ? 8000 : 3500,
        maxPoolSize: 10,
      });
      await Promise.all([
        UserModel.init(),
        MatchModel.init(),
        BallModel.init(),
        PredictionModel.init(),
        ChatMessageModel.init(),
        InningsSummaryModel.init(),
      ]);

      // Seed initial users/matches into MongoDB if collections are empty
      const [userCount, matchCount] = await Promise.all([
        UserModel.countDocuments(),
        MatchModel.countDocuments(),
      ]);

      if (userCount === 0) {
        await UserModel.insertMany(this.state.users, { ordered: false }).catch(() => {});
      }
      if (matchCount === 0) {
        await MatchModel.insertMany(this.state.matches, { ordered: false }).catch(() => {});
        const archiveBalls = this.state.balls['eng-sa-classic'] ?? [];
        if (archiveBalls.length > 0) {
          await BallModel.insertMany(archiveBalls, { ordered: false }).catch(() => {});
        }
        const demoChat = this.state.chat['demo'] ?? [];
        if (demoChat.length > 0) {
          await ChatMessageModel.insertMany(demoChat, { ordered: false }).catch(() => {});
        }
      }

      // Hydrate in-memory cache from MongoDB as source of truth
      const [users, matches, balls, predictions, chats, summaries] = await Promise.all([
        UserModel.find().lean(),
        MatchModel.find().lean(),
        BallModel.find().sort({ seq: 1 }).lean(),
        PredictionModel.find().lean(),
        ChatMessageModel.find().sort({ timestamp: 1 }).lean(),
        InningsSummaryModel.find().sort({ innings: 1 }).lean(),
      ]);

      const ballsByMatch: Record<string, BallEvent[]> = {};
      for (const b of balls) {
        const clean = { ...b } as BallEvent & { _id?: unknown };
        delete clean._id;
        (ballsByMatch[clean.matchId] ||= []).push(clean);
      }

      const chatByMatch: Record<string, ChatMessage[]> = {};
      for (const c of chats) {
        const clean = { ...c } as ChatMessage & { _id?: unknown };
        delete clean._id;
        (chatByMatch[clean.matchId] ||= []).push(clean);
      }

      const summariesByMatch: Record<string, InningsSummary[]> = {};
      for (const s of summaries) {
        const clean = { ...s } as InningsSummary & { _id?: unknown };
        delete clean._id;
        (summariesByMatch[clean.matchId] ||= []).push(clean);
      }

      this.state = {
        version: 1,
        users: users.map((u) => {
          const clean = { ...u } as StoredUser & { _id?: unknown };
          delete clean._id;
          return clean;
        }),
        matches: matches.map((m) => {
          const clean = { ...m } as MatchInfo & { _id?: unknown };
          delete clean._id;
          return clean;
        }),
        balls: ballsByMatch,
        predictions: predictions.map((p) => {
          const clean = { ...p } as PredictionRecord & { _id?: unknown };
          delete clean._id;
          return clean;
        }),
        chat: chatByMatch,
        summaries: summariesByMatch,
      };

      if (!this.state.matches.some((m) => m.id === 'demo')) {
        const demoMatch = createSeedMatches()[0];
        this.state.matches.unshift(demoMatch);
        await MatchModel.updateOne({ id: demoMatch.id }, { $setOnInsert: demoMatch }, { upsert: true });
      }

      this.dbMode = 'mongodb';
      this.dbHint = null;
      this.retryAttempts = 0;
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
      console.info('[store] Connected to MongoDB via Mongoose and hydrated live match state.');
      return this.dbMode;
    } catch (err) {
      await mongoose.disconnect().catch(() => {});
      const message = err instanceof Error ? err.message : String(err);
      const isIpAccessError =
        /whitelist|ip.*access|could not connect to any servers|server selection timed out/i.test(
          message,
        );

      this.dbMode = 'file-fallback';
      this.dbHint = isIpAccessError
        ? 'MongoDB Atlas blocked the connection. Add 0.0.0.0/0 under Network Access -> IP Access List in MongoDB Atlas (ephemeral cloud IP).'
        : 'MongoDB connection unavailable; verify MONGODB_URI username, password, and cluster status.';

      if (!isRetry) {
        console.warn(`[store] Using local file persistence fallback. ${this.dbHint}`);
      }

      // Automatically retry in the background so updating Atlas Network Access connects without restarting
      if (this.retryAttempts < 10 && !this.retryTimer) {
        this.retryAttempts += 1;
        const delayMs = Math.min(120_000, 30_000 * this.retryAttempts);
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          void this.init(true);
        }, delayMs);
        this.retryTimer.unref?.();
      }

      return this.dbMode;
    }
  }

  async close(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.flushSync();
    if (this.dbMode === 'mongodb' && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }

  private persistAsync(label: string, op: () => Promise<unknown>): void {
    if (this.dbMode !== 'mongodb' || mongoose.connection.readyState !== 1) return;
    try {
      op().catch((err) => {
        console.warn(`[store:mongo] ${label} failed:`, err instanceof Error ? err.message : String(err));
      });
    } catch (err) {
      console.warn(`[store:mongo] ${label} skipped:`, err instanceof Error ? err.message : String(err));
    }
  }

  private load(): DatabaseState {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseState;
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.matches)) {
          // Ensure demo match always exists
          if (!parsed.matches.some((m) => m.id === 'demo')) {
            parsed.matches.unshift(createSeedMatches()[0]);
          }
          parsed.balls ||= {};
          parsed.chat ||= {};
          parsed.predictions ||= [];
          parsed.summaries ||= {};
          return parsed;
        }
      }
    } catch (err) {
      console.warn('[store] Failed to load existing DB file, initializing clean seed:', err);
    }

    const fresh: DatabaseState = {
      version: 1,
      users: createSeedUsers(),
      matches: createSeedMatches(),
      balls: {
        demo: [],
        'eng-sa-classic': createSeedArchiveBalls(),
      },
      predictions: [],
      chat: {
        demo: createSeedChat(),
        'eng-sa-classic': [],
      },
      summaries: {},
    };
    this.state = fresh;
    this.flushSync();
    return fresh;
  }

  private scheduleFlush(): void {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.dirty) {
        this.flushSync();
      }
    }, 150);
  }

  flushSync(): void {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state), 'utf8');
      fs.renameSync(tmp, this.filePath);
      this.dirty = false;
    } catch (err) {
      console.error('[store] Persist error:', err);
    }
  }

  // --- Users ---
  getUserById(id: string): StoredUser | undefined {
    return this.state.users.find((u) => u.id === id);
  }

  getUserByEmail(email: string): StoredUser | undefined {
    const normalized = email.trim().toLowerCase();
    return this.state.users.find((u) => u.email === normalized);
  }

  createUser(params: { email: string; name: string; password: string; role?: 'fan' | 'admin' }): StoredUser {
    const user: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      email: params.email.trim().toLowerCase(),
      name: params.name.trim(),
      role: params.role ?? 'fan',
      passwordHash: hashPassword(params.password),
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(user);
    this.flushSync();
    this.persistAsync('createUser', () => UserModel.create(user));
    return user;
  }

  updateUserPassword(id: string, newPassword: string): StoredUser | undefined {
    const user = this.getUserById(id);
    if (!user) return undefined;
    const changedAt = new Date().toISOString();
    user.passwordHash = hashPassword(newPassword);
    user.passwordChangedAt = changedAt;
    this.flushSync();
    this.persistAsync('updateUserPassword', () =>
      UserModel.updateOne(
        { id: user.id },
        { $set: { passwordHash: user.passwordHash, passwordChangedAt: changedAt } },
      ),
    );
    return user;
  }

  getUsers(): StoredUser[] {
    return this.state.users;
  }

  updateUserRole(id: string, role: 'fan' | 'admin'): StoredUser | undefined {
    const user = this.getUserById(id);
    if (!user) return undefined;
    user.role = role;
    this.flushSync();
    this.persistAsync('updateUserRole', () =>
      UserModel.updateOne({ id: user.id }, { $set: { role } }).exec(),
    );
    return user;
  }

  getAllPredictions(): PredictionRecord[] {
    return this.state.predictions;
  }

  getAllChat(): Record<string, ChatMessage[]> {
    return this.state.chat;
  }

  // --- Matches ---
  getMatches(): MatchInfo[] {
    return this.state.matches;
  }

  getMatch(id: string): MatchInfo | undefined {
    return this.state.matches.find((m) => m.id === id);
  }

  updateMatch(id: string, patch: Partial<MatchInfo>): MatchInfo | undefined {
    const match = this.getMatch(id);
    if (!match) return undefined;
    const updatedAt = new Date().toISOString();
    Object.assign(match, patch, { updatedAt });
    this.scheduleFlush();
    this.persistAsync('updateMatch', () =>
      MatchModel.updateOne({ id }, { $set: { ...patch, updatedAt } }).exec(),
    );
    return match;
  }

  createMatch(match: MatchInfo, initialBalls: BallEvent[] = []): MatchInfo {
    this.state.matches.push(match);
    this.state.balls[match.id] = initialBalls;
    this.state.chat[match.id] = [];
    this.state.summaries[match.id] = [];
    this.flushSync();
    this.persistAsync('createMatch', async () => {
      await MatchModel.create(match);
      if (initialBalls.length > 0) {
        await BallModel.insertMany(initialBalls, { ordered: true });
      }
    });
    return match;
  }

  deleteMatch(id: string): boolean {
    const idx = this.state.matches.findIndex((m) => m.id === id);
    if (idx === -1) return false;
    this.state.matches.splice(idx, 1);
    delete this.state.balls[id];
    delete this.state.chat[id];
    delete this.state.summaries[id];
    this.state.predictions = this.state.predictions.filter((p) => p.matchId !== id);
    this.flushSync();
    this.persistAsync('deleteMatch', () =>
      Promise.all([
        MatchModel.deleteOne({ id }).exec(),
        BallModel.deleteMany({ matchId: id }).exec(),
        ChatMessageModel.deleteMany({ matchId: id }).exec(),
        InningsSummaryModel.deleteMany({ matchId: id }).exec(),
        PredictionModel.deleteMany({ matchId: id }).exec(),
      ]),
    );
    return true;
  }

  replaceMatchBalls(
    matchId: string,
    balls: BallEvent[],
    statusPatch?: MatchInfo['status'],
  ): MatchInfo | undefined {
    const match = this.getMatch(matchId);
    if (!match) return undefined;
    this.state.balls[matchId] = balls;
    this.state.summaries[matchId] = [];
    match.seasonCycle = (match.seasonCycle || 1) + 1;
    if (statusPatch) {
      match.status = statusPatch;
    }
    match.updatedAt = new Date().toISOString();
    this.flushSync();
    this.persistAsync('replaceMatchBalls', async () => {
      await BallModel.deleteMany({ matchId }).exec();
      await InningsSummaryModel.deleteMany({ matchId }).exec();
      if (balls.length > 0) {
        await BallModel.insertMany(balls, { ordered: true });
      }
      await MatchModel.updateOne(
        { id: matchId },
        { $set: { status: match.status, seasonCycle: match.seasonCycle, updatedAt: match.updatedAt } },
      ).exec();
    });
    return match;
  }

  // --- Balls ---
  getBalls(matchId: string, since = 0): BallEvent[] {
    const list = this.state.balls[matchId] ?? [];
    if (since <= 0) return list;
    return list.filter((b) => b.seq > since);
  }

  getNextSeq(matchId: string): number {
    const list = this.state.balls[matchId] ?? [];
    return list.length > 0 ? list[list.length - 1].seq + 1 : 1;
  }

  appendBall(matchId: string, ball: BallEvent): BallEvent {
    if (!this.state.balls[matchId]) {
      this.state.balls[matchId] = [];
    }
    this.state.balls[matchId].push(ball);
    this.scheduleFlush();
    this.persistAsync('appendBall', () =>
      BallModel.updateOne(
        { matchId: ball.matchId, seq: ball.seq },
        { $setOnInsert: ball },
        { upsert: true },
      ).exec(),
    );
    return ball;
  }

  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    commentarySource: 'ai' | 'system',
  ): BallEvent | undefined {
    const list = this.state.balls[matchId];
    if (!list) return undefined;
    const found = list.find((b) => b.seq === seq);
    if (!found) return undefined;
    found.commentary = commentary;
    found.commentarySource = commentarySource;
    this.scheduleFlush();
    this.persistAsync('updateBallCommentary', () =>
      BallModel.updateOne({ matchId, seq }, { $set: { commentary, commentarySource } }).exec(),
    );
    return found;
  }

  resetMatchData(matchId: string): MatchInfo | undefined {
    const match = this.getMatch(matchId);
    if (!match) return undefined;
    this.state.balls[matchId] = [];
    this.state.summaries[matchId] = [];
    // Clear match predictions on full cycle reset so fans can predict the fresh match
    this.state.predictions = this.state.predictions.filter((p) => p.matchId !== matchId);
    match.status = 'live';
    match.seasonCycle = (match.seasonCycle || 1) + 1;
    match.updatedAt = new Date().toISOString();
    this.flushSync();
    this.persistAsync('resetMatchData', () =>
      Promise.all([
        BallModel.deleteMany({ matchId }).exec(),
        InningsSummaryModel.deleteMany({ matchId }).exec(),
        PredictionModel.deleteMany({ matchId }).exec(),
        MatchModel.updateOne(
          { id: matchId },
          { $set: { status: match.status, seasonCycle: match.seasonCycle, updatedAt: match.updatedAt } },
        ).exec(),
      ]),
    );
    return match;
  }

  // --- Predictions ---
  getPredictions(matchId: string): PredictionRecord[] {
    return this.state.predictions.filter((p) => p.matchId === matchId);
  }

  getUserPredictions(matchId: string, userId: string): PredictionRecord[] {
    return this.state.predictions.filter((p) => p.matchId === matchId && p.userId === userId);
  }

  addPrediction(record: Omit<PredictionRecord, 'id' | 'createdAt' | 'status'>): PredictionRecord {
    const pred: PredictionRecord = {
      ...record,
      id: `pred-${crypto.randomUUID().slice(0, 8)}`,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.state.predictions.push(pred);
    this.flushSync();
    this.persistAsync('addPrediction', () => PredictionModel.create(pred));
    return pred;
  }

  savePredictionUpdates(updatedRecords?: PredictionRecord[]): void {
    this.scheduleFlush();
    if (updatedRecords && updatedRecords.length > 0) {
      const ops = updatedRecords.map((p) => ({
        updateOne: {
          filter: { id: p.id },
          update: {
            $set: {
              status: p.status,
              actualRuns: p.actualRuns,
              actualBucket: p.actualBucket,
              pointsAwarded: p.pointsAwarded,
              scoredAt: p.scoredAt,
            },
          },
        },
      }));
      this.persistAsync('scorePredictions', () => PredictionModel.bulkWrite(ops));
    }
  }

  // --- Chat ---
  getChat(matchId: string, limit = 80): ChatMessage[] {
    const list = this.state.chat[matchId] ?? [];
    if (list.length <= limit) return list;
    return list.slice(list.length - limit);
  }

  appendChat(matchId: string, msg: Omit<ChatMessage, 'id' | 'timestamp'>): ChatMessage {
    if (!this.state.chat[matchId]) {
      this.state.chat[matchId] = [];
    }
    const created: ChatMessage = {
      ...msg,
      id: `chat-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    };
    this.state.chat[matchId].push(created);
    if (this.state.chat[matchId].length > 250) {
      this.state.chat[matchId] = this.state.chat[matchId].slice(-250);
    }
    this.scheduleFlush();
    this.persistAsync('appendChat', () => ChatMessageModel.create(created));
    return created;
  }

  deleteChatMessage(matchId: string, messageId: string): boolean {
    const list = this.state.chat[matchId];
    if (!list) return false;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) return false;
    list.splice(idx, 1);
    this.flushSync();
    this.persistAsync('deleteChatMessage', () =>
      ChatMessageModel.deleteOne({ matchId, id: messageId }).exec(),
    );
    return true;
  }

  clearChat(matchId: string): number {
    const list = this.state.chat[matchId] ?? [];
    const removed = list.length;
    this.state.chat[matchId] = [];
    this.flushSync();
    this.persistAsync('clearChat', () => ChatMessageModel.deleteMany({ matchId }).exec());
    return removed;
  }

  // --- Innings Summaries ---
  getSummaries(matchId: string): InningsSummary[] {
    return this.state.summaries[matchId] ?? [];
  }

  saveSummary(summary: Omit<InningsSummary, 'id' | 'createdAt'>): InningsSummary {
    if (!this.state.summaries[summary.matchId]) {
      this.state.summaries[summary.matchId] = [];
    }
    const existing = this.state.summaries[summary.matchId].find((s) => s.innings === summary.innings);
    if (existing) return existing;
    const saved: InningsSummary = {
      ...summary,
      id: `sum-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
    };
    this.state.summaries[summary.matchId].push(saved);
    this.scheduleFlush();
    this.persistAsync('saveSummary', () =>
      InningsSummaryModel.updateOne(
        { matchId: saved.matchId, innings: saved.innings },
        { $setOnInsert: saved },
        { upsert: true },
      ).exec(),
    );
    return saved;
  }
}
