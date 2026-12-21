import { Lock, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { PREDICTION_BUCKETS } from '../lib/cricket';
import type {
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
} from '../lib/types';

interface PredictionsPanelProps {
  matchId: string;
  scorecard: MatchScorecard | null;
  user: PublicUser | null;
  leaderboard: LeaderboardEntry[];
  onLeaderboardUpdate: (lb: LeaderboardEntry[]) => void;
  onRequestAuth: () => void;
  scoredSignal: number;
}

const BUCKET_META: Record<PredictionBucket, { label: string; hint: string }> = {
  '0-5': { label: '0–5 runs', hint: 'Quiet over' },
  '6-10': { label: '6–10 runs', hint: 'Steady scoring' },
  '11+': { label: '11+ runs', hint: 'Big over' },
};

export function PredictionsPanel({
  matchId,
  scorecard,
  user,
  leaderboard,
  onLeaderboardUpdate,
  onRequestAuth,
  scoredSignal,
}: PredictionsPanelProps) {
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(matchId)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => {});
  }, [matchId, user, scoredSignal]);

  const targetInnings: 1 | 2 = scorecard?.currentInnings ?? 1;
  const maxOvers = scorecard?.totalOvers ?? 6;
  const rawNextOver = scorecard?.nextPredictableOver ?? 1;
  const isOverWindowClosed =
    !scorecard || scorecard.phase === 'completed' || rawNextOver > maxOvers;

  const existingForNextOver = !isOverWindowClosed
    ? myPredictions.find((p) => p.innings === targetInnings && p.over === rawNextOver)
    : undefined;

  const handleSubmit = async (bucket: PredictionBucket) => {
    setFeedback(null);
    if (!user) {
      onRequestAuth();
      return;
    }
    if (isOverWindowClosed) return;
    setSelectedBucket(bucket);
    setSubmitting(true);
    try {
      const res = await api.placePrediction(matchId, {
        innings: targetInnings,
        over: rawNextOver,
        bucket,
      });
      setMyPredictions((prev) => [res.prediction, ...prev]);
      onLeaderboardUpdate(res.leaderboard);
      setFeedback({
        kind: 'success',
        text: `Locked ${bucket} runs for Innings ${targetInnings}, Over ${rawNextOver}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to save prediction.';
      setFeedback({ kind: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Prediction Card */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#111915]">
            {isOverWindowClosed
              ? 'Next over prediction closed'
              : `Predict Innings ${targetInnings} · Over ${rawNextOver}`}
          </h3>
          <span className="text-xs text-[#526059]">10 exact · 3 adjacent</span>
        </div>

        {isOverWindowClosed ? (
          <p className="text-xs text-[#526059] py-3 px-3.5 rounded-lg bg-[#F4F5F2] flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {scorecard?.phase === 'completed'
              ? 'Match finished. Predictions reopen when the next loop begins.'
              : `All ${maxOvers} overs in this innings have already started.`}
          </p>
        ) : existingForNextOver ? (
          <div className="py-3 px-3.5 rounded-lg bg-[#F0F7F2] border border-[#CBE4D3] text-sm text-[#111915]">
            <p className="font-medium">
              Your pick is locked: <span className="font-mono-num">{existingForNextOver.bucket}</span>{' '}
              runs for Over {existingForNextOver.over}.
            </p>
            <p className="text-xs text-[#3C5C47] mt-0.5">
              Scored automatically once 6 legal balls are bowled in Over {existingForNextOver.over}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {PREDICTION_BUCKETS.map((bucket) => {
              const meta = BUCKET_META[bucket];
              const isSelected = selectedBucket === bucket;
              return (
                <button
                  key={bucket}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit(bucket)}
                  className={`min-h-[60px] px-2 py-2.5 rounded-xl border text-center transition-colors disabled:opacity-60 ${
                    isSelected
                      ? 'bg-[#0E1F19] text-white border-[#0E1F19]'
                      : 'bg-white text-[#111915] border-[#D4D9D2] hover:bg-[#F1F3EE]'
                  }`}
                >
                  <div className="font-mono-num text-sm font-semibold whitespace-nowrap">
                    {meta.label}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 whitespace-nowrap ${
                      isSelected ? 'text-[#C8D4CE]' : 'text-[#526059]'
                    }`}
                  >
                    {meta.hint}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!user && !isOverWindowClosed && (
          <p className="text-xs text-[#526059]">
            <button
              type="button"
              onClick={onRequestAuth}
              className="font-semibold text-[#0E1F19] underline underline-offset-2"
            >
              Sign in
            </button>{' '}
            to lock predictions and climb the live leaderboard.
          </p>
        )}

        {feedback && (
          <p
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`text-xs font-medium ${
              feedback.kind === 'error' ? 'text-[#B91C1C]' : 'text-[#15803D]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* User prediction history */}
      {myPredictions.length > 0 && (
        <div className="pt-4 border-t border-[#E1E4DF] space-y-2">
          <h4 className="text-xs font-semibold text-[#526059]">Your picks</h4>
          <ul className="divide-y divide-[#ECEFEA] text-xs">
            {myPredictions.slice(0, 6).map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#111915]">
                  Inn {p.innings} · Over {p.over} · Pick{' '}
                  <strong className="font-mono-num">{p.bucket}</strong>
                </span>
                <span className="font-mono-num text-[#526059]">
                  {p.status === 'pending'
                    ? 'Pending'
                    : `${p.actualRuns}r (+${p.pointsAwarded ?? 0} pts)`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Live Leaderboard */}
      <div className="pt-4 border-t border-[#E1E4DF] space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#111915] flex items-center gap-1.5">
            <Trophy className="w-4 h-4 text-[#B45309]" aria-hidden="true" />
            Live leaderboard
          </h3>
          <span className="text-xs text-[#526059] font-mono-num">{leaderboard.length} ranked</span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-[#526059] py-4 text-center">
            No predictions scored yet. Be the first fan to predict the next over.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[#526059] border-b border-[#E1E4DF]">
                <tr>
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 px-2">Fan</th>
                  <th className="py-2 px-2 text-right">Exact</th>
                  <th className="py-2 px-2 text-right">Adj</th>
                  <th className="py-2 pl-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFEA]">
                {leaderboard.map((entry) => (
                  <tr
                    key={entry.userId}
                    className={entry.userId === user?.id ? 'bg-[#F0F7F2] font-semibold' : ''}
                  >
                    <td className="py-2 pr-2 font-mono-num text-[#526059]">{entry.rank}</td>
                    <td className="py-2 px-2 text-[#111915] truncate max-w-[140px]">{entry.name}</td>
                    <td className="py-2 px-2 text-right font-mono-num text-[#526059]">
                      {entry.exactHits}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num text-[#526059]">
                      {entry.adjacentHits}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono-num font-semibold text-[#111915]">
                      {entry.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
