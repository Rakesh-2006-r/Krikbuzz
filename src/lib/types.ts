export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface StoredUser extends PublicUser {
  passwordHash: string;
  passwordChangedAt?: string;
}

export type ExtraType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';

export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface TeamInfo {
  code: string;
  name: string;
  color: string;
  players: string[];
  bowlers: string[];
}

export interface MatchInfo {
  id: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  totalOvers: number;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: 'live' | 'completed' | 'upcoming';
  toss: string;
  isSimulated: boolean;
  seasonCycle: number;
  paused?: boolean;
  updatedAt: string;
}

export interface BallEvent {
  seq: number;
  matchId: string;
  innings: 1 | 2;
  /** 1-indexed over number (e.g. Over 1 = 0.1..0.6) */
  over: number;
  /** 1-indexed legal ball within the over (or current legal count + 1 for illegal extras) */
  ballInOver: number;
  /** Formatted display like "0.3" or "2.6" */
  overDisplay: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  /** Runs off the bat */
  runsOffBat: number;
  /** Extra runs added to team total */
  extraRuns: number;
  /** Total runs scored on this delivery */
  totalRuns: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: WicketType;
  dismissedBatter?: string;
  fielder?: string;
  commentary: string;
  commentarySource: 'pending' | 'ai' | 'system';
  timestamp: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalText: string;
  battingOrder: number;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
  dots: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  dismissalText: string;
}

export interface OverSummary {
  innings: 1 | 2;
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  isComplete: boolean;
  balls: BallEvent[];
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  battingTeamCode: string;
  bowlingTeam: string;
  bowlingTeamCode: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStat[];
  bowlers: BowlerStat[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
  isComplete: boolean;
}

export interface InningsSummary {
  id: string;
  matchId: string;
  innings: 1 | 2;
  battingTeam: string;
  finalScore: string;
  headline: string;
  highlights: string[];
  source: 'ai' | 'system';
  createdAt: string;
}

export interface MatchScorecard {
  matchId: string;
  innings: InningsScorecard[];
  currentInnings: 1 | 2;
  /** 1-indexed over currently in progress (or next over to start) */
  currentOver: number;
  /** The next over number that has NOT started yet (accepts predictions) */
  nextPredictableOver: number;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  thisOver: BallEvent[];
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  lastSeq: number;
  totalOvers: number;
  topScorer: { name: string; runs: number; balls: number; innings: 1 | 2 } | null;
  topWicketTaker: { name: string; wickets: number; runs: number; overs: string; innings: 1 | 2 } | null;
  phase: 'innings_1' | 'innings_2' | 'completed';
}

export interface MatchWithSummary extends MatchInfo {
  scorecard: MatchScorecard;
  latestBall: BallEvent | null;
  summaries: InningsSummary[];
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns?: number;
  actualBucket?: PredictionBucket;
  pointsAwarded?: number;
  createdAt: string;
  scoredAt?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  misses: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  timestamp: string;
}

export type WsServerMessage =
  | {
      type: 'snapshot';
      matchId: string;
      match: MatchInfo;
      scorecard: MatchScorecard;
      lastSeq: number;
      replayedCount: number;
      summaries: InningsSummary[];
      connectedClients: number;
    }
  | ({
      type: 'ball';
      seq: number;
      ball: BallEvent;
      scorecard: MatchScorecard;
      matchStatus: MatchInfo['status'];
    })
  | {
      type: 'commentary_update';
      matchId: string;
      seq: number;
      commentary: string;
      commentarySource: 'ai' | 'system';
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'chat_deleted';
      matchId: string;
      messageId: string;
    }
  | {
      type: 'chat_cleared';
      matchId: string;
    }
  | {
      type: 'match_updated';
      matchId: string;
      match: MatchInfo;
    }
  | {
      type: 'matches_changed';
      matchId: string;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
      scoredOver?: { innings: 1 | 2; over: number; actualRuns: number; actualBucket: PredictionBucket };
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummary;
    }
  | {
      type: 'match_reset';
      matchId: string;
      match: MatchInfo;
      scorecard: MatchScorecard;
    }
  | {
      type: 'pong';
      ts: number;
    };

export interface AdminUserSummary extends PublicUser {
  predictionsCount: number;
  chatCount: number;
}

export interface AdminMatchSummary {
  id: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  totalOvers: number;
  status: MatchInfo['status'];
  isSimulated: boolean;
  teamACode: string;
  teamBCode: string;
  scoreLine: string;
  innings1: { runs: number; wickets: number; overs: string };
  innings2: { runs: number; wickets: number; overs: string } | null;
}

export interface AdminOverview {
  match: MatchInfo;
  matches: AdminMatchSummary[];
  stats: {
    connectedViewers: number;
    database: string;
    pubsub: string;
    totalBalls: number;
    lastSeq: number;
    totalPredictions: number;
    pendingPredictions: number;
    totalChatMessages: number;
    totalUsers: number;
    adminCount: number;
  };
  users: AdminUserSummary[];
  recentChat: ChatMessage[];
  activeSquad: {
    batters: string[];
    bowlers: string[];
    striker: string;
    nonStriker: string;
    currentBowler: string;
  };
}
