import type {
  BallEvent,
  BatterStat,
  BowlerStat,
  FallOfWicket,
  InningsScorecard,
  LeaderboardEntry,
  MatchInfo,
  MatchScorecard,
  OverSummary,
  PredictionBucket,
  PredictionRecord,
} from './types';

export const PREDICTION_BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export const ALL_OUT_WICKETS = 10;

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completed = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completed}.${remainder}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function getOverBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: PredictionBucket, actualRuns: number): {
  points: number;
  actualBucket: PredictionBucket;
  outcome: 'exact' | 'adjacent' | 'miss';
} {
  const actualBucket = getOverBucket(actualRuns);
  const predIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const diff = Math.abs(predIdx - actualIdx);
  if (diff === 0) {
    return { points: 10, actualBucket, outcome: 'exact' };
  }
  if (diff === 1) {
    return { points: 3, actualBucket, outcome: 'adjacent' };
  }
  return { points: 0, actualBucket, outcome: 'miss' };
}

export function formatDismissalText(ball: BallEvent): string {
  if (!ball.isWicket) return 'not out';
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${ball.bowler}`;
    case 'lbw':
      return `lbw b ${ball.bowler}`;
    case 'caught':
      return ball.fielder ? `c ${ball.fielder} b ${ball.bowler}` : `c & b ${ball.bowler}`;
    case 'stumped':
      return ball.fielder ? `st ${ball.fielder} b ${ball.bowler}` : `st b ${ball.bowler}`;
    case 'run_out':
      return ball.fielder ? `run out (${ball.fielder})` : 'run out';
    default:
      return `b ${ball.bowler}`;
  }
}

export function formatBallBadge(ball: BallEvent): {
  label: string;
  tone: 'wicket' | 'six' | 'four' | 'extra' | 'runs' | 'dot';
} {
  if (ball.isWicket) return { label: 'W', tone: 'wicket' };
  if (ball.extraType === 'wide') {
    return { label: ball.extraRuns > 1 ? `${ball.extraRuns}Wd` : 'Wd', tone: 'extra' };
  }
  if (ball.extraType === 'no_ball') {
    return { label: ball.totalRuns > 1 ? `${ball.totalRuns}Nb` : 'Nb', tone: 'extra' };
  }
  if (ball.extraType === 'bye') {
    return { label: `${ball.extraRuns}B`, tone: 'extra' };
  }
  if (ball.extraType === 'leg_bye') {
    return { label: `${ball.extraRuns}Lb`, tone: 'extra' };
  }
  if (ball.runsOffBat === 6) return { label: '6', tone: 'six' };
  if (ball.runsOffBat === 4) return { label: '4', tone: 'four' };
  if (ball.totalRuns === 0) return { label: '0', tone: 'dot' };
  return { label: String(ball.totalRuns), tone: 'runs' };
}

function buildInningsScorecard(
  innings: 1 | 2,
  match: MatchInfo,
  balls: BallEvent[],
): InningsScorecard {
  const battingInfo = innings === 1 ? match.teamA : match.teamB;
  const bowlingInfo = innings === 1 ? match.teamB : match.teamA;

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, BowlerStat>();
  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, OverSummary>();
  let orderCounter = 0;

  const ensureBatter = (name: string): BatterStat => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissalText: 'not out',
        battingOrder: orderCounter++,
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string): BowlerStat => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
        dots: 0,
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  for (const ball of balls) {
    runs += ball.totalRuns;
    if (ball.isLegal) {
      legalBalls += 1;
    }

    if (ball.extraRuns > 0) {
      extras.total += ball.extraRuns;
      if (ball.extraType === 'wide') extras.wides += ball.extraRuns;
      if (ball.extraType === 'no_ball') extras.noBalls += ball.extraRuns;
      if (ball.extraType === 'bye') extras.byes += ball.extraRuns;
      if (ball.extraType === 'leg_bye') extras.legByes += ball.extraRuns;
    }

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    batter.runs += ball.runsOffBat;
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    if (ball.runsOffBat === 4) batter.fours += 1;
    if (ball.runsOffBat === 6) batter.sixes += 1;
    batter.strikeRate = batter.balls > 0 ? Number(((batter.runs * 100) / batter.balls).toFixed(1)) : 0;

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'no_ball') bowler.noBalls += 1;

    // Byes and leg byes do not count against bowler's runs conceded
    const runsAgainstBowler =
      ball.extraType === 'bye' || ball.extraType === 'leg_bye' ? 0 : ball.totalRuns;
    bowler.runs += runsAgainstBowler;
    if (ball.isLegal && runsAgainstBowler === 0) {
      bowler.dots += 1;
    }
    if (ball.isWicket && ball.wicketType !== 'run_out') {
      bowler.wickets += 1;
    }
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy = calculateRunRate(bowler.runs, bowler.legalBalls);

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      outBatter.dismissalText = formatDismissalText(ball);
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: outName,
        dismissalText: outBatter.dismissalText,
      });
    }

    let ov = overMap.get(ball.over);
    if (!ov) {
      ov = {
        innings,
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        isComplete: false,
        balls: [],
      };
      overMap.set(ball.over, ov);
    }
    ov.runs += ball.totalRuns;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isLegal) ov.legalBalls += 1;
    if (ov.legalBalls >= 6) ov.isComplete = true;
    ov.balls.push(ball);
  }

  const maxLegalBalls = match.totalOvers * 6;
  const isComplete = wickets >= ALL_OUT_WICKETS || legalBalls >= maxLegalBalls;

  const overSummaries = Array.from(overMap.values()).sort((a, b) => a.over - b.over);

  return {
    innings,
    battingTeam: battingInfo.name,
    battingTeamCode: battingInfo.code,
    bowlingTeam: bowlingInfo.name,
    bowlingTeamCode: bowlingInfo.code,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    batters: Array.from(batterMap.values()).sort((a, b) => a.battingOrder - b.battingOrder),
    bowlers: Array.from(bowlerMap.values()),
    fallOfWickets,
    overSummaries,
    isComplete,
  };
}

export function computeScorecard(match: MatchInfo, allBalls: BallEvent[]): MatchScorecard {
  const ordered = [...allBalls].sort((a, b) => a.seq - b.seq);
  const inn1Balls = ordered.filter((b) => b.innings === 1);
  const inn2Balls = ordered.filter((b) => b.innings === 2);

  const inn1 = buildInningsScorecard(1, match, inn1Balls);
  const inningsList: InningsScorecard[] = [inn1];

  const maxLegalBalls = match.totalOvers * 6;
  const hasInn2 = inn2Balls.length > 0 || inn1.isComplete;

  let currentInnings: 1 | 2 = 1;
  let target: number | null = null;
  let runsNeeded: number | null = null;
  let ballsRemaining: number | null = null;
  let requiredRunRate: number | null = null;
  let resultText: string | null = null;
  let phase: MatchScorecard['phase'] = 'innings_1';

  if (hasInn2) {
    target = inn1.runs + 1;
    const inn2 = buildInningsScorecard(2, match, inn2Balls);
    if (inn2.runs >= target) {
      inn2.isComplete = true;
    }
    inningsList.push(inn2);
    currentInnings = 2;
    phase = 'innings_2';

    runsNeeded = Math.max(0, target - inn2.runs);
    ballsRemaining = Math.max(0, maxLegalBalls - inn2.legalBalls);
    requiredRunRate = ballsRemaining > 0 ? calculateRunRate(runsNeeded, ballsRemaining) : 0;

    if (inn2.runs >= target) {
      phase = 'completed';
      const wktsLeft = ALL_OUT_WICKETS - inn2.wickets;
      resultText = `${match.teamB.name} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (inn2.isComplete) {
      phase = 'completed';
      if (inn2.runs === inn1.runs) {
        resultText = 'Match tied';
      } else {
        const diff = inn1.runs - inn2.runs;
        resultText = `${match.teamA.name} won by ${diff} run${diff === 1 ? '' : 's'}`;
      }
    }
  }

  const activeInn = inningsList[currentInnings - 1];
  const activeBalls = currentInnings === 1 ? inn1Balls : inn2Balls;
  const lastBallInInn = activeBalls[activeBalls.length - 1];

  const completedOvers = Math.floor(activeInn.legalBalls / 6);
  const currentOver = activeInn.isComplete
    ? Math.max(1, completedOvers)
    : Math.min(match.totalOvers, completedOvers + 1);

  const startedOverNumbers = new Set(activeBalls.map((b) => b.over));
  const nextPredictableOver = startedOverNumbers.has(currentOver)
    ? currentOver + 1
    : currentOver;

  // Determine current crease batters & bowler
  let striker = currentInnings === 1 ? match.teamA.players[0] : match.teamB.players[0];
  let nonStriker = currentInnings === 1 ? match.teamA.players[1] : match.teamB.players[1];
  let currentBowler = currentInnings === 1 ? match.teamB.bowlers[0] : match.teamA.bowlers[0];

  if (lastBallInInn) {
    const outBatter = lastBallInInn.isWicket ? lastBallInInn.dismissedBatter || lastBallInInn.batter : null;
    let nextStriker = lastBallInInn.batter;
    let nextNonStriker = lastBallInInn.nonStriker;

    // Odd runs swap strike (for bat runs or bye/leg_bye/wide/no_ball total runs excluding no-ball penalty)
    const runSwapBasis =
      lastBallInInn.extraType === 'no_ball' ? lastBallInInn.runsOffBat : lastBallInInn.totalRuns;
    if (runSwapBasis % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }
    if (lastBallInInn.isLegal && activeInn.legalBalls % 6 === 0) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }
    if (outBatter) {
      const pool = currentInnings === 1 ? match.teamA.players : match.teamB.players;
      const seen = new Set(activeInn.batters.map((b) => b.name));
      const replacement = pool.find((p) => !seen.has(p)) || nextStriker;
      if (nextStriker === outBatter) nextStriker = replacement;
      else if (nextNonStriker === outBatter) nextNonStriker = replacement;
    }
    striker = nextStriker;
    nonStriker = nextNonStriker;

    const bowlerPool = currentInnings === 1 ? match.teamB.bowlers : match.teamA.bowlers;
    currentBowler = bowlerPool[(currentOver - 1) % bowlerPool.length] || lastBallInInn.bowler;
  }

  // Balls in the latest active over
  const displayOver =
    activeInn.overSummaries.length > 0
      ? activeInn.overSummaries[activeInn.overSummaries.length - 1].balls
      : [];

  let topScorer: MatchScorecard['topScorer'] = null;
  let topWicketTaker: MatchScorecard['topWicketTaker'] = null;

  for (const inn of inningsList) {
    for (const b of inn.batters) {
      if (!topScorer || b.runs > topScorer.runs || (b.runs === topScorer.runs && b.balls < topScorer.balls)) {
        topScorer = { name: b.name, runs: b.runs, balls: b.balls, innings: inn.innings };
      }
    }
    for (const bw of inn.bowlers) {
      if (
        !topWicketTaker ||
        bw.wickets > topWicketTaker.wickets ||
        (bw.wickets === topWicketTaker.wickets && bw.runs < topWicketTaker.runs)
      ) {
        topWicketTaker = {
          name: bw.name,
          wickets: bw.wickets,
          runs: bw.runs,
          overs: bw.overs,
          innings: inn.innings,
        };
      }
    }
  }

  return {
    matchId: match.id,
    innings: inningsList,
    currentInnings,
    currentOver,
    nextPredictableOver,
    striker,
    nonStriker,
    currentBowler,
    thisOver: displayOver,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    resultText,
    lastSeq: ordered.length > 0 ? ordered[ordered.length - 1].seq : 0,
    totalOvers: match.totalOvers,
    topScorer,
    topWicketTaker,
    phase,
  };
}

