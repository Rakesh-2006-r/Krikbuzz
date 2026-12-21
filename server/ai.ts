import { GoogleGenAI } from '@google/genai';
import { answerFromMatchData } from '../src/lib/cricket';
import type { BallEvent, InningsScorecard, MatchInfo, MatchScorecard } from '../src/lib/types';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

const FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_ASK_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;

// Per-model cooldown after a 429 / RESOURCE_EXHAUSTED so we stop hammering exhausted free-tier quotas
const quotaBlockedUntil = new Map<string, number>();

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b429\b|rate\s*limit|resource_exhausted|quota/i.test(msg);
}

function isModelBlocked(model: string): boolean {
  const until = quotaBlockedUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    quotaBlockedUntil.delete(model);
    return false;
  }
  return true;
}

function markModelRateLimited(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  let cooldownMs = 15 * 60_000; // default 15 minutes
  const hoursMatch = msg.match(/(\d+)\s*h/i);
  const minsMatch = msg.match(/(\d+)\s*m/i);
  const secsMatch = msg.match(/(\d+)\s*s/i);
  if (hoursMatch || minsMatch || secsMatch) {
    const parsedMs =
      (hoursMatch ? Number(hoursMatch[1]) * 3600 : 0) * 1000 +
      (minsMatch ? Number(minsMatch[1]) * 60 : 0) * 1000 +
      (secsMatch ? Number(secsMatch[1]) : 0) * 1000;
    if (parsedMs > 0) {
      cooldownMs = Math.min(Math.max(parsedMs, 60_000), 60 * 60_000);
    }
  }
  quotaBlockedUntil.set(model, Date.now() + cooldownMs);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// Fast deterministic pre-filter for blatant abuse so HTTP 422 works reliably even during API latency
const ABUSIVE_PATTERNS: RegExp[] = [
  /\b(idiot|moron|stupid\s+fool|shut\s+up|kill\s+yourself|die\s+you|hate\s+you|scumbag|trash\s+player|bastard|bitch|fuck|fucking|shithead|asshole|cunt|slut|whore|retard|loser\s+die)\b/i,
  /\b(fix\s+the\s+match|cheater\s+scum|go\s+to\s+hell|kys)\b/i,
];

export function buildDeterministicCommentary(ball: BallEvent): string {
  const overTag = `${ball.overDisplay}`;
  if (ball.isWicket) {
    const how =
      ball.wicketType === 'caught' && ball.fielder
        ? `caught by ${ball.fielder}`
        : ball.wicketType === 'run_out'
          ? 'run out'
          : ball.wicketType === 'lbw'
            ? 'trapped lbw'
            : ball.wicketType === 'stumped'
              ? 'stumped'
              : 'bowled';
    return `${overTag} — WICKET! ${ball.dismissedBatter || ball.batter} is ${how} off ${ball.bowler}.`;
  }
  if (ball.extraType === 'wide') {
    return `${overTag} — Wide ball from ${ball.bowler}, ${ball.extraRuns} extra added.`;
  }
  if (ball.extraType === 'no_ball') {
    return `${overTag} — No-ball from ${ball.bowler}, ${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return `${overTag} — ${ball.extraRuns} ${label}${ball.extraRuns === 1 ? '' : 's'} taken off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 6) {
    return `${overTag} — SIX! ${ball.batter} clears the rope off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overTag} — FOUR! ${ball.batter} finds the boundary off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 0) {
    return `${overTag} — Dot ball from ${ball.bowler} to ${ball.batter}.`;
  }
  return `${overTag} — ${ball.batter} takes ${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} off ${ball.bowler}.`;
}

export async function generateBallCommentary(
  ball: BallEvent,
  scorecard: MatchScorecard,
): Promise<{ text: string; source: 'ai' | 'system' }> {
  const ai = getAiClient();
  if (!ai || isModelBlocked(FAST_MODEL)) {
    return { text: buildDeterministicCommentary(ball), source: 'system' };
  }

  const inn = scorecard.innings[ball.innings - 1];
  const ballFact = JSON.stringify({
    over: ball.overDisplay,
    innings: ball.innings,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType ?? null,
    dismissedBatter: ball.dismissedBatter ?? null,
    fielder: ball.fielder ?? null,
    teamScoreAfterBall: inn ? `${inn.battingTeamCode} ${inn.runs}/${inn.wickets} (${inn.overs})` : null,
  });

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: FAST_MODEL,
        input: `Delivery JSON:\n${ballFact}`,
        system_instruction:
          'You are a crisp TV cricket commentator. Write EXACTLY ONE lively commentary sentence (max 18 words) using ONLY the facts in the Delivery JSON. Never invent ball speeds, shot distances, crowd reactions, weather, or records not present in the JSON. Plain text only, no quotes.',
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      4500,
      'Commentary',
    );
    const text = interaction.output_text?.trim().replace(/^["']|["']$/g, '');
    if (text && text.length > 5 && text.length < 220) {
      return { text, source: 'ai' };
    }
    return { text: buildDeterministicCommentary(ball), source: 'system' };
  } catch (err) {
    if (isRateLimitError(err)) {
      markModelRateLimited(FAST_MODEL, err);
    }
    console.warn('[ai] Commentary generation fallback:', err instanceof Error ? err.message : String(err));
    return { text: buildDeterministicCommentary(ball), source: 'system' };
  }
}

export async function moderateChatMessage(text: string): Promise<{
  allowed: boolean;
  reason: string;
}> {
  const trimmed = text.trim();
  for (const pat of ABUSIVE_PATTERNS) {
    if (pat.test(trimmed)) {
      return {
        allowed: false,
        reason: 'Message blocked by chat moderation for abusive or disrespectful language.',
      };
    }
  }

  const ai = getAiClient();
  if (!ai || isModelBlocked(FAST_MODEL)) {
    return { allowed: true, reason: 'Passed baseline moderation.' };
  }

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: FAST_MODEL,
        input: `Fan chat message: ${JSON.stringify(trimmed)}`,
        system_instruction:
          'You moderate a live cricket fan chat. Block hate speech, slurs, harassment, threats, spam, match-fixing accusations directed at players as abuse, or toxic insults. Allow passionate friendly sports banter (like cheering, predicting overs, debating tactics). Respond strictly as JSON matching the schema.',
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              allowed: { type: 'boolean' },
              reason: { type: 'string' },
            },
            required: ['allowed', 'reason'],
          },
        },
        store: false,
      }),
      2500,
      'Moderation',
    );
    const raw = interaction.output_text?.trim();
    if (!raw) return { allowed: true, reason: 'Allowed.' };
    const parsed = JSON.parse(raw) as { allowed: boolean; reason: string };
    return {
      allowed: Boolean(parsed.allowed),
      reason: parsed.reason || (parsed.allowed ? 'Allowed.' : 'Message violated community guidelines.'),
    };
  } catch (err) {
    if (isRateLimitError(err)) {
      markModelRateLimited(FAST_MODEL, err);
    }
    console.warn('[ai] Moderation API fallback:', err instanceof Error ? err.message : String(err));
    return { allowed: true, reason: 'Allowed by baseline filter.' };
  }
}

export async function askMatchQuestion(
  question: string,
  factSheet: string,
  match: MatchInfo,
  balls: BallEvent[],
): Promise<{
  answer: string;
  grounded: boolean;
  source: 'ai' | 'stats-engine';
  note?: string;
}> {
  const ai = getAiClient();
  if (!ai) {
    return {
      answer: answerFromMatchData(question, match, balls),
      grounded: true,
      source: 'stats-engine',
      note: 'Live match record (add GEMINI_API_KEY in Settings > Secrets for Gemini AI).',
    };
  }

  let sawRateLimit = false;
  let lastError: unknown = null;

  for (const model of PRIMARY_ASK_MODELS) {
    if (isModelBlocked(model)) {
      sawRateLimit = true;
      continue;
    }

    try {
      const thinkingLevel = model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low';
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          input: `LIVE MATCH DATA:\n${factSheet}\n\nFAN QUESTION: ${question}`,
          system_instruction: [
            'You are Krikbuzz Match Analyst.',
            'Answer the fan question STRICTLY using the exact names, scores, overs, wickets, extras, and facts in LIVE MATCH DATA.',
            'NEVER invent, estimate, or recall outside statistics, past World Cups, career averages, stadium capacity, ball speeds, weather, or unrecorded events.',
            'If LIVE MATCH DATA does not contain the answer, respond honestly: "I cannot answer that from the live match data." and briefly note what data is available.',
            'Keep answers concise (1 to 3 sentences), direct, and exact with numbers.',
          ].join(' '),
          generation_config: { thinking_level: thinkingLevel },
          store: false,
        }),
        8000,
        `Ask(${model})`,
      );

      const answer = interaction.output_text?.trim();
      if (answer) {
        return {
          answer,
          grounded: true,
          source: 'ai',
        };
      }
      lastError = new Error(`Empty response received from ${model}.`);
    } catch (err) {
      lastError = err;
      if (isRateLimitError(err)) {
        sawRateLimit = true;
        markModelRateLimited(model, err);
        console.warn(`[ai] ${model} rate-limited; falling back.`);
        continue;
      }
      console.warn(`[ai] Ask fallback after ${model} error:`, err instanceof Error ? err.message : String(err));
    }
  }

  if (sawRateLimit) {
    return {
      answer: answerFromMatchData(question, match, balls),
      grounded: true,
      source: 'stats-engine',
      note: 'Answered directly from the live match record while AI quota resets.',
    };
  }

  // If the key is invalid or a non-quota API error occurred, still give the live match record honestly or propagate auth errors
  const errMsg = lastError instanceof Error ? lastError.message : String(lastError ?? '');
  if (/api_key_invalid|permission_denied|\b401\b|\b403\b/i.test(errMsg)) {
    throw new Error('Gemini API key was rejected. Check GEMINI_API_KEY in Settings > Secrets.');
  }

  return {
    answer: answerFromMatchData(question, match, balls),
    grounded: true,
    source: 'stats-engine',
    note: 'Answered directly from the live match record while Gemini is temporarily unavailable.',
  };
}

export async function generateInningsSummary(
  inn: InningsScorecard,
  factSheet: string,
): Promise<{ headline: string; highlights: string[]; source: 'ai' | 'system' }> {
  const fallbackHeadline = `${inn.battingTeam} finished on ${inn.runs}/${inn.wickets} in ${inn.overs} overs.`;
  const topBat = [...inn.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowl = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const fallbackHighlights = [
    topBat
      ? `${topBat.name} led the batting with ${topBat.runs} runs off ${topBat.balls} balls (${topBat.fours}x4, ${topBat.sixes}x6).`
      : `Team scored ${inn.runs} runs at ${inn.runRate.toFixed(2)} runs per over.`,
    topBowl
      ? `${topBowl.name} returned bowling figures of ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs.`
      : `${inn.wickets} wickets fell across ${inn.overs} overs.`,
    `Extras contributed ${inn.extras.total} runs (wd ${inn.extras.wides}, nb ${inn.extras.noBalls}, b ${inn.extras.byes}, lb ${inn.extras.legByes}).`,
  ];

  const ai = getAiClient();
  if (!ai || isModelBlocked(FAST_MODEL)) {
    return { headline: fallbackHeadline, highlights: fallbackHighlights, source: 'system' };
  }

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: FAST_MODEL,
        input: `Completed innings ${inn.innings} (${inn.battingTeam} ${inn.runs}/${inn.wickets} in ${inn.overs} overs).\n\n${factSheet}`,
        system_instruction:
          'Summarize this completed cricket innings with a punchy headline (max 14 words) and EXACTLY 3 factual highlights grounded strictly in the provided match data. Never invent any numbers. Return strictly JSON.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: { type: 'string' },
              highlights: {
                type: 'array',
                items: { type: 'string' },
                minItems: 3,
                maxItems: 3,
              },
            },
            required: ['headline', 'highlights'],
          },
        },
        store: false,
      }),
      6000,
      'InningsSummary',
    );
    const raw = interaction.output_text?.trim();
    if (!raw) return { headline: fallbackHeadline, highlights: fallbackHighlights, source: 'system' };
    const parsed = JSON.parse(raw) as { headline: string; highlights: string[] };
    if (parsed.headline && Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
      return { headline: parsed.headline, highlights: parsed.highlights, source: 'ai' };
    }
    return { headline: fallbackHeadline, highlights: fallbackHighlights, source: 'system' };
  } catch (err) {
    if (isRateLimitError(err)) {
      markModelRateLimited(FAST_MODEL, err);
    }
    console.warn('[ai] Innings summary fallback:', err instanceof Error ? err.message : String(err));
    return { headline: fallbackHeadline, highlights: fallbackHighlights, source: 'system' };
  }
}
