import { useState } from 'react';
import { formatBallBadge } from '../lib/cricket';
import type { ConnectionState } from '../hooks/useMatchSocket';
import type { MatchInfo, MatchScorecard } from '../lib/types';

const STADIUM_IMAGE = '/src/assets/images/stadium_night_pitch_1797838955328.jpg';

interface ScoreboardHeroProps {
  match: MatchInfo | null;
  scorecard: MatchScorecard | null;
  connectionState: ConnectionState;
  lastReplayedCount: number;
  lastSeq: number;
}

function deliverySquareClass(tone: ReturnType<typeof formatBallBadge>['tone']): string {
  switch (tone) {
    case 'wicket':
      return 'bg-[#B91C1C] text-white border-[#DC2626]';
    case 'six':
      return 'bg-[#1D4ED8] text-white border-[#2563EB]';
    case 'four':
      return 'bg-[#15803D] text-white border-[#16A34A]';
    case 'extra':
      return 'bg-[#92400E] text-white border-[#B45309]';
    case 'dot':
      return 'bg-white/10 text-[#C9D4CE] border-white/15';
    default:
      return 'bg-white/20 text-white border-white/25';
  }
}

export function ScoreboardHero({
  match,
  scorecard,
  connectionState,
  lastReplayedCount,
  lastSeq,
}: ScoreboardHeroProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!match || !scorecard) {
    return (
      <section
        aria-label="Live scoreboard loading"
        className="relative overflow-hidden rounded-2xl bg-[#0E1F19] text-[#F7F8F5] p-6 sm:p-8 min-h-[210px] flex flex-col justify-between"
      >
        <div className="space-y-3 animate-pulse">
          <div className="h-4 w-48 bg-white/15 rounded" />
          <div className="h-12 w-72 bg-white/15 rounded" />
          <div className="h-4 w-64 bg-white/10 rounded" />
        </div>
      </section>
    );
  }

  const activeInn = scorecard.innings[scorecard.currentInnings - 1];
  const prevInn = scorecard.currentInnings === 2 ? scorecard.innings[0] : null;

  const strikerStats = activeInn?.batters.find((b) => b.name === scorecard.striker);
  const nonStrikerStats = activeInn?.batters.find((b) => b.name === scorecard.nonStriker);
  const bowlerStats = activeInn?.bowlers.find((b) => b.name === scorecard.currentBowler);

  const connectionLabel =
    connectionState === 'live'
      ? 'Live stream'
      : connectionState === 'reconnecting'
        ? 'Reconnecting…'
        : connectionState === 'offline'
          ? 'Offline (cached)'
          : 'Connecting…';

  const connectionColor =
    connectionState === 'live'
      ? 'bg-[#22C55E]'
      : connectionState === 'reconnecting'
        ? 'bg-[#F59E0B]'
        : 'bg-[#94A3B8]';

  return (
    <section
      aria-label="Live match scoreboard"
      className="relative overflow-hidden rounded-2xl bg-[#0E1F19] text-[#F7F8F5]"
    >
      {/* Stadium photography with measured contrast scrim */}
      {!imgFailed && (
        <img
          src={STADIUM_IMAGE}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#0E1F19]/95 via-[#0E1F19]/85 to-[#0E1F19]/75"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#0E1F19]/95 via-transparent to-[#0E1F19]/50"
      />

      <div className="relative z-10 p-5 sm:p-7 space-y-5">
        {/* Top meta row (unboxed zero-pill typography) */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-[#C8D4CE]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <span className="font-medium text-[#F7F8F5]">{match.series}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{match.venue}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">{match.format}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0" role="status" aria-live="polite">
            <span
              className={`inline-block h-2 w-2 rounded-full ${connectionColor}`}
              aria-hidden="true"
            />
            <span className="font-medium text-[#F7F8F5]">{connectionLabel}</span>
            {lastReplayedCount > 0 && (
              <span className="text-[#A9BCB2]">· caught up {lastReplayedCount}</span>
            )}
            <span className="text-[#8CA398] font-mono-num">· seq {lastSeq}</span>
          </div>
        </div>

        {/* Main Score Row */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-end">
          <div className="md:col-span-7 space-y-2">
            <div className="flex items-baseline gap-3 flex-wrap">
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white leading-none">
                {activeInn.battingTeamCode}
              </h1>
              <div
                className="font-mono-num text-4xl sm:text-5xl font-semibold tracking-tight text-white leading-none"
                data-testid="live-score"
              >
                {activeInn.runs}/{activeInn.wickets}
              </div>
              <div
                className="font-mono-num text-lg sm:text-xl text-[#C8D4CE]"
                data-testid="live-overs"
              >
                ({activeInn.overs} / {match.totalOvers}.0 ov)
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#D6E0DA]">
              <span>
                vs <strong className="font-semibold text-white">{activeInn.bowlingTeam}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">CRR {activeInn.runRate.toFixed(2)}</span>
              {prevInn && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-[#B5C8BE]">
                    {prevInn.battingTeamCode} {prevInn.runs}/{prevInn.wickets} ({prevInn.overs})
                  </span>
                </>
              )}
              {scorecard.phase === 'innings_2' && scorecard.target !== null && !scorecard.resultText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-[#FDE68A]">
                    Need {scorecard.runsNeeded} off {scorecard.ballsRemaining}b (RRR{' '}
                    {(scorecard.requiredRunRate ?? 0).toFixed(2)})
                  </span>
                </>
              )}
            </div>

            {scorecard.resultText ? (
              <p className="text-sm font-semibold text-[#86EFAC] pt-0.5">{scorecard.resultText}</p>
            ) : (
              <p className="text-xs text-[#A6B9AF] pt-0.5">{match.toss}</p>
            )}
          </div>

          {/* Current Over Ribbon */}
          <div className="md:col-span-5 md:flex md:flex-col md:items-end space-y-2">
            <div className="text-xs text-[#B8C9C0]">
              Over {scorecard.currentOver} deliveries
              {scorecard.phase === 'completed' ? ' · Final' : ''}
            </div>
            <div
              className="flex items-center flex-wrap md:justify-end gap-1.5"
              aria-label="Current over ball sequence"
            >
              {scorecard.thisOver.length === 0 ? (
                <span className="text-xs text-[#9BB0A5]">Waiting for first delivery…</span>
              ) : (
                scorecard.thisOver.map((b) => {
                  const badge = formatBallBadge(b);
                  return (
                    <span
                      key={b.seq}
                      title={`${b.overDisplay}: ${b.commentary}`}
                      className={`inline-flex h-8 min-w-[2rem] px-1.5 items-center justify-center rounded-md border font-mono-num text-xs font-semibold ${deliverySquareClass(
                        badge.tone,
                      )}`}
                    >
                      {badge.label}
                    </span>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Crease Matchup Strip (Hairline top divider, no nested boxes) */}
        <div className="pt-4 border-t border-white/12 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 text-sm">
          <div className="flex items-baseline justify-between sm:block">
            <span className="text-xs text-[#9BB0A5] block">On strike</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="font-semibold text-white truncate">{scorecard.striker}*</span>
              <span className="font-mono-num text-xs text-[#C8D4CE]">
                {strikerStats ? `${strikerStats.runs} (${strikerStats.balls})` : '0 (0)'}
              </span>
            </div>
          </div>

          <div className="flex items-baseline justify-between sm:block">
            <span className="text-xs text-[#9BB0A5] block">Non-striker</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="font-medium text-[#E2EAE6] truncate">{scorecard.nonStriker}</span>
              <span className="font-mono-num text-xs text-[#B5C8BE]">
                {nonStrikerStats ? `${nonStrikerStats.runs} (${nonStrikerStats.balls})` : '0 (0)'}
              </span>
            </div>
          </div>

          <div className="flex items-baseline justify-between sm:block">
            <span className="text-xs text-[#9BB0A5] block">Bowling</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="font-medium text-[#E2EAE6] truncate">{scorecard.currentBowler}</span>
              <span className="font-mono-num text-xs text-[#B5C8BE]">
                {bowlerStats
                  ? `${bowlerStats.wickets}/${bowlerStats.runs} (${bowlerStats.overs})`
                  : '0/0 (0.0)'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
