import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerFromMatchData,
  buildMatchFactSheet,
  calculateRunRate,
  canPlacePrediction,
  computeLeaderboard,
  computeScorecard,
  formatOvers,
  getOverBucket,
  scorePrediction,
  SlidingWindowRateLimiter,
} from './cricket';
import { buildBallsForManualScore, parseOversToLegalBalls } from './scoreBuilder';
import type { BallEvent, MatchInfo, PredictionRecord } from './types';

const SAMPLE_MATCH: MatchInfo = {
  id: 'test-match',
  title: 'India vs Australia',
  series: 'Test Series',
  venue: 'Mumbai',
  format: 'T6',
  totalOvers: 6,
  teamA: {
    code: 'IND',
    name: 'India',
    color: '#1D4ED8',
    players: ['A1', 'A2', 'A3', 'A4'],
    bowlers: ['AB1', 'AB2'],
  },
  teamB: {
    code: 'AUS',
    name: 'Australia',
    color: '#B45309',
    players: ['B1', 'B2', 'B3', 'B4'],
    bowlers: ['BB1', 'BB2'],
  },
  status: 'live',
  toss: 'India bat',
  isSimulated: false,
  seasonCycle: 1,
  updatedAt: '2026-12-21T00:00:00.000Z',
};

function makeBall(overrides: Partial<BallEvent>): BallEvent {
  return {
    seq: 1,
    matchId: 'test-match',
    innings: 1,
    over: 1,
    ballInOver: 1,
    overDisplay: '0.1',
    batter: 'A1',
    nonStriker: 'A2',
    bowler: 'BB1',
    runsOffBat: 0,
    extraRuns: 0,
    totalRuns: 0,
    extraType: 'none',
    isLegal: true,
    isWicket: false,
    commentary: 'Dot ball',
    commentarySource: 'system',
    timestamp: '2026-12-21T00:00:00.000Z',
    ...overrides,
  };
}

test('formatOvers counts strictly legal balls and never prints x.6', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(13), '2.1');
  assert.equal(formatOvers(36), '6.0');
});

test('calculateRunRate handles zero balls and computes exact rates', () => {
  assert.equal(calculateRunRate(10, 0), 0);
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(calculateRunRate(15, 10), 9);
});

test('computeScorecard excludes wides and no-balls from legal ball count and tracks extras correctly', () => {
  const balls: BallEvent[] = [
    makeBall({ seq: 1, runsOffBat: 4, totalRuns: 4, overDisplay: '0.1' }),
    makeBall({
      seq: 2,
      runsOffBat: 0,
      extraRuns: 1,
      totalRuns: 1,
      extraType: 'wide',
      isLegal: false,
      overDisplay: '0.1',
    }),
    makeBall({
      seq: 3,
      runsOffBat: 2,
      extraRuns: 1,
      totalRuns: 3,
      extraType: 'no_ball',
      isLegal: false,
      overDisplay: '0.1',
    }),
    makeBall({
      seq: 4,
      runsOffBat: 0,
      totalRuns: 0,
      isWicket: true,
      wicketType: 'bowled',
      dismissedBatter: 'A1',
      overDisplay: '0.2',
    }),
    makeBall({
      seq: 5,
      batter: 'A3',
      runsOffBat: 6,
      totalRuns: 6,
      overDisplay: '0.3',
    }),
  ];

  const sc = computeScorecard(SAMPLE_MATCH, balls);
  const inn1 = sc.innings[0];
  assert.equal(inn1.runs, 14);
  assert.equal(inn1.wickets, 1);
  assert.equal(inn1.legalBalls, 3);
  assert.equal(inn1.overs, '0.3');
  assert.equal(inn1.extras.total, 2);
  assert.equal(inn1.extras.wides, 1);
  assert.equal(inn1.extras.noBalls, 1);
  assert.equal(inn1.fallOfWickets.length, 1);
  assert.equal(inn1.fallOfWickets[0].score, 8);
  assert.equal(inn1.batters.find((b) => b.name === 'A1')?.runs, 6);
  assert.equal(inn1.batters.find((b) => b.name === 'A1')?.balls, 3); // wide excluded
  assert.equal(sc.topScorer?.name, 'A3'); // 6 off 1 ball beats 6 off 3 balls on tie-breaker
  assert.equal(sc.topWicketTaker?.name, 'BB1');
  assert.equal(sc.topWicketTaker?.wickets, 1);
});

