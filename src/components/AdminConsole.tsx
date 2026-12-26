import {
  ArrowLeft,
  Megaphone,
  MessageSquareOff,
  Pause,
  Play,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type {
  AdminMatchSummary,
  AdminOverview,
  ExtraType,
  MatchInfo,
  PublicUser,
  WicketType,
} from '../lib/types';

type AdminTab = 'matches' | 'simulator' | 'overview' | 'moderation' | 'users';

interface AdminConsoleProps {
  matchId: string;
  currentUser: PublicUser;
  isPaused: boolean;
  onBack: () => void;
  onMatchUpdated?: (updated: MatchInfo) => void;
  onSelectMatch?: (matchId: string) => void;
  onMatchesChanged?: () => void;
}

export function AdminConsole({
  matchId,
  currentUser,
  isPaused,
  onBack,
  onMatchUpdated,
  onSelectMatch,
  onMatchesChanged,
}: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('matches');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  // Custom delivery state
  const [customRuns, setCustomRuns] = useState<number>(0);
  const [customExtra, setCustomExtra] = useState<ExtraType>('none');
  const [customWicket, setCustomWicket] = useState(false);
  const [customWicketType, setCustomWicketType] = useState<WicketType>('caught');
  const [customBatter, setCustomBatter] = useState('');
  const [customBowler, setCustomBowler] = useState('');
  const [customCommentary, setCustomCommentary] = useState('');

  // Match metadata edit state
  const [editTitle, setEditTitle] = useState('');
  const [editSeries, setEditSeries] = useState('');
  const [editVenue, setEditVenue] = useState('');
  const [editToss, setEditToss] = useState('');

  // Announcement state
  const [announcement, setAnnouncement] = useState('');

  // Create new match state
  const [newTeamAName, setNewTeamAName] = useState('');
  const [newTeamACode, setNewTeamACode] = useState('');
  const [newTeamBName, setNewTeamBName] = useState('');
  const [newTeamBCode, setNewTeamBCode] = useState('');
  const [newSeries, setNewSeries] = useState('Krikbuzz Premier Series');
  const [newVenue, setNewVenue] = useState('Wankhede Stadium, Mumbai');
  const [newFormat, setNewFormat] = useState('T20');
  const [newTotalOvers, setNewTotalOvers] = useState(20);
  const [newStatus, setNewStatus] = useState<MatchInfo['status']>('live');
  const [newToss, setNewToss] = useState('');
  const [newTeamAPlayers, setNewTeamAPlayers] = useState('');
  const [newTeamBPlayers, setNewTeamBPlayers] = useState('');
  const [includeInitialScore, setIncludeInitialScore] = useState(false);
  const [newInn1Runs, setNewInn1Runs] = useState(0);
  const [newInn1Wickets, setNewInn1Wickets] = useState(0);
  const [newInn1Overs, setNewInn1Overs] = useState('0.0');
  const [includeNewInn2, setIncludeNewInn2] = useState(false);
  const [newInn2Runs, setNewInn2Runs] = useState(0);
  const [newInn2Wickets, setNewInn2Wickets] = useState(0);
  const [newInn2Overs, setNewInn2Overs] = useState('0.0');

  // Update existing match score state
  const [scoreTargetId, setScoreTargetId] = useState(matchId);
  const [scoreStatus, setScoreStatus] = useState<MatchInfo['status']>('live');
  const [scoreInn1Runs, setScoreInn1Runs] = useState(0);
  const [scoreInn1Wickets, setScoreInn1Wickets] = useState(0);
  const [scoreInn1Overs, setScoreInn1Overs] = useState('0.0');
  const [includeScoreInn2, setIncludeScoreInn2] = useState(false);
  const [scoreInn2Runs, setScoreInn2Runs] = useState(0);
  const [scoreInn2Wickets, setScoreInn2Wickets] = useState(0);
  const [scoreInn2Overs, setScoreInn2Overs] = useState('0.0');
  const [scoreDirty, setScoreDirty] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const populateScoreForm = useCallback((m: AdminMatchSummary) => {
    setScoreTargetId(m.id);
    setScoreStatus(m.status);
    setScoreInn1Runs(m.innings1.runs);
    setScoreInn1Wickets(m.innings1.wickets);
    setScoreInn1Overs(m.innings1.overs);
    if (m.innings2) {
      setIncludeScoreInn2(true);
      setScoreInn2Runs(m.innings2.runs);
      setScoreInn2Wickets(m.innings2.wickets);
      setScoreInn2Overs(m.innings2.overs);
    } else {
      setIncludeScoreInn2(false);
      setScoreInn2Runs(0);
      setScoreInn2Wickets(0);
      setScoreInn2Overs('0.0');
    }
    setScoreDirty(false);
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const data = await api.getAdminOverview(matchId);
      setOverview(data);
      setEditTitle((prev) => (prev ? prev : data.match.title));
      setEditSeries((prev) => (prev ? prev : data.match.series));
      setEditVenue((prev) => (prev ? prev : data.match.venue));
      setEditToss((prev) => (prev ? prev : data.match.toss));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    setEditTitle('');
    setEditSeries('');
    setEditVenue('');
    setEditToss('');
    setScoreTargetId(matchId);
    setScoreDirty(false);
    setLoading(true);
    void loadOverview();
    const timer = setInterval(() => void loadOverview(), 5000);
    return () => clearInterval(timer);
  }, [loadOverview, matchId]);

  useEffect(() => {
    if (!overview || scoreDirty) return;
    const target =
      overview.matches.find((m) => m.id === scoreTargetId) ||
      overview.matches.find((m) => m.id === matchId);
    if (target) {
      populateScoreForm(target);
    }
  }, [overview, scoreTargetId, matchId, scoreDirty, populateScoreForm]);

  const showNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 4000);
  };

  const triggerSim = async (
    label: string,
    payload: Parameters<typeof api.simulate>[1],
  ) => {
    setBusy(true);
    setError(null);
    try {
      await api.simulate(matchId, payload);
      setConfirmReset(false);
      showNotice(`${label} applied to ${matchId}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Simulation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCustomDelivery = async (e: FormEvent) => {
    e.preventDefault();
    await triggerSim('Custom delivery', {
      action: 'ball',
      runs: customWicket ? 0 : customRuns,
      isWicket: customWicket,
      wicketType: customWicket ? customWicketType : undefined,
      extraType: customWicket ? 'none' : customExtra,
      batter: customBatter || undefined,
      bowler: customBowler || undefined,
      commentary: customCommentary.trim() || undefined,
    });
    setCustomCommentary('');
  };

  const handleSaveMatchInfo = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateMatchInfo(matchId, {
        title: editTitle.trim(),
        series: editSeries.trim(),
        venue: editVenue.trim(),
        toss: editToss.trim(),
      });
      onMatchUpdated?.(res.match);
      showNotice('Match details updated live for all viewers.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update match details.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (announcement.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendAdminAnnouncement(matchId, announcement.trim());
      setAnnouncement('');
      showNotice('Director announcement broadcast to live fan chat.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send announcement.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteChat = async (messageId: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteChatMessage(matchId, messageId);
      showNotice('Message removed for all connected viewers.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete message.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearChat = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.clearMatchChat(matchId);
      setConfirmClearChat(false);
      showNotice(`Cleared ${res.removed} chat message${res.removed === 1 ? '' : 's'}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not clear chat.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRole = async (targetUserId: string, nextRole: 'fan' | 'admin') => {
    setBusy(true);
    setError(null);
    try {
      await api.updateUserRole(targetUserId, nextRole);
      showNotice(`User role updated to ${nextRole}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update role.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMatch = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.createMatch({
        teamAName: newTeamAName.trim(),
        teamACode: newTeamACode.trim().toUpperCase(),
        teamBName: newTeamBName.trim(),
        teamBCode: newTeamBCode.trim().toUpperCase(),
        series: newSeries.trim() || undefined,
        venue: newVenue.trim() || undefined,
        format: newFormat,
        totalOvers: newTotalOvers,
        status: newStatus,
        toss: newToss.trim() || undefined,
        teamAPlayers: newTeamAPlayers.trim() || undefined,
        teamBPlayers: newTeamBPlayers.trim() || undefined,
        innings1: includeInitialScore
          ? { runs: newInn1Runs, wickets: newInn1Wickets, overs: newInn1Overs.trim() }
          : undefined,
        innings2:
          includeInitialScore && includeNewInn2
            ? { runs: newInn2Runs, wickets: newInn2Wickets, overs: newInn2Overs.trim() }
            : undefined,
      });
      setNewTeamAName('');
      setNewTeamACode('');
      setNewTeamBName('');
      setNewTeamBCode('');
      setNewToss('');
      setNewTeamAPlayers('');
      setNewTeamBPlayers('');
      setIncludeInitialScore(false);
      setIncludeNewInn2(false);
      setNewInn1Runs(0);
      setNewInn1Wickets(0);
      setNewInn1Overs('0.0');
      setNewInn2Runs(0);
      setNewInn2Wickets(0);
      setNewInn2Overs('0.0');
      onMatchesChanged?.();
      onSelectMatch?.(res.match.id);
      setScoreTargetId(res.match.id);
      setScoreDirty(false);
      showNotice(`Created match ${res.match.title}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create match.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateScore = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateMatchScore(scoreTargetId, {
        innings1: {
          runs: scoreInn1Runs,
          wickets: scoreInn1Wickets,
          overs: scoreInn1Overs.trim(),
        },
        innings2: includeScoreInn2
          ? {
              runs: scoreInn2Runs,
              wickets: scoreInn2Wickets,
              overs: scoreInn2Overs.trim(),
            }
          : undefined,
        status: scoreStatus,
      });
      setScoreDirty(false);
      onMatchUpdated?.(res.match);
      onMatchesChanged?.();
      showNotice(`Score updated live for ${res.match.title}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update match score.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMatch = async (targetId: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteMatch(targetId);
      setConfirmDeleteId(null);
      onMatchesChanged?.();
      if (targetId === matchId) {
        onSelectMatch?.('demo');
      }
      if (targetId === scoreTargetId) {
        setScoreTargetId('demo');
        setScoreDirty(false);
      }
      showNotice(`Deleted match ${targetId}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete match.');
    } finally {
      setBusy(false);
    }
  };

  const stats = overview?.stats;
  const selectedScoreMatch = overview?.matches.find((m) => m.id === scoreTargetId);

  return (
    <section
      aria-label="Admin control centre"
      className="bg-white border border-[#E1E4DF] rounded-2xl overflow-hidden"
    >
      {/* Control Centre Header */}
      <div className="bg-[#0E1F19] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#86EFAC]" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight leading-none">
              Director Control Centre
            </h1>
          </div>
          <p className="text-xs text-white/75">
            Match <span className="font-mono-num text-white">{matchId}</span>
            {stats ? (
              <>
                {' '}· <span className="font-mono-num text-white">{stats.connectedViewers}</span> live
                viewers · {stats.database === 'mongodb' ? 'MongoDB connected' : 'File storage fallback'}
              </>
            ) : null}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors min-h-[36px]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#0E1F19] hover:bg-[#F1F3EE] transition-colors min-h-[36px]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to live match
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-[#E1E4DF] border-b border-[#E1E4DF] bg-[#F8F9F7]">
          {[
            { label: 'Live viewers', value: String(stats.connectedViewers) },
            { label: 'Balls (seq)', value: `${stats.totalBalls} (#${stats.lastSeq})` },
            { label: 'Predictions', value: `${stats.totalPredictions} (${stats.pendingPredictions} open)` },
            { label: 'Chat messages', value: String(stats.totalChatMessages) },
            { label: 'Accounts', value: `${stats.totalUsers} (${stats.adminCount} admin)` },
            { label: 'Auto loop', value: isPaused ? 'Paused' : 'Running' },
          ].map((kpi) => (
            <div key={kpi.label} className="px-4 py-3">
              <p className="text-[11px] font-medium text-[#526059]">{kpi.label}</p>
              <p className="text-sm font-mono-num font-bold text-[#111915] mt-0.5">{kpi.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        className="flex items-center gap-1 px-4 border-b border-[#E1E4DF] overflow-x-auto bg-white"
      >
        {(
          [
            { id: 'matches', label: 'Matches & Scores', Icon: Trophy },
            { id: 'simulator', label: 'Simulator', Icon: SlidersHorizontal },
            { id: 'overview', label: 'Match & Broadcast', Icon: Megaphone },
            { id: 'moderation', label: 'Chat Moderation', Icon: MessageSquareOff },
            { id: 'users', label: 'Users & Roles', Icon: Users },
          ] as Array<{ id: AdminTab; label: string; Icon: typeof Shield }>
        ).map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-3.5 text-xs font-semibold border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'border-[#0E1F19] text-[#111915]'
                  : 'border-transparent text-[#526059] hover:text-[#111915]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Feedback Banner */}
      {(notice || error) && (
        <div className="px-5 pt-4">
          {notice && (
            <p
              role="status"
              className="text-xs font-medium text-[#166534] bg-[#ECFDF3] border border-[#BBF7D0] rounded-xl px-3.5 py-2.5"
            >
              {notice}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}
        </div>
      )}

      {/* Body */}
      <div className="p-5">
        {loading && !overview ? (
          <p className="text-sm text-[#526059] py-8 text-center">Loading director console…</p>
        ) : tab === 'matches' ? (
          <div className="space-y-6">
            {/* All matches list with live scores */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#111915]">All matches &amp; live scores</h2>
                  <p className="text-xs text-[#526059] mt-0.5">
                    Open any match to control its live feed, jump straight to editing its score, or remove custom matches.
                  </p>
                </div>
                <span className="text-xs font-mono-num text-[#526059]">
                  {overview?.matches.length ?? 0} total
                </span>
              </div>

              <div className="overflow-x-auto border border-[#E1E4DF] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8F9F7] text-[#526059] border-b border-[#E1E4DF]">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Match</th>
                      <th className="py-2.5 px-3 font-semibold">Score</th>
                      <th className="py-2.5 px-3 font-semibold">Format</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFEA]">
                    {overview?.matches.map((m) => {
                      const isCurrent = m.id === matchId;
                      const isDemo = m.id === 'demo';
                      const confirming = confirmDeleteId === m.id;
                      return (
                        <tr
                          key={m.id}
                          className={isCurrent ? 'bg-[#F1F5F2]' : 'bg-white hover:bg-[#F8F9F7]'}
                        >
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#111915]">
                              {m.title}
                              {isCurrent ? ' · Active' : ''}
                            </p>
                            <p className="text-[#526059]">
                              {m.series} · {m.venue}
                            </p>
                          </td>
                          <td className="py-3 px-3 font-mono-num font-semibold text-[#111915] whitespace-nowrap">
                            {m.scoreLine}
                          </td>
                          <td className="py-3 px-3 text-[#526059] whitespace-nowrap">
                            {m.format} ({m.totalOvers} ov)
                          </td>
                          <td className="py-3 px-3 capitalize text-[#111915] whitespace-nowrap">
                            {m.status}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {!isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => onSelectMatch?.(m.id)}
                                  className="px-2.5 py-1.5 rounded-lg border border-[#D4D9D2] font-semibold text-[#0E1F19] hover:bg-[#ECEFEA]"
                                >
                                  Open
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  populateScoreForm(m);
                                  document
                                    .getElementById('admin-score-editor')
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-[#D4D9D2] font-semibold text-[#111915] hover:bg-[#ECEFEA]"
                              >
                                Set score
                              </button>
                              {isDemo ? (
                                <span className="text-[11px] text-[#6B7A72] px-1">Protected</span>
                              ) : confirming ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteMatch(m.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#B91C1C] text-white font-semibold hover:bg-[#991B1B] disabled:opacity-50"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1.5 rounded-lg border border-[#D4D9D2] text-[#526059]"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteId(m.id)}
                                  aria-label={`Delete match ${m.title}`}
                                  className="p-1.5 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Create new match + Update score forms */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 border-t border-[#E1E4DF]">
              {/* Create match */}
              <form onSubmit={(e) => void handleCreateMatch(e)} className="lg:col-span-7 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#111915] inline-flex items-center gap-1.5">
                    <PlusCircle className="w-4 h-4 text-[#0E1F19]" aria-hidden="true" />
                    Create new match
                  </h2>
                  <p className="text-xs text-[#526059] mt-0.5">
                    Add a custom fixture with optional starting scores and squads. It appears immediately for all fans.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="new-team-a-name" className="text-xs font-medium text-[#111915]">
                      Team A name
                    </label>
                    <input
                      id="new-team-a-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={40}
                      value={newTeamAName}
                      onChange={(e) => setNewTeamAName(e.target.value)}
                      placeholder="e.g. Chennai Super Kings"
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="new-team-a-code" className="text-xs font-medium text-[#111915]">
                      Code
                    </label>
                    <input
                      id="new-team-a-code"
                      type="text"
                      required
                      minLength={2}
                      maxLength={5}
                      value={newTeamACode}
                      onChange={(e) => setNewTeamACode(e.target.value.toUpperCase())}
                      placeholder="CSK"
                      className="w-full h-10 px-3 text-sm uppercase font-mono-num bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="new-team-b-name" className="text-xs font-medium text-[#111915]">
                      Team B name
                    </label>
                    <input
                      id="new-team-b-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={40}
                      value={newTeamBName}
                      onChange={(e) => setNewTeamBName(e.target.value)}
                      placeholder="e.g. Mumbai Indians"
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="new-team-b-code" className="text-xs font-medium text-[#111915]">
                      Code
                    </label>
                    <input
                      id="new-team-b-code"
                      type="text"
                      required
                      minLength={2}
                      maxLength={5}
                      value={newTeamBCode}
                      onChange={(e) => setNewTeamBCode(e.target.value.toUpperCase())}
                      placeholder="MI"
                      className="w-full h-10 px-3 text-sm uppercase font-mono-num bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="new-series" className="text-xs font-medium text-[#111915]">
                      Series
                    </label>
                    <input
                      id="new-series"
                      type="text"
                      maxLength={80}
                      value={newSeries}
                      onChange={(e) => setNewSeries(e.target.value)}
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="new-venue" className="text-xs font-medium text-[#111915]">
                      Venue
                    </label>
                    <input
                      id="new-venue"
                      type="text"
                      maxLength={100}
                      value={newVenue}
                      onChange={(e) => setNewVenue(e.target.value)}
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="new-format" className="text-xs font-medium text-[#111915]">
                      Format
                    </label>
                    <select
                      id="new-format"
                      value={newFormat}
                      onChange={(e) => {
                        const fmt = e.target.value;
                        setNewFormat(fmt);
                        if (fmt === 'T6') setNewTotalOvers(6);
                        else if (fmt === 'T10') setNewTotalOvers(10);
                        else if (fmt === 'T20') setNewTotalOvers(20);
                        else if (fmt === 'ODI') setNewTotalOvers(50);
                      }}
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    >
                      <option value="T6">T6</option>
                      <option value="T10">T10</option>
                      <option value="T20">T20</option>
                      <option value="ODI">ODI</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="new-overs" className="text-xs font-medium text-[#111915]">
                      Total overs
                    </label>
                    <input
                      id="new-overs"
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={newTotalOvers}
                      onChange={(e) => setNewTotalOvers(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                      className="w-full h-10 px-3 text-sm font-mono-num bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                  <div className="space-y-1 col-span-2 sm:col-span-1">
                    <label htmlFor="new-status" className="text-xs font-medium text-[#111915]">
                      Status
                    </label>
                    <select
                      id="new-status"
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as MatchInfo['status'])}
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    >
                      <option value="live">Live</option>
                      <option value="upcoming">Upcoming</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="new-toss" className="text-xs font-medium text-[#111915]">
                    Toss note (optional)
                  </label>
                  <input
                    id="new-toss"
                    type="text"
                    maxLength={140}
                    value={newToss}
                    onChange={(e) => setNewToss(e.target.value)}
                    placeholder="Defaults to Team A won toss and elected to bat first"
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="new-players-a" className="text-xs font-medium text-[#111915]">
                      Team A players CSV (optional)
                    </label>
                    <input
                      id="new-players-a"
                      type="text"
                      maxLength={400}
                      value={newTeamAPlayers}
                      onChange={(e) => setNewTeamAPlayers(e.target.value)}
                      placeholder="R. Gaikwad, D. Conway, MS Dhoni..."
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="new-players-b" className="text-xs font-medium text-[#111915]">
                      Team B players CSV (optional)
                    </label>
                    <input
                      id="new-players-b"
                      type="text"
                      maxLength={400}
                      value={newTeamBPlayers}
                      onChange={(e) => setNewTeamBPlayers(e.target.value)}
                      placeholder="R. Sharma, S. Yadav, J. Bumrah..."
                      className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#ECEFEA]">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111915] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeInitialScore}
                      onChange={(e) => setIncludeInitialScore(e.target.checked)}
                      className="w-4 h-4 accent-[#0E1F19]"
                    />
                    Set initial match score now
                  </label>

                  {includeInitialScore && (
                    <div className="space-y-3 bg-[#F8F9F7] border border-[#E1E4DF] rounded-xl p-3.5">
                      <p className="text-[11px] font-semibold text-[#526059]">Innings 1</p>
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <label htmlFor="new-inn1-runs" className="text-[11px] font-medium text-[#111915]">
                            Runs
                          </label>
                          <input
                            id="new-inn1-runs"
                            type="number"
                            min={0}
                            max={999}
                            value={newInn1Runs}
                            onChange={(e) => setNewInn1Runs(Math.max(0, Number(e.target.value) || 0))}
                            className="w-full h-9 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="new-inn1-wkts" className="text-[11px] font-medium text-[#111915]">
                            Wickets
                          </label>
                          <input
                            id="new-inn1-wkts"
                            type="number"
                            min={0}
                            max={10}
                            value={newInn1Wickets}
                            onChange={(e) =>
                              setNewInn1Wickets(Math.max(0, Math.min(10, Number(e.target.value) || 0)))
                            }
                            className="w-full h-9 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="new-inn1-overs" className="text-[11px] font-medium text-[#111915]">
                            Overs
                          </label>
                          <input
                            id="new-inn1-overs"
                            type="text"
                            value={newInn1Overs}
                            onChange={(e) => setNewInn1Overs(e.target.value)}
                            placeholder="14.2"
                            className="w-full h-9 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                          />
                        </div>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111915] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeNewInn2}
                          onChange={(e) => setIncludeNewInn2(e.target.checked)}
                          className="w-4 h-4 accent-[#0E1F19]"
                        />
                        Include Innings 2 score
                      </label>

                      {includeNewInn2 && (
                        <div className="grid grid-cols-3 gap-2.5">
                          <div className="space-y-1">
                            <label htmlFor="new-inn2-runs" className="text-[11px] font-medium text-[#111915]">
                              Runs
                            </label>
                            <input
                              id="new-inn2-runs"
                              type="number"
                              min={0}
                              max={999}
                              value={newInn2Runs}
                              onChange={(e) => setNewInn2Runs(Math.max(0, Number(e.target.value) || 0))}
                              className="w-full h-9 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="new-inn2-wkts" className="text-[11px] font-medium text-[#111915]">
                              Wickets
                            </label>
                            <input
                              id="new-inn2-wkts"
                              type="number"
                              min={0}
                              max={10}
                              value={newInn2Wickets}
                              onChange={(e) =>
                                setNewInn2Wickets(Math.max(0, Math.min(10, Number(e.target.value) || 0)))
                              }
                              className="w-full h-9 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="new-inn2-overs" className="text-[11px] font-medium text-[#111915]">
                              Overs
                            </label>
                            <input
                              id="new-inn2-overs"
                              type="text"
                              value={newInn2Overs}
                              onChange={(e) => setNewInn2Overs(e.target.value)}
                              placeholder="4.3"
                              className="w-full h-9 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="h-11 px-5 rounded-xl bg-[#0E1F19] text-white text-sm font-semibold hover:bg-[#162E25] disabled:opacity-60 transition-colors"
                >
                  Create match
                </button>
              </form>

              {/* Update existing match score */}
              <form
                id="admin-score-editor"
                onSubmit={(e) => void handleUpdateScore(e)}
                className="lg:col-span-5 space-y-4 lg:border-l lg:border-[#E1E4DF] lg:pl-6"
              >
                <div>
                  <h2 className="text-sm font-semibold text-[#111915]">Update match score</h2>
                  <p className="text-xs text-[#526059] mt-0.5">
                    Set exact runs, wickets, and overs (balls .0–.5). Syncs live to every connected scoreboard.
                  </p>
                </div>

                <div className="space-y-1">
                  <label htmlFor="score-target-match" className="text-xs font-medium text-[#111915]">
                    Target match
                  </label>
                  <select
                    id="score-target-match"
                    value={scoreTargetId}
                    onChange={(e) => {
                      const next = overview?.matches.find((m) => m.id === e.target.value);
                      if (next) populateScoreForm(next);
                      else setScoreTargetId(e.target.value);
                    }}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                  >
                    {overview?.matches.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title} ({m.scoreLine})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="score-status" className="text-xs font-medium text-[#111915]">
                    Match status
                  </label>
                  <select
                    id="score-status"
                    value={scoreStatus}
                    onChange={(e) => {
                      setScoreStatus(e.target.value as MatchInfo['status']);
                      setScoreDirty(true);
                    }}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                  >
                    <option value="live">Live</option>
                    <option value="upcoming">Upcoming</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>

                <div className="space-y-2.5 bg-[#F8F9F7] border border-[#E1E4DF] rounded-xl p-3.5">
                  <p className="text-[11px] font-semibold text-[#526059]">
                    Innings 1 ({selectedScoreMatch?.teamACode || 'Team A'} · max {selectedScoreMatch?.totalOvers ?? 20}.0 ov)
                  </p>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label htmlFor="score-inn1-runs" className="text-[11px] font-medium text-[#111915]">
                        Runs
                      </label>
                      <input
                        id="score-inn1-runs"
                        type="number"
                        min={0}
                        max={999}
                        required
                        value={scoreInn1Runs}
                        onChange={(e) => {
                          setScoreInn1Runs(Math.max(0, Number(e.target.value) || 0));
                          setScoreDirty(true);
                        }}
                        className="w-full h-10 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="score-inn1-wkts" className="text-[11px] font-medium text-[#111915]">
                        Wickets
                      </label>
                      <input
                        id="score-inn1-wkts"
                        type="number"
                        min={0}
                        max={10}
                        required
                        value={scoreInn1Wickets}
                        onChange={(e) => {
                          setScoreInn1Wickets(Math.max(0, Math.min(10, Number(e.target.value) || 0)));
                          setScoreDirty(true);
                        }}
                        className="w-full h-10 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="score-inn1-overs" className="text-[11px] font-medium text-[#111915]">
                        Overs
                      </label>
                      <input
                        id="score-inn1-overs"
                        type="text"
                        required
                        value={scoreInn1Overs}
                        onChange={(e) => {
                          setScoreInn1Overs(e.target.value);
                          setScoreDirty(true);
                        }}
                        placeholder="16.0"
                        className="w-full h-10 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111915] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeScoreInn2}
                      onChange={(e) => {
                        setIncludeScoreInn2(e.target.checked);
                        setScoreDirty(true);
                      }}
                      className="w-4 h-4 accent-[#0E1F19]"
                    />
                    Include Innings 2 score
                  </label>

                  {includeScoreInn2 && (
                    <div className="space-y-2.5 bg-[#F8F9F7] border border-[#E1E4DF] rounded-xl p-3.5">
                      <p className="text-[11px] font-semibold text-[#526059]">
                        Innings 2 ({selectedScoreMatch?.teamBCode || 'Team B'})
                      </p>
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <label htmlFor="score-inn2-runs" className="text-[11px] font-medium text-[#111915]">
                            Runs
                          </label>
                          <input
                            id="score-inn2-runs"
                            type="number"
                            min={0}
                            max={999}
                            required
                            value={scoreInn2Runs}
                            onChange={(e) => {
                              setScoreInn2Runs(Math.max(0, Number(e.target.value) || 0));
                              setScoreDirty(true);
                            }}
                            className="w-full h-10 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="score-inn2-wkts" className="text-[11px] font-medium text-[#111915]">
                            Wickets
                          </label>
                          <input
                            id="score-inn2-wkts"
                            type="number"
                            min={0}
                            max={10}
                            required
                            value={scoreInn2Wickets}
                            onChange={(e) => {
                              setScoreInn2Wickets(Math.max(0, Math.min(10, Number(e.target.value) || 0)));
                              setScoreDirty(true);
                            }}
                            className="w-full h-10 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="score-inn2-overs" className="text-[11px] font-medium text-[#111915]">
                            Overs
                          </label>
                          <input
                            id="score-inn2-overs"
                            type="text"
                            required
                            value={scoreInn2Overs}
                            onChange={(e) => {
                              setScoreInn2Overs(e.target.value);
                              setScoreDirty(true);
                            }}
                            placeholder="4.3"
                            className="w-full h-10 px-2.5 text-sm font-mono-num bg-white border border-[#D4D9D2] rounded-lg"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy || !scoreTargetId}
                  className="h-11 px-5 rounded-xl bg-[#0E1F19] text-white text-sm font-semibold hover:bg-[#162E25] disabled:opacity-60 transition-colors"
                >
                  Save score live
                </button>
              </form>
            </div>
          </div>
        ) : tab === 'simulator' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Quick injection & playback */}
            <div className="lg:col-span-5 space-y-5">
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold text-[#111915]">Quick delivery injection</h2>
                <div className="grid grid-cols-4 gap-2">
                  {[0, 1, 2, 3, 4, 6].map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={busy}
                      onClick={() => void triggerSim(`${r} run${r === 1 ? '' : 's'}`, { action: 'ball', runs: r })}
                      className="h-11 rounded-xl border border-[#D4D9D2] bg-white text-sm font-mono-num font-semibold text-[#111915] hover:bg-[#F1F3EE] disabled:opacity-60"
                    >
                      {r}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void triggerSim('Wicket', { action: 'ball', isWicket: true, wicketType: 'bowled' })
                    }
                    className="h-11 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] disabled:opacity-60 col-span-2"
                  >
                    Wicket
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void triggerSim('Wide', { action: 'ball', extraType: 'wide', runs: 1 })}
                    className="h-11 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold hover:bg-[#FEF3C7] disabled:opacity-60"
                  >
                    Wide
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void triggerSim('No-ball', { action: 'ball', extraType: 'no_ball', runs: 0 })}
                    className="h-11 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold hover:bg-[#FEF3C7] disabled:opacity-60"
                  >
                    No-ball
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void triggerSim('Bye', { action: 'ball', extraType: 'bye', runs: 1 })}
                    className="h-11 rounded-xl border border-[#D4D9D2] bg-[#F8F9F7] text-[#111915] text-xs font-semibold hover:bg-[#ECEFEA] disabled:opacity-60"
                  >
                    Bye
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void triggerSim('Leg bye', { action: 'ball', extraType: 'leg_bye', runs: 1 })}
                    className="h-11 rounded-xl border border-[#D4D9D2] bg-[#F8F9F7] text-[#111915] text-xs font-semibold hover:bg-[#ECEFEA] disabled:opacity-60"
                  >
                    Leg bye
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 pt-4 border-t border-[#E1E4DF]">
                <h2 className="text-sm font-semibold text-[#111915]">Loop &amp; match state</h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void triggerSim(isPaused ? 'Resume' : 'Pause', { action: isPaused ? 'resume' : 'pause' })
                    }
                    className="flex-1 min-w-[140px] h-11 px-4 rounded-xl border border-[#D4D9D2] text-sm font-medium text-[#111915] hover:bg-[#F1F3EE] inline-flex items-center justify-center gap-1.5"
                  >
                    {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    {isPaused ? 'Resume auto' : 'Pause auto'}
                  </button>

                  {!confirmReset ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmReset(true)}
                      className="flex-1 min-w-[140px] h-11 px-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2] inline-flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Reset match
                    </button>
                  ) : (
                    <div className="flex-1 min-w-[180px] flex gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void triggerSim('Match reset', { action: 'reset' })}
                        className="flex-1 h-11 px-3 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B]"
                      >
                        Confirm reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="h-11 px-3 rounded-xl border border-[#D4D9D2] text-xs font-medium text-[#526059]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Custom delivery composer */}
            <form
              onSubmit={(e) => void handleCustomDelivery(e)}
              className="lg:col-span-7 space-y-4 lg:border-l lg:border-[#E1E4DF] lg:pl-6"
            >
              <div>
                <h2 className="text-sm font-semibold text-[#111915]">Custom delivery composer</h2>
                <p className="text-xs text-[#526059] mt-0.5">
                  Override batter, bowler, dismissal type, or write exact director commentary.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="admin-batter" className="text-xs font-medium text-[#111915]">
                    Batter
                  </label>
                  <select
                    id="admin-batter"
                    value={customBatter}
                    onChange={(e) => setCustomBatter(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                  >
                    <option value="">
                      Current striker ({overview?.activeSquad.striker || 'Auto'})
                    </option>
                    {overview?.activeSquad.batters.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="admin-bowler" className="text-xs font-medium text-[#111915]">
                    Bowler
                  </label>
                  <select
                    id="admin-bowler"
                    value={customBowler}
                    onChange={(e) => setCustomBowler(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                  >
                    <option value="">
                      Current bowler ({overview?.activeSquad.currentBowler || 'Auto'})
                    </option>
                    {overview?.activeSquad.bowlers.map((bw) => (
                      <option key={bw} value={bw}>
                        {bw}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="admin-extra" className="text-xs font-medium text-[#111915]">
                    Extra type
                  </label>
                  <select
                    id="admin-extra"
                    disabled={customWicket}
                    value={customExtra}
                    onChange={(e) => setCustomExtra(e.target.value as ExtraType)}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] disabled:opacity-50"
                  >
                    <option value="none">Legal ball (no extra)</option>
                    <option value="wide">Wide</option>
                    <option value="no_ball">No-ball</option>
                    <option value="bye">Bye</option>
                    <option value="leg_bye">Leg bye</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="admin-runs" className="text-xs font-medium text-[#111915]">
                    Runs
                  </label>
                  <select
                    id="admin-runs"
                    disabled={customWicket}
                    value={customRuns}
                    onChange={(e) => setCustomRuns(Number(e.target.value))}
                    className="w-full h-10 px-3 text-sm font-mono-num bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] disabled:opacity-50"
                  >
                    {[0, 1, 2, 3, 4, 5, 6].map((r) => (
                      <option key={r} value={r}>
                        {r} run{r === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111915] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customWicket}
                    onChange={(e) => setCustomWicket(e.target.checked)}
                    className="w-4 h-4 accent-[#B91C1C]"
                  />
                  Mark delivery as wicket
                </label>

                {customWicket && (
                  <select
                    aria-label="Wicket dismissal type"
                    value={customWicketType}
                    onChange={(e) => setCustomWicketType(e.target.value as WicketType)}
                    className="h-9 px-3 text-xs bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-[#991B1B]"
                  >
                    <option value="caught">Caught</option>
                    <option value="bowled">Bowled</option>
                    <option value="lbw">LBW</option>
                    <option value="run_out">Run out</option>
                    <option value="stumped">Stumped</option>
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-commentary" className="text-xs font-medium text-[#111915]">
                  Custom commentary (optional)
                </label>
                <input
                  id="admin-commentary"
                  type="text"
                  maxLength={240}
                  value={customCommentary}
                  onChange={(e) => setCustomCommentary(e.target.value)}
                  placeholder="Leave blank for automatic commentary"
                  className="w-full h-10 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915]"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="h-11 px-5 rounded-xl bg-[#0E1F19] text-white text-sm font-semibold hover:bg-[#162E25] disabled:opacity-60 transition-colors"
              >
                Push custom ball live
              </button>
            </form>
          </div>
        ) : tab === 'overview' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Match info editor */}
            <form onSubmit={(e) => void handleSaveMatchInfo(e)} className="lg:col-span-7 space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#111915]">Edit live match details</h2>
                <p className="text-xs text-[#526059] mt-0.5">
                  Updates push immediately to every open scoreboard via WebSocket.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="edit-title" className="text-xs font-medium text-[#111915]">
                    Title
                  </label>
                  <input
                    id="edit-title"
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-series" className="text-xs font-medium text-[#111915]">
                    Series
                  </label>
                  <input
                    id="edit-series"
                    type="text"
                    value={editSeries}
                    onChange={(e) => setEditSeries(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label htmlFor="edit-venue" className="text-xs font-medium text-[#111915]">
                  Venue
                </label>
                <input
                  id="edit-venue"
                  type="text"
                  value={editVenue}
                  onChange={(e) => setEditVenue(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="edit-toss" className="text-xs font-medium text-[#111915]">
                  Toss line
                </label>
                <input
                  id="edit-toss"
                  type="text"
                  value={editToss}
                  onChange={(e) => setEditToss(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-xl bg-[#0E1F19] text-white text-sm font-semibold hover:bg-[#162E25] disabled:opacity-60"
              >
                Save match info
              </button>
            </form>

            {/* Official broadcast announcement */}
            <form
              onSubmit={(e) => void handleSendAnnouncement(e)}
              className="lg:col-span-5 space-y-3.5 lg:border-l lg:border-[#E1E4DF] lg:pl-6"
            >
              <div>
                <h2 className="text-sm font-semibold text-[#111915]">Broadcast announcement</h2>
                <p className="text-xs text-[#526059] mt-0.5">
                  Posts immediately to live Fan Chat as <span className="font-semibold">{currentUser.name}</span> (bypasses fan rate limit).
                </p>
              </div>
              <textarea
                rows={4}
                maxLength={320}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="e.g. Rain delay cleared — play resumes in 2 minutes!"
                className="w-full p-3 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl resize-none"
              />
              <button
                type="submit"
                disabled={busy || announcement.trim().length < 2}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-[#0E1F19] text-white text-sm font-semibold hover:bg-[#162E25] disabled:opacity-60"
              >
                <Megaphone className="w-4 h-4" aria-hidden="true" />
                Send announcement
              </button>
            </form>
          </div>
        ) : tab === 'moderation' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#111915]">Live chat moderation</h2>
                <p className="text-xs text-[#526059] mt-0.5">
                  Remove messages in real time across every connected viewer.
                </p>
              </div>

              {!confirmClearChat ? (
                <button
                  type="button"
                  disabled={busy || (overview?.recentChat.length ?? 0) === 0}
                  onClick={() => setConfirmClearChat(true)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50"
                >
                  <MessageSquareOff className="w-3.5 h-3.5" aria-hidden="true" />
                  Clear all chat
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleClearChat()}
                    className="h-9 px-3.5 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B]"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="h-9 px-3 rounded-lg border border-[#D4D9D2] text-xs font-medium text-[#526059]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {!overview || overview.recentChat.length === 0 ? (
              <p className="text-sm text-[#526059] py-8 text-center border border-dashed border-[#D4D9D2] rounded-xl">
                No chat messages in this match yet.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEFEA] border border-[#E1E4DF] rounded-xl overflow-hidden">
                {overview.recentChat.map((msg) => (
                  <div
                    key={msg.id}
                    className="flex items-start justify-between gap-4 px-4 py-3 bg-white hover:bg-[#F8F9F7]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-[#111915]">
                        {msg.userName}{' '}
                        <span className="font-normal text-[#526059]">
                          · {msg.userRole === 'admin' ? 'Admin' : 'Fan'} ·{' '}
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </p>
                      <p className="text-sm text-[#242F29] break-words">{msg.text}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteChat(msg.id)}
                      aria-label={`Delete message from ${msg.userName}`}
                      className="p-2 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2] shrink-0 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#111915]">Registered accounts &amp; roles</h2>
              <p className="text-xs text-[#526059] mt-0.5">
                Promote trusted moderators to admin or demote back to fan. You cannot demote your own account.
              </p>
            </div>

            <div className="overflow-x-auto border border-[#E1E4DF] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F9F7] text-[#526059] border-b border-[#E1E4DF]">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">User</th>
                    <th className="py-2.5 px-3 font-semibold">Role</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Predictions</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Chat</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFEA]">
                  {overview?.users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id} className="hover:bg-[#F8F9F7]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#111915]">
                            {u.name} {isSelf ? '(You)' : ''}
                          </p>
                          <p className="text-[#526059]">{u.email}</p>
                        </td>
                        <td className="py-3 px-3 font-medium text-[#111915]">
                          {u.role === 'admin' ? 'Admin' : 'Fan'}
                        </td>
                        <td className="py-3 px-3 font-mono-num text-right text-[#111915]">
                          {u.predictionsCount}
                        </td>
                        <td className="py-3 px-3 font-mono-num text-right text-[#111915]">
                          {u.chatCount}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isSelf ? (
                            <span className="text-[#6B7A72]">Protected</span>
                          ) : u.role === 'fan' ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleRole(u.id, 'admin')}
                              className="px-2.5 py-1.5 rounded-lg border border-[#D4D9D2] font-semibold text-[#0E1F19] hover:bg-[#ECEFEA] disabled:opacity-50"
                            >
                              Make admin
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleRole(u.id, 'fan')}
                              className="px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] font-semibold hover:bg-[#FEF2F2] disabled:opacity-50"
                            >
                              Set fan
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
