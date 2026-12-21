import { useMemo, useState } from 'react';
import { formatBallBadge } from '../lib/cricket';
import type { BallEvent, InningsSummary } from '../lib/types';

type FeedFilter = 'all' | 'wickets' | 'boundaries' | 'extras';

interface BallFeedProps {
  balls: BallEvent[];
  summaries: InningsSummary[];
  isLoading: boolean;
}

function badgeToneClasses(tone: ReturnType<typeof formatBallBadge>['tone']): string {
  switch (tone) {
    case 'wicket':
      return 'bg-[#B91C1C] text-white';
    case 'six':
      return 'bg-[#1D4ED8] text-white';
    case 'four':
      return 'bg-[#15803D] text-white';
    case 'extra':
      return 'bg-[#B45309] text-white';
    case 'dot':
      return 'bg-[#ECEFEA] text-[#526059]';
    default:
      return 'bg-[#1E2B24] text-white';
  }
}

export function BallFeed({ balls, summaries, isLoading }: BallFeedProps) {
  const [filter, setFilter] = useState<FeedFilter>('all');

  const orderedNewest = useMemo(() => {
    const sorted = [...balls].sort((a, b) => b.seq - a.seq);
    if (filter === 'wickets') return sorted.filter((b) => b.isWicket);
    if (filter === 'boundaries') return sorted.filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6);
    if (filter === 'extras') return sorted.filter((b) => b.extraType !== 'none');
    return sorted;
  }, [balls, filter]);

  const filterButtons: Array<{ id: FeedFilter; label: string }> = [
    { id: 'all', label: 'All balls' },
    { id: 'wickets', label: 'Wickets' },
    { id: 'boundaries', label: '4s & 6s' },
    { id: 'extras', label: 'Extras' },
  ];

  return (
    <section
      aria-label="Ball-by-ball commentary feed"
      className="bg-white border border-[#E1E4DF] rounded-2xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#E1E4DF] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111915]">Ball-by-ball feed</h2>
          <p className="text-xs text-[#526059] mt-0.5 font-mono-num">
            {balls.length} deliveries recorded · ordered by sequence
          </p>
        </div>

        <div
          className="flex items-center gap-1 p-1 bg-[#F1F3EE] rounded-lg"
          role="tablist"
          aria-label="Filter commentary deliveries"
        >
          {filterButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              role="tab"
              aria-selected={filter === btn.id}
              onClick={() => setFilter(btn.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                filter === btn.id
                  ? 'bg-white text-[#111915] shadow-xs'
                  : 'text-[#526059] hover:text-[#111915]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Completed innings summaries (G2: 3 AI highlights) */}
      {summaries.length > 0 && (
        <div className="divide-y divide-[#E1E4DF] border-b border-[#E1E4DF] bg-[#F8FAF7]">
          {summaries.map((sum) => (
            <article key={sum.id} className="px-5 py-4 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526059]">
                <span className="font-semibold text-[#0E1F19]">
                  Innings {sum.innings} summary
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{sum.battingTeam} {sum.finalScore}</span>
                {sum.source === 'ai' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>AI recap</span>
                  </>
                )}
              </div>
              <h3 className="text-sm font-semibold text-[#111915]">{sum.headline}</h3>
              <ul className="space-y-1 text-sm text-[#38443E] list-disc pl-5">
                {sum.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      {isLoading && balls.length === 0 ? (
        <div className="p-6 space-y-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-start gap-4">
              <div className="h-9 w-9 rounded-lg bg-[#ECEFEA] shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-40 bg-[#ECEFEA] rounded" />
                <div className="h-4 w-full bg-[#F1F3EE] rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : orderedNewest.length === 0 ? (
        <div className="px-6 py-12 text-center space-y-1">
          <p className="text-sm font-medium text-[#111915]">
            {filter === 'all' ? 'Waiting for the first delivery' : `No ${filter} yet`}
          </p>
          <p className="text-xs text-[#526059]">
            {filter === 'all'
              ? 'New balls stream automatically every few seconds.'
              : 'Switch back to All balls to follow the live innings.'}
          </p>
        </div>
      ) : (
        <ol className="divide-y divide-[#ECEFEA]" aria-live="polite" aria-relevant="additions">
          {orderedNewest.map((ball, idx) => {
            const badge = formatBallBadge(ball);
            return (
              <li
                key={ball.seq}
                className={`px-5 py-3.5 flex items-start gap-3.5 hover:bg-[#F9FAF8] transition-colors ${
                  idx === 0 ? 'animate-ball-in' : ''
                }`}
              >
                <div className="flex flex-col items-center shrink-0 w-10 pt-0.5">
                  <span
                    className={`inline-flex h-8 min-w-[2.25rem] px-1.5 items-center justify-center rounded-md font-mono-num text-xs font-semibold ${badgeToneClasses(
                      badge.tone,
                    )}`}
                  >
                    {badge.label}
                  </span>
                  <span className="mt-1 font-mono-num text-[11px] text-[#526059]">
                    {ball.overDisplay}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#526059]">
                    <span className="font-semibold text-[#111915]">
                      {ball.bowler} to {ball.batter}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Inn {ball.innings}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">seq {ball.seq}</span>
                    {ball.commentarySource === 'ai' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#15803D] font-medium">AI commentary</span>
                      </>
                    )}
                  </div>
                  <p className="text-sm text-[#242F29] leading-relaxed">{ball.commentary}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
