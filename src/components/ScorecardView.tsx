import type { MatchScorecard } from '../lib/types';

interface ScorecardViewProps {
  scorecard: MatchScorecard | null;
}

export function ScorecardView({ scorecard }: ScorecardViewProps) {
  if (!scorecard || scorecard.innings.length === 0) {
    return (
      <section className="bg-white border border-[#E1E4DF] rounded-2xl p-8 text-center text-sm text-[#526059]">
        Scorecard will populate as soon as the first delivery is recorded.
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {scorecard.innings.map((inn) => (
        <section
          key={inn.innings}
          aria-label={`Innings ${inn.innings} full scorecard`}
          className="bg-white border border-[#E1E4DF] rounded-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-[#E1E4DF] flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#111915]">
                Innings {inn.innings}: {inn.battingTeam}
              </h2>
              <p className="text-xs text-[#526059] mt-0.5">
                {inn.isComplete ? 'Innings complete' : 'In progress'} · Extras {inn.extras.total}{' '}
                (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb{' '}
                {inn.extras.legByes})
              </p>
            </div>
            <div className="font-mono-num text-xl font-semibold text-[#111915]">
              {inn.runs}/{inn.wickets}{' '}
              <span className="text-sm font-normal text-[#526059]">
                ({inn.overs} ov · RR {inn.runRate.toFixed(2)})
              </span>
            </div>
          </div>

          {/* Batting table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F7F8F5] text-xs font-medium text-[#526059] border-b border-[#E1E4DF]">
                <tr>
                  <th className="py-2.5 px-5">Batter</th>
                  <th className="py-2.5 px-3 text-right">R</th>
                  <th className="py-2.5 px-3 text-right">B</th>
                  <th className="py-2.5 px-3 text-right">4s</th>
                  <th className="py-2.5 px-3 text-right">6s</th>
                  <th className="py-2.5 px-5 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFEA]">
                {inn.batters.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-5 text-center text-xs text-[#526059]">
                      No batters yet.
                    </td>
                  </tr>
                ) : (
                  inn.batters.map((b) => (
                    <tr key={b.name} className="hover:bg-[#FAFBFA]">
                      <td className="py-2.5 px-5">
                        <div className="font-medium text-[#111915]">
                          {b.name}
                          {!b.isOut && <span className="text-[#15803D]">*</span>}
                        </div>
                        <div className="text-xs text-[#526059]">{b.dismissalText}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-[#111915]">
                        {b.runs}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#526059]">{b.balls}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#526059]">{b.fours}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#526059]">{b.sixes}</td>
                      <td className="py-2.5 px-5 text-right font-mono-num text-[#526059]">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Fall of wickets */}
          {inn.fallOfWickets.length > 0 && (
            <div className="px-5 py-3 border-t border-[#E1E4DF] bg-[#FAFBFA] text-xs text-[#526059]">
              <strong className="font-semibold text-[#111915]">Fall of wickets:</strong>{' '}
              <span className="font-mono-num">
                {inn.fallOfWickets
                  .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`)
                  .join(' · ')}
              </span>
            </div>
          )}

          {/* Bowling table */}
          <div className="overflow-x-auto border-t border-[#E1E4DF]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F7F8F5] text-xs font-medium text-[#526059] border-b border-[#E1E4DF]">
                <tr>
                  <th className="py-2.5 px-5">Bowler</th>
                  <th className="py-2.5 px-3 text-right">O</th>
                  <th className="py-2.5 px-3 text-right">R</th>
                  <th className="py-2.5 px-3 text-right">W</th>
                  <th className="py-2.5 px-3 text-right">Dots</th>
                  <th className="py-2.5 px-5 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFEA]">
                {inn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-[#FAFBFA]">
                    <td className="py-2.5 px-5 font-medium text-[#111915]">{bw.name}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#526059]">{bw.overs}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#526059]">{bw.runs}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-[#111915]">
                      {bw.wickets}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#526059]">{bw.dots}</td>
                    <td className="py-2.5 px-5 text-right font-mono-num text-[#526059]">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Over-by-over summary */}
          {inn.overSummaries.length > 0 && (
            <div className="px-5 py-3.5 border-t border-[#E1E4DF] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#526059]">
              <span className="font-semibold text-[#111915]">Overs:</span>
              {inn.overSummaries.map((ov) => (
                <span key={ov.over} className="font-mono-num">
                  Ov {ov.over}: <strong className="text-[#111915]">{ov.runs}</strong>r/{ov.wickets}w
                </span>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