export function hasOverStarted(balls: BallEvent[], innings: 1 | 2, over: number): boolean {
  return balls.some((b) => b.innings === innings && b.over === over);
}

export function canPlacePrediction(
  match: MatchInfo,
  balls: BallEvent[],
  existingPredictions: PredictionRecord[],
  userId: string,
  innings: 1 | 2,
  over: number,
): { ok: true } | { ok: false; status: number; error: string } {
  if (match.status === 'completed') {
    return { ok: false, status: 409, error: 'Match is already completed.' };
  }
  if (over < 1 || over > match.totalOvers) {
    return {
      ok: false,
      status: 400,
      error: `Over must be between 1 and ${match.totalOvers}.`,
    };
  }
  const scorecard = computeScorecard(match, balls);
  if (innings < scorecard.currentInnings) {
    return { ok: false, status: 409, error: `Innings ${innings} is already finished.` };
  }
  if (innings === 2 && scorecard.currentInnings === 1 && over < 1) {
    return { ok: false, status: 400, error: 'Invalid over number.' };
  }
  if (hasOverStarted(balls, innings, over)) {
    return {
      ok: false,
      status: 409,
      error: `Predictions are locked for innings ${innings}, over ${over} (over already started).`,
    };
  }
  const duplicate = existingPredictions.find(
    (p) =>
      p.matchId === match.id &&
      p.userId === userId &&
      p.innings === innings &&
      p.over === over,
  );
  if (duplicate) {
    return {
      ok: false,
      status: 409,
      error: `You already submitted a prediction (${duplicate.bucket}) for innings ${innings}, over ${over}.`,
    };
  }
  return { ok: true };
}

