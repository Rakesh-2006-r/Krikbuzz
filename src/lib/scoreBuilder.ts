import type { BallEvent, MatchInfo, WicketType } from './types';

export interface ManualInningsInput {
  runs: number;
  wickets: number;
  overs: string;
}

/**
 * Parses cricket overs notation (e.g. "14.2" -> 86 legal balls, "6" -> 36).
 * Returns null if format is invalid or ball remainder is >= 6.
 */
export function parseOversToLegalBalls(oversInput: string | number): number | null {
  const str = String(oversInput).trim();
  if (!/^\d+(\.\d)?$/.test(str)) return null;
  const [ovStr, ballStr = '0'] = str.split('.');
  const completedOvers = Number.parseInt(ovStr, 10);
  const remBalls = Number.parseInt(ballStr, 10);
  if (!Number.isFinite(completedOvers) || !Number.isFinite(remBalls)) return null;
  if (completedOvers < 0 || remBalls < 0 || remBalls > 5) return null;
  return completedOvers * 6 + remBalls;
}

/**
 * Synthesizes an exact, strictly sequenced ball log matching the requested
 * innings totals (runs, wickets, legal overs) so every scorecard, ball feed,
 * AI fact sheet, and WebSocket replay stays 100% consistent.
 */
export function buildBallsForManualScore(
  match: MatchInfo,
  innings1: ManualInningsInput,
  innings2?: ManualInningsInput,
): BallEvent[] {
  const maxLegal = match.totalOvers * 6;
  const allBalls: BallEvent[] = [];
  let seq = 1;

  const generateInnings = (innings: 1 | 2, input: ManualInningsInput) => {
    const legalBalls = Math.min(maxLegal, parseOversToLegalBalls(input.overs) ?? 0);
    const targetRuns = Math.max(0, Math.floor(input.runs));
    const targetWickets = Math.min(10, Math.max(0, Math.floor(input.wickets)));

    const batTeam = innings === 1 ? match.teamA : match.teamB;
    const bowlTeam = innings === 1 ? match.teamB : match.teamA;
    const batters = batTeam.players.length > 0 ? batTeam.players : ['Batter 1', 'Batter 2'];
    const bowlers = bowlTeam.bowlers.length > 0 ? bowlTeam.bowlers : ['Bowler 1'];
    const timestamp = new Date().toISOString();

    if (legalBalls === 0 && targetRuns === 0 && targetWickets === 0) {
      return;
    }

    // If runs or wickets are recorded at 0.0 overs, emit wide / run-out extras without consuming legal balls
    if (legalBalls === 0) {
      if (targetRuns > 0) {
        allBalls.push({
          seq: seq++,
          matchId: match.id,
          innings,
          over: 1,
          ballInOver: 1,
          overDisplay: '0.0',
          batter: batters[0],
          nonStriker: batters[1] || batters[0],
          bowler: bowlers[0],
          runsOffBat: 0,
          extraRuns: targetRuns,
          totalRuns: targetRuns,
          extraType: 'wide',
          isLegal: false,
          isWicket: false,
          commentary: `0.0 — Score updated to ${targetRuns}/${targetWickets} by match director.`,
          commentarySource: 'system',
          timestamp,
        });
      }
      for (let w = 0; w < targetWickets; w++) {
        const outBatter = batters[Math.min(w, batters.length - 1)];
        const nonStriker = batters[Math.min(w + 1, batters.length - 1)];
        allBalls.push({
          seq: seq++,
          matchId: match.id,
          innings,
          over: 1,
          ballInOver: 1,
          overDisplay: '0.0',
          batter: outBatter,
          nonStriker,
          bowler: bowlers[0],
          runsOffBat: 0,
          extraRuns: 0,
          totalRuns: 0,
          extraType: 'none',
          isLegal: false,
          isWicket: true,
          wicketType: 'run_out',
          dismissedBatter: outBatter,
          commentary: `0.0 — WICKET! ${outBatter} run out.`,
          commentarySource: 'system',
          timestamp,
        });
      }
      return;
    }

    // Reserve wicket balls from the end-biased slots so non-wicket balls carry runs cleanly
    const wicketIndices = new Set<number>();
    for (let w = 1; w <= targetWickets && w <= legalBalls; w++) {
      const idx = Math.min(
        legalBalls - 1,
        Math.max(0, Math.floor((w * legalBalls) / (targetWickets + 1))),
      );
      let candidate = idx;
      while (wicketIndices.has(candidate) && candidate > 0) candidate -= 1;
      while (wicketIndices.has(candidate) && candidate < legalBalls - 1) candidate += 1;
      wicketIndices.add(candidate);
    }

    const scoringSlots: number[] = [];
    for (let i = 0; i < legalBalls; i++) {
      if (!wicketIndices.has(i)) scoringSlots.push(i);
    }

    const runsByBall = new Array<number>(legalBalls).fill(0);
    let remaining = targetRuns;
    let extraOnFirstBall = 0;

    if (scoringSlots.length > 0 && remaining > 0) {
      // Distribute up to 6 runs per scoring legal ball across available slots
      const maxBatCapacity = scoringSlots.length * 6;
      if (remaining > maxBatCapacity) {
        extraOnFirstBall = remaining - maxBatCapacity;
        remaining = maxBatCapacity;
      }
      // Spread runs smoothly: first fill sixes/fours/singles evenly
      const base = Math.floor(remaining / scoringSlots.length);
      let rem = remaining - base * scoringSlots.length;
      for (const slot of scoringSlots) {
        const add = rem > 0 ? 1 : 0;
        runsByBall[slot] = Math.min(6, base + add);
        if (rem > 0) rem -= 1;
      }
    } else if (remaining > 0) {
      // All legal balls were wickets -> add remaining runs as a wide extra
      extraOnFirstBall = remaining;
    }

    if (extraOnFirstBall > 0) {
      allBalls.push({
        seq: seq++,
        matchId: match.id,
        innings,
        over: 1,
        ballInOver: 1,
        overDisplay: '0.0',
        batter: batters[0],
        nonStriker: batters[1] || batters[0],
        bowler: bowlers[0],
        runsOffBat: 0,
        extraRuns: extraOnFirstBall,
        totalRuns: extraOnFirstBall,
        extraType: 'wide',
        isLegal: false,
        isWicket: false,
        commentary: `0.0 — Director score adjustment (+${extraOnFirstBall} extra runs).`,
        commentarySource: 'system',
        timestamp,
      });
    }

    let strikerIdx = 0;
    let nonStrikerIdx = Math.min(1, batters.length - 1);
    let nextBatterIdx = Math.min(2, batters.length - 1);
    const wicketTypes: WicketType[] = ['caught', 'bowled', 'lbw', 'run_out'];
    let fallen = 0;

    for (let i = 0; i < legalBalls; i++) {
      const over = Math.floor(i / 6) + 1;
      const ballInOver = (i % 6) + 1;
      const overDisplay = `${over - 1}.${ballInOver}`;
      const batter = batters[strikerIdx] || batters[0];
      const nonStriker = batters[nonStrikerIdx] || batters[0];
      const bowler = bowlers[(over - 1) % bowlers.length] || bowlers[0];
      const isWicket = wicketIndices.has(i);
      const runsOffBat = isWicket ? 0 : runsByBall[i];
      const wicketType = isWicket ? wicketTypes[fallen % wicketTypes.length] : undefined;

      allBalls.push({
        seq: seq++,
        matchId: match.id,
        innings,
        over,
        ballInOver,
        overDisplay,
        batter,
        nonStriker,
        bowler,
        runsOffBat,
        extraRuns: 0,
        totalRuns: runsOffBat,
        extraType: 'none',
        isLegal: true,
        isWicket,
        wicketType,
        dismissedBatter: isWicket ? batter : undefined,
        commentary: isWicket
          ? `${overDisplay} — WICKET! ${batter} is out (${wicketType}) off ${bowler}.`
          : runsOffBat === 6
            ? `${overDisplay} — SIX! ${batter} clears the rope off ${bowler}.`
            : runsOffBat === 4
              ? `${overDisplay} — FOUR! ${batter} finds the boundary off ${bowler}.`
              : runsOffBat === 0
                ? `${overDisplay} — Dot ball from ${bowler}.`
                : `${overDisplay} — ${batter} takes ${runsOffBat} run${runsOffBat === 1 ? '' : 's'} off ${bowler}.`,
        commentarySource: 'system',
        timestamp,
      });

      if (isWicket) {
        fallen += 1;
        strikerIdx = nextBatterIdx;
        nextBatterIdx = Math.min(nextBatterIdx + 1, batters.length - 1);
      } else if (runsOffBat % 2 === 1) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
      if (ballInOver === 6) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }
  };

  generateInnings(1, innings1);
  if (innings2) {
    generateInnings(2, innings2);
  }

  return allBalls;
}