test('prediction buckets and scoring award 10 exact, 3 adjacent, 0 miss', () => {
  assert.equal(getOverBucket(0), '0-5');
  assert.equal(getOverBucket(5), '0-5');
  assert.equal(getOverBucket(6), '6-10');
  assert.equal(getOverBucket(10), '6-10');
  assert.equal(getOverBucket(11), '11+');
  assert.equal(getOverBucket(24), '11+');

  assert.equal(scorePrediction('0-5', 3).points, 10);
  assert.equal(scorePrediction('0-5', 8).points, 3);
  assert.equal(scorePrediction('0-5', 14).points, 0);
  assert.equal(scorePrediction('6-10', 2).points, 3);
  assert.equal(scorePrediction('6-10', 9).points, 10);
  assert.equal(scorePrediction('6-10', 15).points, 3);
  assert.equal(scorePrediction('11+', 4).points, 0);
  assert.equal(scorePrediction('11+', 7).points, 3);
  assert.equal(scorePrediction('11+', 12).points, 10);
});

test('canPlacePrediction enforces locking once over starts and forbids double predictions', () => {
  const balls = [makeBall({ seq: 1, innings: 1, over: 1 })];
  const existing: PredictionRecord[] = [
    {
      id: 'p1',
      matchId: 'test-match',
      userId: 'u1',
      userName: 'Rohan',
      innings: 1,
      over: 2,
      bucket: '6-10',
      status: 'pending',
      createdAt: '2026-12-21T00:00:00.000Z',
    },
  ];

  const locked = canPlacePrediction(SAMPLE_MATCH, balls, existing, 'u2', 1, 1);
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.status, 409);

  const duplicate = canPlacePrediction(SAMPLE_MATCH, balls, existing, 'u1', 1, 2);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.status, 409);

  const allowed = canPlacePrediction(SAMPLE_MATCH, balls, existing, 'u2', 1, 2);
  assert.equal(allowed.ok, true);
});

test('computeLeaderboard ranks by points then exact hits', () => {
  const preds: PredictionRecord[] = [
    {
      id: '1',
      matchId: 'm',
      userId: 'u1',
      userName: 'Alice',
      innings: 1,
      over: 1,
      bucket: '0-5',
      status: 'scored',
      pointsAwarded: 10,
      createdAt: '',
    },
    {
      id: '2',
      matchId: 'm',
      userId: 'u2',
      userName: 'Bob',
      innings: 1,
      over: 1,
      bucket: '0-5',
      status: 'scored',
      pointsAwarded: 3,
      createdAt: '',
    },
    {
      id: '3',
      matchId: 'm',
      userId: 'u2',
      userName: 'Bob',
      innings: 1,
      over: 2,
      bucket: '6-10',
      status: 'scored',
      pointsAwarded: 10,
      createdAt: '',
    },
  ];
  const lb = computeLeaderboard(preds);
  assert.equal(lb[0].name, 'Bob');
  assert.equal(lb[0].points, 13);
  assert.equal(lb[0].rank, 1);
  assert.equal(lb[1].name, 'Alice');
  assert.equal(lb[1].points, 10);
  assert.equal(lb[1].rank, 2);
});

test('SlidingWindowRateLimiter allows 5 messages in 10 seconds and blocks the 6th', () => {
  const limiter = new SlidingWindowRateLimiter(5, 10_000);
  for (let i = 0; i < 5; i++) {
    const r = limiter.check('u1:demo', 1000 + i * 500);
    assert.equal(r.allowed, true);
  }
  const blocked = limiter.check('u1:demo', 4000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);

  // After window slides past first message
  const recovered = limiter.check('u1:demo', 11_001);
  assert.equal(recovered.allowed, true);
});