export function computeOverRuns(balls: BallEvent[], innings: 1 | 2, over: number): {
  runs: number;
  legalBalls: number;
  wickets: number;
} {
  let runs = 0;
  let legalBalls = 0;
  let wickets = 0;
  for (const b of balls) {
    if (b.innings === innings && b.over === over) {
      runs += b.totalRuns;
      if (b.isLegal) legalBalls += 1;
      if (b.isWicket) wickets += 1;
    }
  }
  return { runs, legalBalls, wickets };
}

export function computeLeaderboard(predictions: PredictionRecord[]): LeaderboardEntry[] {
  const byUser = new Map<string, LeaderboardEntry>();
  for (const p of predictions) {
    let entry = byUser.get(p.userId);
    if (!entry) {
      entry = {
        rank: 0,
        userId: p.userId,
        name: p.userName,
        points: 0,
        exactHits: 0,
        adjacentHits: 0,
        misses: 0,
        totalPredictions: 0,
      };
      byUser.set(p.userId, entry);
    }
    entry.totalPredictions += 1;
    if (p.status === 'scored') {
      const pts = p.pointsAwarded ?? 0;
      entry.points += pts;
      if (pts === 10) entry.exactHits += 1;
      else if (pts === 3) entry.adjacentHits += 1;
      else entry.misses += 1;
    }
  }

  return Array.from(byUser.values())
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
      if (b.adjacentHits !== a.adjacentHits) return b.adjacentHits - a.adjacentHits;
      return a.name.localeCompare(b.name);
    })
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

