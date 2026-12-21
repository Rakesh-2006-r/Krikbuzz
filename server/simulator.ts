import {
  computeLeaderboard,
  computeOverRuns,
  computeScorecard,
  scorePrediction,
} from '../src/lib/cricket';
import type { BallEvent, ExtraType, MatchInfo, WicketType } from '../src/lib/types';
import {
  buildDeterministicCommentary,
  generateBallCommentary,
  generateInningsSummary,
} from './ai';
import type { MatchWebSocketHub } from './hub';
import type { DataStore } from './store';

export interface SimulateBallOptions {
  runs?: number;
  isWicket?: boolean;
  wicketType?: WicketType;
  extraType?: ExtraType;
  batter?: string;
  bowler?: string;
  commentary?: string;
  skipAiCommentary?: boolean;
}

const OUTCOME_WEIGHTS: Array<{
  weight: number;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  wicketType?: WicketType;
}> = [
  { weight: 28, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 25, runsOffBat: 1, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 10, runsOffBat: 2, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 14, runsOffBat: 4, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 9, runsOffBat: 6, extraType: 'none', extraRuns: 0, isWicket: false },
  { weight: 3, runsOffBat: 0, extraType: 'wide', extraRuns: 1, isWicket: false },
  { weight: 2, runsOffBat: 0, extraType: 'no_ball', extraRuns: 1, isWicket: false },
  { weight: 2, runsOffBat: 0, extraType: 'leg_bye', extraRuns: 1, isWicket: false },
  { weight: 3, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: true, wicketType: 'caught' },
  { weight: 2, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: true, wicketType: 'bowled' },
  { weight: 1, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: true, wicketType: 'lbw' },
  { weight: 1, runsOffBat: 0, extraType: 'none', extraRuns: 0, isWicket: true, wicketType: 'run_out' },
];

function pickRandomOutcome() {
  const total = OUTCOME_WEIGHTS.reduce((sum, item) => sum + item.weight, 0);
  let r = Math.random() * total;
  for (const item of OUTCOME_WEIGHTS) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return OUTCOME_WEIGHTS[0];
}

export class BallSimulator {
  private readonly store: DataStore;
  private readonly hub: MatchWebSocketHub;
  private timer: NodeJS.Timeout | null = null;
  private readonly intervalMs: number;
  private postMatchTicks = 0;
  private busy = false;
  private lastAiCommentaryAt = 0;

  constructor(store: DataStore, hub: MatchWebSocketHub, intervalMs = 2800) {
    this.store = store;
    this.hub = hub;
    this.intervalMs = intervalMs;
  }

