import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';

interface AdminDrawerProps {
  open: boolean;
  onClose: () => void;
  matchId: string;
  isPaused: boolean;
}

export function AdminDrawer({ open, onClose, matchId, isPaused }: AdminDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const trigger = async (
    label: string,
    payload: Parameters<typeof api.simulate>[1],
  ) => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await api.simulate(matchId, payload);
      setStatusMsg(`${label} sent.`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Simulation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-drawer-title"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-[#E1E4DF] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="admin-drawer-title" className="text-base font-semibold text-[#111915]">
              Match simulator controls
            </h2>
            <p className="text-xs text-[#526059] mt-0.5">
              Admin-only delivery injection for match <span className="font-mono-num">{matchId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close simulator controls"
            className="p-2 -mr-2 -mt-2 text-[#526059] hover:text-[#111915] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-medium text-[#526059]">Inject delivery</span>
          <div className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 4, 6].map((r) => (
              <button
                key={r}
                type="button"
                disabled={busy}
                onClick={() => void trigger(`${r} run${r === 1 ? '' : 's'}`, { action: 'ball', runs: r })}
                className="h-11 rounded-xl border border-[#D4D9D2] bg-white text-sm font-mono-num font-semibold text-[#111915] hover:bg-[#F1F3EE] disabled:opacity-60"
              >
                {r}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void trigger('Wicket', { action: 'ball', isWicket: true, wicketType: 'bowled' })
              }
              className="h-11 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] disabled:opacity-60"
            >
              Wicket
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger('Wide', { action: 'ball', extraType: 'wide', runs: 1 })}
              className="h-11 rounded-xl border border-[#D4D9D2] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold hover:bg-[#FEF3C7] disabled:opacity-60"
            >
              Wide
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger('No-ball', { action: 'ball', extraType: 'no_ball', runs: 0 })}
              className="h-11 rounded-xl border border-[#D4D9D2] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold hover:bg-[#FEF3C7] disabled:opacity-60"
            >
              No-ball
            </button>
          </div>
        </div>

        <div className="flex gap-2 pt-3 border-t border-[#E1E4DF]">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void trigger(isPaused ? 'Resume' : 'Pause', { action: isPaused ? 'resume' : 'pause' })
            }
            className="flex-1 h-11 rounded-xl border border-[#D4D9D2] text-sm font-medium text-[#111915] hover:bg-[#F1F3EE] inline-flex items-center justify-center gap-1.5"
          >
            {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            {isPaused ? 'Resume auto' : 'Pause auto'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void trigger('Reset', { action: 'reset' })}
            className="flex-1 h-11 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2] inline-flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-4 h-4" />
            Reset match
          </button>
        </div>

        {statusMsg && (
          <p role="status" className="text-xs font-medium text-[#15803D]">
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </p>
        )}
      </div>
    </div>
  );
}