export class SlidingWindowRateLimiter {
  private readonly maxEvents: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(maxEvents = 5, windowMs = 10_000) {
    this.maxEvents = maxEvents;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number; remaining: number } {
    const cutoff = now - this.windowMs;
    const prev = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= this.maxEvents) {
      const oldest = prev[0];
      const retryAfterMs = Math.max(250, this.windowMs - (now - oldest));
      this.buckets.set(key, prev);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }
    prev.push(now);
    this.buckets.set(key, prev);
    return {
      allowed: true,
      retryAfterMs: 0,
      remaining: Math.max(0, this.maxEvents - prev.length),
    };
  }

  reset(key?: string): void {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

export function buildMatchFactSheet(match: MatchInfo, balls: BallEvent[]): string {
  const sc = computeScorecard(match, balls);
  const lines: string[] = [
    `MATCH: ${match.title} (${match.series})`,
    `VENUE: ${match.venue} | FORMAT: ${match.format} (${match.totalOvers} overs per innings)`,
    `TOSS: ${match.toss}`,
    `STATUS: ${sc.phase}${sc.resultText ? ` — ${sc.resultText}` : ''}`,
    `TOTAL RECORDED BALLS: ${balls.length} (latest seq: ${sc.lastSeq})`,
  ];

  for (const inn of sc.innings) {
    lines.push('');
    lines.push(
      `INNINGS ${inn.innings}: ${inn.battingTeam} ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR: ${inn.runRate.toFixed(2)}) | Extras: ${inn.extras.total} (wd ${inn.extras.wides}, nb ${inn.extras.noBalls}, b ${inn.extras.byes}, lb ${inn.extras.legByes})`,
    );
    if (inn.batters.length > 0) {
      lines.push('  Batters:');
      for (const b of inn.batters) {
        lines.push(
          `    - ${b.name}: ${b.runs} (${b.balls}b, ${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate}) [${b.dismissalText}]`,
        );
      }
    }
    if (inn.bowlers.length > 0) {
      lines.push('  Bowlers:');
      for (const bw of inn.bowlers) {
        lines.push(
          `    - ${bw.name}: ${bw.overs} ov, ${bw.runs} runs, ${bw.wickets} wkts, econ ${bw.economy.toFixed(2)}, dots ${bw.dots}`,
        );
      }
    }
    if (inn.fallOfWickets.length > 0) {
      lines.push(
        `  Fall of Wickets: ${inn.fallOfWickets
          .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`)
          .join(', ')}`,
      );
    }
    if (inn.overSummaries.length > 0) {
      lines.push(
        `  Overs: ${inn.overSummaries
          .map((o) => `Ov ${o.over}: ${o.runs}r/${o.wickets}w${o.isComplete ? '' : ' (live)'}`)
          .join(' | ')}`,
      );
    }
  }

  if (sc.target !== null) {
    lines.push(
      `CHASE: Target ${sc.target}, Need ${sc.runsNeeded ?? 0} runs from ${sc.ballsRemaining ?? 0} legal balls, RRR ${(sc.requiredRunRate ?? 0).toFixed(2)}`,
    );
  }
  if (sc.topScorer) {
    lines.push(
      `TOP SCORER SO FAR: ${sc.topScorer.name} — ${sc.topScorer.runs} (${sc.topScorer.balls} balls, innings ${sc.topScorer.innings})`,
    );
  }
  if (sc.topWicketTaker) {
    lines.push(
      `LEADING WICKET-TAKER SO FAR: ${sc.topWicketTaker.name} — ${sc.topWicketTaker.wickets}/${sc.topWicketTaker.runs} in ${sc.topWicketTaker.overs} overs (innings ${sc.topWicketTaker.innings})`,
    );
  }

  const recent = [...balls].sort((a, b) => b.seq - a.seq).slice(0, 12);
  if (recent.length > 0) {
    lines.push('');
    lines.push('MOST RECENT DELIVERIES (newest first):');
    for (const b of recent) {
      lines.push(
        `  seq ${b.seq} [Inn ${b.innings}, Ov ${b.overDisplay}] ${b.bowler} to ${b.batter}: ${b.totalRuns} run(s)${b.extraType !== 'none' ? ` (${b.extraType})` : ''}${b.isWicket ? ` WICKET (${b.wicketType})` : ''} — ${b.commentary}`,
      );
    }
  }

  return lines.join('\n');
}

const OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\b(world\s*cup|champions\s*trophy|ashes|ipl|bbl|psl|cpl|icc\s*ranking|ranking|career|all[- ]time|history|historical|record\s+books?)\b/i,
  /\b(19\d{2}|20[01]\d|202[0-5])\b/,
  /\b(weather|rain|forecast|humidity|temperature|pitch\s+report|dew|light\s+meter)\b/i,
  /\b(capacity|attendance|ticket|stadium\s+size|parking|salary|net\s+worth|wife|husband|age|born|birthday|height|coach|owner|broadcast|tv|channel|odds|betting)\b/i,
  /\b(speed|kmph|km\/h|mph|distance|meter|metre|exit\s+velocity|who\s+will\s+win|predict\s+the\s+winner)\b/i,
];

function summarizeInningsScoreLine(inn: InningsScorecard): string {
  return `${inn.battingTeam} ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate.toFixed(2)})`;
}

export function answerFromMatchData(
  question: string,
  match: MatchInfo,
  balls: BallEvent[],
): string {
  const q = question.trim().toLowerCase();

  for (const pat of OUT_OF_SCOPE_PATTERNS) {
    if (pat.test(q)) {
      return 'I cannot answer that from the live match data. I can only answer questions about the current score, overs, run rate, batters, bowlers, wickets, extras, and recent deliveries in this match.';
    }
  }

  if (balls.length === 0) {
    return `No deliveries have been recorded yet for ${match.title}. Once the first ball is bowled, I can answer questions about scores, batters, bowlers, wickets, and extras.`;
  }

  const sc = computeScorecard(match, balls);
  const activeInn = sc.innings[sc.currentInnings - 1];
  const scoreSummary = sc.innings.map((inn) => summarizeInningsScoreLine(inn)).join(' | ');

  // Top scorer / highest batting score
  if (
    /\b(top\s*scor\w*|highest\s*scor\w*|most\s*runs?|leading\s*scor\w*|leading\s*bat(?:ter|sman)|best\s*bat(?:ter|sman)|orange\s*cap|who\s+scored\s+the\s+most)\b/i.test(
      q,
    )
  ) {
    if (!sc.topScorer) {
      return `No batter has scored yet. Current score: ${scoreSummary}.`;
    }
    const inn = sc.innings[sc.topScorer.innings - 1];
    const stat = inn?.batters.find((b) => b.name === sc.topScorer?.name);
    if (stat) {
      return `${stat.name} is the top scorer so far with ${stat.runs} runs off ${stat.balls} ball${stat.balls === 1 ? '' : 's'} (${stat.fours} fours, ${stat.sixes} sixes, SR ${stat.strikeRate.toFixed(1)}, ${stat.dismissalText}) in innings ${sc.topScorer.innings}.`;
    }
    return `${sc.topScorer.name} is the top scorer so far with ${sc.topScorer.runs} runs off ${sc.topScorer.balls} ball${sc.topScorer.balls === 1 ? '' : 's'} (innings ${sc.topScorer.innings}).`;
  }

  // Top wicket-taker / best bowler
  if (
    /\b(top\s*wicket\w*|most\s*wickets?|leading\s*wicket\w*|best\s*bowler|leading\s*bowler|purple\s*cap|who\s+took\s+the\s+most)\b/i.test(
      q,
    )
  ) {
    if (!sc.topWicketTaker || sc.topWicketTaker.wickets === 0) {
      return `No wickets have fallen yet in this match. Current score: ${scoreSummary}.`;
    }
    const tw = sc.topWicketTaker;
    return `${tw.name} leads the bowling with ${tw.wickets} wicket${tw.wickets === 1 ? '' : 's'} for ${tw.runs} runs in ${tw.overs} overs (innings ${tw.innings}).`;
  }

  // Extras
  if (/\b(extras?|wides?|no[- ]?balls?|leg\s*byes?|\bbyes?\b)\b/i.test(q)) {
    const parts = sc.innings.map(
      (inn) =>
        `Innings ${inn.innings} (${inn.battingTeamCode}): ${inn.extras.total} extras (wd ${inn.extras.wides}, nb ${inn.extras.noBalls}, b ${inn.extras.byes}, lb ${inn.extras.legByes})`,
    );
    if (/\b(run\s*rate|\brr\b)\b/i.test(q)) {
      return `Current run rate is ${activeInn.runRate.toFixed(2)} (${summarizeInningsScoreLine(activeInn)}). ${parts.join(' | ')}.`;
    }
    return `${parts.join(' | ')}.`;
  }

  // Fall of wickets / who got out
  if (/\b(fall\s*of\s*wickets?|\bfow\b|who\s+got\s+out|dismissals?|wickets?\s+fell|wickets?\s+summary)\b/i.test(q)) {
    const sections = sc.innings
      .filter((inn) => inn.fallOfWickets.length > 0)
      .map(
        (inn) =>
          `Innings ${inn.innings}: ${inn.fallOfWickets
            .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs} ov, ${f.dismissalText})`)
            .join('; ')}`,
      );
    if (sections.length === 0) {
      return `No wickets have fallen so far. Current score: ${scoreSummary}.`;
    }
    return sections.join(' | ');
  }

  // Specific over lookup or over-by-over summary
  const specificOverMatch = q.match(/\bover\s*(\d{1,2})\b/i);
  if (specificOverMatch) {
    const ovNum = Number.parseInt(specificOverMatch[1], 10);
    const ov = activeInn.overSummaries.find((o) => o.over === ovNum);
    if (!ov) {
      return `Over ${ovNum} has not started yet in innings ${activeInn.innings}. Current score: ${summarizeInningsScoreLine(activeInn)}.`;
    }
    return `Innings ${activeInn.innings}, Over ${ov.over}: ${ov.runs} run${ov.runs === 1 ? '' : 's'}, ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} (${ov.isComplete ? 'completed' : 'in progress'}).`;
  }
  if (/\b(last\s*over|over\s*by\s*over|overs?\s*summary|previous\s*over)\b/i.test(q)) {
    const summaries = activeInn.overSummaries;
    if (summaries.length === 0) {
      return `No overs have started yet in innings ${activeInn.innings}.`;
    }
    if (/\b(last|previous)\s*over\b/i.test(q)) {
      const target =
        summaries.length > 1 && !summaries[summaries.length - 1].isComplete
          ? summaries[summaries.length - 2]
          : summaries[summaries.length - 1];
      return `Over ${target.over} (innings ${activeInn.innings}): ${target.runs} run${target.runs === 1 ? '' : 's'}, ${target.wickets} wicket${target.wickets === 1 ? '' : 's'} (${target.isComplete ? 'completed' : 'in progress'}).`;
    }
    return `Innings ${activeInn.innings} overs: ${summaries
      .map((o) => `Ov ${o.over}: ${o.runs}/${o.wickets}${o.isComplete ? '' : ' (live)'}`)
      .join(' | ')}.`;
  }

  // Last ball / latest delivery
  if (/\b(last\s*ball|latest\s*ball|last\s*delivery|latest\s*delivery|recent\s*ball|what\s+just\s+happened)\b/i.test(q)) {
    const latest = [...balls].sort((a, b) => b.seq - a.seq)[0];
    return `Latest ball (Inn ${latest.innings}, Ov ${latest.overDisplay}): ${latest.commentary}`;
  }

  // Chase / target / required run rate
  if (/\b(target|required\s*run\s*rate|\brrr\b|runs?\s*need|how\s+many.*need|balls?\s*(left|remaining)|chase)\b/i.test(q)) {
    if (sc.target === null) {
      return `There is no target yet because innings 1 is still in progress (${summarizeInningsScoreLine(activeInn)}).`;
    }
    if (sc.phase === 'completed' && sc.resultText) {
      return `Match completed: ${sc.resultText}. Target was ${sc.target}. Final scores: ${scoreSummary}.`;
    }
    return `${activeInn.battingTeam} need ${sc.runsNeeded ?? 0} run${(sc.runsNeeded ?? 0) === 1 ? '' : 's'} from ${sc.ballsRemaining ?? 0} legal ball${(sc.ballsRemaining ?? 0) === 1 ? '' : 's'} to chase ${sc.target} (RRR ${(sc.requiredRunRate ?? 0).toFixed(2)}).`;
  }

  // Specific player lookup (full name or surname token)
  const batEntries = sc.innings.flatMap((inn) => inn.batters.map((b) => ({ inn: inn.innings, stat: b })));
  const bowlEntries = sc.innings.flatMap((inn) => inn.bowlers.map((bw) => ({ inn: inn.innings, stat: bw })));
  const allNames = Array.from(
    new Set([...batEntries.map((e) => e.stat.name), ...bowlEntries.map((e) => e.stat.name)]),
  );
  const matchedName = allNames.find((fullName) => {
    const lower = fullName.toLowerCase();
    if (q.includes(lower)) return true;
    const tokens = lower.split(/[\s.]+/).filter((t) => t.length >= 3);
    return tokens.some((tok) => new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q));
  });
  if (matchedName) {
    const lines: string[] = [];
    for (const be of batEntries.filter((e) => e.stat.name === matchedName)) {
      const b = be.stat;
      lines.push(
        `Batting (Inn ${be.inn}): ${b.runs} (${b.balls}b, ${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate.toFixed(1)}, ${b.dismissalText})`,
      );
    }
    for (const bwe of bowlEntries.filter((e) => e.stat.name === matchedName)) {
      const bw = bwe.stat;
      lines.push(
        `Bowling (Inn ${bwe.inn}): ${bw.wickets}/${bw.runs} in ${bw.overs} ov (econ ${bw.economy.toFixed(2)})`,
      );
    }
    return `${matchedName} — ${lines.join(' | ')}.`;
  }

  // General score / status / run rate / who is batting / toss / venue / result
  if (/\b(toss|won\s+the\s+toss)\b/i.test(q)) {
    return `Toss: ${match.toss}.`;
  }
  if (/\b(venue|where\s+is\s+the\s+match|ground|stadium)\b/i.test(q)) {
    return `${match.title} is being played at ${match.venue}.`;
  }
  if (/\b(score|status|run\s*rate|\brr\b|overs?|batting|crease|striker|bowler|result|who\s+won)\b/i.test(q)) {
    if (sc.phase === 'completed' && sc.resultText) {
      return `${sc.resultText}. ${scoreSummary}.`;
    }
    return `${scoreSummary}. At the crease: ${sc.striker} and ${sc.nonStriker}; bowler: ${sc.currentBowler}.`;
  }

  return `I cannot answer that from the live match data. Current status: ${scoreSummary}. Try asking about the top scorer, leading wicket-taker, extras, fall of wickets, overs, or a specific player.`;
}