  start(): void {
    const demo = this.store.getMatch('demo');
    if (demo) {
      const existing = this.store.getBalls('demo', 0);
      if (existing.length === 0) {
        // Seed 6 quick opening balls so first paint immediately shows an exciting live over
        for (let i = 0; i < 6; i++) {
          this.createAndStoreBall('demo', { skipAiCommentary: true }, false);
        }
      }
    }

    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const demo = this.store.getMatch('demo');
      if (!demo || demo.paused) return;

      const allBalls = this.store.getBalls('demo', 0);
      const sc = computeScorecard(demo, allBalls);

      if (sc.phase === 'completed') {
        this.postMatchTicks += 1;
        // Hold finished scorecard for ~14 seconds (5 ticks) before starting the next live loop
        if (this.postMatchTicks >= 5) {
          this.postMatchTicks = 0;
          await this.resetMatch('demo');
        }
        return;
      }

      this.postMatchTicks = 0;
      await this.deliverNextBall('demo', {});
    } catch (err) {
      console.error('[simulator] Tick error:', err);
    } finally {
      this.busy = false;
    }
  }

  async resetMatch(matchId: string): Promise<MatchInfo | undefined> {
    const match = this.store.resetMatchData(matchId);
    if (!match) return undefined;
    const scorecard = computeScorecard(match, []);
    await this.hub.broadcast(matchId, {
      type: 'match_reset',
      matchId,
      match,
      scorecard,
    });
    if (matchId === 'demo') {
      for (let i = 0; i < 3; i++) {
        const res = this.createAndStoreBall('demo', { skipAiCommentary: true }, false);
        if (res) {
          await this.hub.broadcastBall('demo', res.ball);
        }
      }
    }
    return match;
  }

  private createAndStoreBall(
    matchId: string,
    opts: SimulateBallOptions,
    scorePredictionsAfter: boolean,
  ): {
    ball: BallEvent;
    completedOver?: { innings: 1 | 2; over: number; actualRuns: number; legalBalls: number };
    completedInnings?: 1 | 2;
  } | null {
    const match = this.store.getMatch(matchId);
    if (!match) return null;

    const existingBalls = this.store.getBalls(matchId, 0);
    const scBefore = computeScorecard(match, existingBalls);

    if (scBefore.phase === 'completed') {
      return null;
    }

    const innings = scBefore.currentInnings;
    const innBefore = scBefore.innings[innings - 1];
    const over = Math.floor(innBefore.legalBalls / 6) + 1;
    const legalInOverBefore = innBefore.legalBalls % 6;

    const chosen = pickRandomOutcome();
    const extraType: ExtraType = opts.extraType ?? (opts.runs !== undefined || opts.isWicket ? 'none' : chosen.extraType);
    const isLegal = extraType !== 'wide' && extraType !== 'no_ball';
    const isWicket = opts.isWicket ?? (opts.runs !== undefined || opts.extraType !== undefined ? false : chosen.isWicket);
    const wicketType: WicketType | undefined = isWicket
      ? opts.wicketType ?? chosen.wicketType ?? 'caught'
      : undefined;

    let runsOffBat = 0;
    let extraRuns = 0;
    if (extraType === 'wide') {
      extraRuns = opts.runs && opts.runs >= 1 ? opts.runs : chosen.extraRuns || 1;
      runsOffBat = 0;
    } else if (extraType === 'no_ball') {
      extraRuns = 1;
      runsOffBat = opts.runs ?? 0;
    } else if (extraType === 'bye' || extraType === 'leg_bye') {
      extraRuns = opts.runs && opts.runs >= 1 ? opts.runs : chosen.extraRuns || 1;
      runsOffBat = 0;
    } else {
      runsOffBat = opts.runs ?? (isWicket ? 0 : chosen.runsOffBat);
      extraRuns = 0;
    }
    const totalRuns = runsOffBat + extraRuns;

    const legalDisplayBall = isLegal ? legalInOverBefore + 1 : legalInOverBefore;
    const overDisplay = `${over - 1}.${legalDisplayBall}`;

    const batter = opts.batter || scBefore.striker;
    const nonStriker = scBefore.nonStriker;
    const bowler = opts.bowler || scBefore.currentBowler;

    const fieldingTeam = innings === 1 ? match.teamB : match.teamA;
    const fielder =
      isWicket && (wicketType === 'caught' || wicketType === 'run_out' || wicketType === 'stumped')
        ? fieldingTeam.players[Math.floor(Math.random() * fieldingTeam.players.length)]
        : undefined;

    const seq = this.store.getNextSeq(matchId);
    const draftBall: BallEvent = {
      seq,
      matchId,
      innings,
      over,
      ballInOver: isLegal ? legalInOverBefore + 1 : Math.max(1, legalInOverBefore),
      overDisplay,
      batter,
      nonStriker,
      bowler,
      runsOffBat,
      extraRuns,
      totalRuns,
      extraType,
      isLegal,
      isWicket,
      wicketType,
      dismissedBatter: isWicket ? batter : undefined,
      fielder,
      commentary: opts.commentary || '',
      commentarySource: opts.commentary ? 'system' : 'pending',
      timestamp: new Date().toISOString(),
    };

    if (!draftBall.commentary) {
      draftBall.commentary = buildDeterministicCommentary(draftBall);
      draftBall.commentarySource = 'system';
    }

    this.store.appendBall(matchId, draftBall);

    const afterBalls = this.store.getBalls(matchId, 0);
    const scAfter = computeScorecard(match, afterBalls);
    const innAfter = scAfter.innings[innings - 1];

    if (scAfter.phase === 'completed') {
      this.store.updateMatch(matchId, { status: 'completed' });
    } else if (match.status !== 'live') {
      this.store.updateMatch(matchId, { status: 'live' });
    }

    let completedOver: { innings: 1 | 2; over: number; actualRuns: number; legalBalls: number } | undefined;
    const overStats = computeOverRuns(afterBalls, innings, over);
    if (scorePredictionsAfter && (overStats.legalBalls >= 6 || innAfter.isComplete)) {
      completedOver = {
        innings,
        over,
        actualRuns: overStats.runs,
        legalBalls: overStats.legalBalls,
      };
    }

    let completedInnings: 1 | 2 | undefined;
    if (innAfter.isComplete && !innBefore.isComplete) {
      completedInnings = innings;
    }

    return { ball: draftBall, completedOver, completedInnings };
  }

  async deliverNextBall(matchId: string, opts: SimulateBallOptions): Promise<BallEvent | null> {
    const result = this.createAndStoreBall(matchId, opts, true);
    if (!result) return null;

    const { ball, completedOver, completedInnings } = result;
    const match = this.store.getMatch(matchId);
    if (!match) return ball;

    // 1. Immediately broadcast the ball (< 5ms) so AI commentary NEVER blocks the live feed
    await this.hub.broadcastBall(matchId, ball);

    // 2. Score predictions for completed over & broadcast updated leaderboard
    if (completedOver) {
      await this.scoreCompletedOver(matchId, completedOver.innings, completedOver.over, completedOver.actualRuns);
    }

    // 3. Optional AI commentary on key events only (opt-in via ENABLE_AI_BALL_COMMENTARY=true with cooldown)
    // Keeps daily free-tier Gemini quota reserved for interactive Ask the Match, moderation, and innings summaries.
    const cycleAtStart = match.seasonCycle;
    const aiCommentaryEnabled = process.env.ENABLE_AI_BALL_COMMENTARY === 'true';
    const isKeyEvent = ball.isWicket || ball.runsOffBat === 6;
    const now = Date.now();
    const shouldGenerateAiCommentary =
      aiCommentaryEnabled &&
      !opts.skipAiCommentary &&
      !opts.commentary &&
      isKeyEvent &&
      this.hub.getClientCount(matchId) > 0 &&
      now - this.lastAiCommentaryAt >= 60_000;

    if (shouldGenerateAiCommentary) {
      this.lastAiCommentaryAt = now;
      const snapshot = computeScorecard(match, this.store.getBalls(matchId, 0));
      void generateBallCommentary(ball, snapshot).then(async ({ text, source }) => {
        const latest = this.store.getMatch(matchId);
        if (!latest || latest.seasonCycle !== cycleAtStart) return;
        if (source === 'ai') {
          this.store.updateBallCommentary(matchId, ball.seq, text, source);
          await this.hub.broadcast(matchId, {
            type: 'commentary_update',
            matchId,
            seq: ball.seq,
            commentary: text,
            commentarySource: source,
          });
        }
      });
    }

    // 4. Fire-and-forget AI innings summary when an innings completes (G2)
    if (completedInnings) {
      const scForSummary = computeScorecard(match, this.store.getBalls(matchId, 0));
      const inn = scForSummary.innings[completedInnings - 1];
      if (inn) {
        const factSheet = this.buildMiniFactSheet(match, inn);
        void generateInningsSummary(inn, factSheet).then(async (generated) => {
          const latest = this.store.getMatch(matchId);
          if (!latest || latest.seasonCycle !== cycleAtStart) return;
          const saved = this.store.saveSummary({
            matchId,
            innings: completedInnings,
            battingTeam: inn.battingTeam,
            finalScore: `${inn.runs}/${inn.wickets} (${inn.overs} ov)`,
            headline: generated.headline,
            highlights: generated.highlights,
            source: generated.source,
          });
          await this.hub.broadcast(matchId, {
            type: 'innings_summary',
            matchId,
            summary: saved,
          });
        });
      }
    }

    return ball;
  }

  private buildMiniFactSheet(match: MatchInfo, inn: ReturnType<typeof computeScorecard>['innings'][number]): string {
    const batters = inn.batters
      .map((b) => `${b.name}: ${b.runs} (${b.balls}b, ${b.fours}x4, ${b.sixes}x6, ${b.dismissalText})`)
      .join('\n');
    const bowlers = inn.bowlers
      .map((bw) => `${bw.name}: ${bw.overs} ov, ${bw.runs}r, ${bw.wickets}w, econ ${bw.economy}`)
      .join('\n');
    const fow = inn.fallOfWickets.map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`).join(', ');
    return [
      `Match: ${match.title}`,
      `Innings ${inn.innings}: ${inn.battingTeam} ${inn.runs}/${inn.wickets} in ${inn.overs} ov (RR ${inn.runRate})`,
      `Extras: ${inn.extras.total} (wd ${inn.extras.wides}, nb ${inn.extras.noBalls}, b ${inn.extras.byes}, lb ${inn.extras.legByes})`,
      `Batters:\n${batters}`,
      `Bowlers:\n${bowlers}`,
      fow ? `Fall of wickets: ${fow}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async scoreCompletedOver(
    matchId: string,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
  ): Promise<void> {
    const preds = this.store.getPredictions(matchId);
    const updated: typeof preds = [];
    let actualBucket: '0-5' | '6-10' | '11+' = '0-5';

    for (const pred of preds) {
      if (pred.innings === innings && pred.over === over && pred.status === 'pending') {
        const result = scorePrediction(pred.bucket, actualRuns);
        pred.status = 'scored';
        pred.actualRuns = actualRuns;
        pred.actualBucket = result.actualBucket;
        pred.pointsAwarded = result.points;
        pred.scoredAt = new Date().toISOString();
        actualBucket = result.actualBucket;
        updated.push(pred);
      }
    }

    if (updated.length > 0) {
      this.store.savePredictionUpdates(updated);
      const leaderboard = computeLeaderboard(this.store.getPredictions(matchId));
      await this.hub.broadcast(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard,
        scoredOver: { innings, over, actualRuns, actualBucket },
      });
    }
  }
}