test('buildMatchFactSheet embeds exact recorded numbers for grounded AI Q&A', () => {
  const balls = [
    makeBall({ seq: 1, batter: 'V. Kohli', bowler: 'M. Starc', runsOffBat: 6, totalRuns: 6 }),
  ];
  const sheet = buildMatchFactSheet(SAMPLE_MATCH, balls);
  assert.match(sheet, /V\. Kohli: 6 \(1b, 0x4, 1x6/);
  assert.match(sheet, /TOTAL RECORDED BALLS: 1/);
});

test('answerFromMatchData answers live match questions accurately and refuses outside trivia', () => {
  const balls: BallEvent[] = [
    makeBall({
      seq: 1,
      batter: 'V. Kohli',
      nonStriker: 'R. Sharma',
      bowler: 'M. Starc',
      runsOffBat: 6,
      totalRuns: 6,
      overDisplay: '0.1',
    }),
    makeBall({
      seq: 2,
      batter: 'R. Sharma',
      nonStriker: 'V. Kohli',
      bowler: 'M. Starc',
      runsOffBat: 0,
      extraRuns: 1,
      totalRuns: 1,
      extraType: 'wide',
      isLegal: false,
      overDisplay: '0.1',
    }),
    makeBall({
      seq: 3,
      batter: 'R. Sharma',
      nonStriker: 'V. Kohli',
      bowler: 'M. Starc',
      isWicket: true,
      wicketType: 'bowled',
      dismissedBatter: 'R. Sharma',
      overDisplay: '0.2',
    }),
  ];

  const topScorerAns = answerFromMatchData('Who is the top scorer so far?', SAMPLE_MATCH, balls);
  assert.match(topScorerAns, /V\. Kohli/);
  assert.match(topScorerAns, /6 runs off 1 ball/);

  const bowlerAns = answerFromMatchData('Which bowler has the most wickets?', SAMPLE_MATCH, balls);
  assert.match(bowlerAns, /M\. Starc/);
  assert.match(bowlerAns, /1 wicket/);

  const extrasAns = answerFromMatchData('What is the current run rate and extras?', SAMPLE_MATCH, balls);
  assert.match(extrasAns, /1 extras/);
  assert.match(extrasAns, /wd 1/);

  const playerAns = answerFromMatchData('How is Kohli playing?', SAMPLE_MATCH, balls);
  assert.match(playerAns, /V\. Kohli/);
  assert.match(playerAns, /1x6/);

  const refusedAns = answerFromMatchData('Who won the 1983 World Cup?', SAMPLE_MATCH, balls);
  assert.match(refusedAns, /cannot answer that from the live match data/i);
  assert.doesNotMatch(refusedAns, /India won|Kapil/i);
});

test('parseOversToLegalBalls validates cricket overs notation', () => {
  assert.equal(parseOversToLegalBalls('0.0'), 0);
  assert.equal(parseOversToLegalBalls('14.2'), 86);
  assert.equal(parseOversToLegalBalls('6'), 36);
  assert.equal(parseOversToLegalBalls('5.6'), null);
  assert.equal(parseOversToLegalBalls('5.7'), null);
  assert.equal(parseOversToLegalBalls('-1.2'), null);
  assert.equal(parseOversToLegalBalls('abc'), null);
});

test('buildBallsForManualScore reproduces exact runs, wickets, and overs', () => {
  const t20Match: MatchInfo = { ...SAMPLE_MATCH, format: 'T20', totalOvers: 20 };

  const balls2Inn = buildBallsForManualScore(
    t20Match,
    { runs: 168, wickets: 4, overs: '16.0' },
    { runs: 45, wickets: 1, overs: '4.3' },
  );
  const sc = computeScorecard(t20Match, balls2Inn);
  assert.equal(sc.innings[0].runs, 168);
  assert.equal(sc.innings[0].wickets, 4);
  assert.equal(sc.innings[0].overs, '16.0');
  assert.equal(sc.innings[1]?.runs, 45);
  assert.equal(sc.innings[1]?.wickets, 1);
  assert.equal(sc.innings[1]?.overs, '4.3');
  for (let i = 0; i < balls2Inn.length; i++) {
    assert.equal(balls2Inn[i].seq, i + 1);
  }

  const zeroBalls = buildBallsForManualScore(t20Match, { runs: 0, wickets: 0, overs: '0.0' });
  assert.equal(zeroBalls.length, 0);

  const extraAtZero = buildBallsForManualScore(t20Match, { runs: 5, wickets: 1, overs: '0.0' });
  const zeroSc = computeScorecard(t20Match, extraAtZero);
  assert.equal(zeroSc.innings[0].runs, 5);
  assert.equal(zeroSc.innings[0].wickets, 1);
  assert.equal(zeroSc.innings[0].overs, '0.0');
});
