import {
  Bell,
  BellOff,
  ClipboardList,
  LogOut,
  MessageSquare,
  Radio,
  Shield,
  Sparkles,
  Trophy,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { BallFeed } from './components/BallFeed';
import { ChatPanel } from './components/ChatPanel';
import { PredictionsPanel } from './components/PredictionsPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ScorecardView } from './components/ScorecardView';
import { ScoreboardHero } from './components/ScoreboardHero';
import { useMatchSocket } from './hooks/useMatchSocket';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { api, getStoredToken, setStoredToken } from './lib/api';
import type { MatchWithSummary, PublicUser } from './lib/types';

type PrimaryTab = 'feed' | 'scorecard';
type SideTab = 'predict' | 'chat' | 'ask';
type MobileTab = 'feed' | 'predict' | 'chat' | 'ask' | 'scorecard';

export default function App() {
  const isOnline = useOnlineStatus();
  const [matches, setMatches] = useState<MatchWithSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('feed');
  const [sideTab, setSideTab] = useState<SideTab>('predict');
  const [mobileTab, setMobileTab] = useState<MobileTab>('feed');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [wicketAlerts, setWicketAlerts] = useState(false);
  const [scoredSignal, setScoredSignal] = useState(0);
  const [scoredToast, setScoredToast] = useState<string | null>(null);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  const handleScoredOver = useCallback(
    (info: { innings: 1 | 2; over: number; actualRuns: number; actualBucket: string }) => {
      setScoredSignal((n) => n + 1);
      setScoredToast(
        `Innings ${info.innings}, Over ${info.over} scored: ${info.actualRuns} runs (${info.actualBucket}). Leaderboard updated.`,
      );
      setTimeout(() => setScoredToast(null), 5000);
    },
    [],
  );

  const refreshMatches = useCallback(() => {
    api
      .getMatches()
      .then((res) => {
        setMatches(res.matches);
        setMatchesError(null);
        setSelectedMatchId((cur) =>
          res.matches.length > 0 && !res.matches.some((m) => m.id === cur) ? 'demo' : cur,
        );
      })
      .catch(() => {
        setMatchesError('Unable to refresh match list. Showing cached live match.');
      });
  }, []);

  const {
    match,
    balls,
    scorecard,
    summaries,
    chatMessages,
    leaderboard,
    setLeaderboard,
    connectionState,
    lastReplayedCount,
    lastSeq,
    cachedAt,
    wicketNotice,
    dismissWicketNotice,
  } = useMatchSocket({
    matchId: selectedMatchId,
    wicketAlertsEnabled: wicketAlerts,
    onScoredOver: handleScoredOver,
    onMatchesChanged: refreshMatches,
  });

  // Load match list & restore existing auth session
  useEffect(() => {
    refreshMatches();

    if (getStoredToken()) {
      api
        .me()
        .then((res) => setUser(res.user))
        .catch(() => {
          setStoredToken(null);
          setUser(null);
        });
    }
  }, [refreshMatches]);

  // Auto-dismiss wicket toast after 6 seconds
  useEffect(() => {
    if (!wicketNotice) return;
    const t = setTimeout(dismissWicketNotice, 6000);
    return () => clearTimeout(t);
  }, [wicketNotice, dismissWicketNotice]);

  const toggleWicketAlerts = async () => {
    if (wicketAlerts) {
      setWicketAlerts(false);
      return;
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // still enable in-app toast banner
        }
      }
    }
    setWicketAlerts(true);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setAdminOpen(false);
  };

  const selectDesktopSection = (tab: MobileTab) => {
    setMobileTab(tab);
    if (tab === 'feed' || tab === 'scorecard') {
      setPrimaryTab(tab);
    } else {
      setSideTab(tab);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F5F2] text-[#111915] flex flex-col">
      {/* Top Bar Contract: strictly 3 zones — Wordmark · Nav Links · 1 Primary Action */}
      <header className="sticky top-0 z-30 h-12 md:h-16 bg-white/95 backdrop-blur-md border-b border-[#E1E4DF]">
        <div className="max-w-7xl mx-auto h-full px-4 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              selectDesktopSection('feed');
            }}
            className="font-display text-2xl font-bold tracking-tight text-[#0E1F19] whitespace-nowrap shrink-0 leading-none"
          >
            Krikbuzz Live
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#526059]"
          >
            {(
              [
                ['feed', 'Live Feed'],
                ['scorecard', 'Scorecard'],
                ['predict', 'Predict'],
                ['chat', 'Fan Chat'],
                ['ask', 'Ask Match'],
              ] as Array<[MobileTab, string]>
            ).map(([id, label]) => {
              const isActive = mobileTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectDesktopSection(id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[#0E1F19] text-[#111915]'
                      : 'border-transparent hover:text-[#111915]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                aria-label={`Sign out ${user.name}`}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#111915] bg-[#F1F3EE] rounded-lg hover:bg-[#E4E8E0] transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
              >
                <span className="max-w-[100px] truncate">{user.name}</span>
                {user.role === 'admin' && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-[#0E1F19] border-l border-[#D4D9D2] pl-2">
                    Admin
                  </span>
                )}
                <LogOut className="w-3.5 h-3.5 text-[#526059]" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0E1F19] rounded-lg hover:bg-[#162E25] transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 w-full max-w-7xl mx-auto px-4 lg:px-8 pt-4 pb-20 md:py-6 space-y-5">
        {/* Offline status notice */}
        {!isOnline && (
          <div
            role="status"
            className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs font-medium text-[#92400E]"
          >
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              You are offline. Showing cached scorecard
              {cachedAt ? ` from ${new Date(cachedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}.
              Updates will resume automatically when your connection returns.
            </span>
          </div>
        )}

        {matchesError && isOnline && (
          <p role="alert" className="text-xs text-[#92400E]">
            {matchesError}
          </p>
        )}

        {/* Live Match Scoreboard Hero */}
        <ScoreboardHero
          match={match}
          scorecard={scorecard}
          connectionState={isOnline ? connectionState : 'offline'}
          lastReplayedCount={lastReplayedCount}
          lastSeq={lastSeq}
        />

        {/* Workspace utility bar (below scoreboard, never cluttering header) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(matches.length > 0
              ? matches
              : [{ id: 'demo', title: 'India vs Australia', status: 'live' as const, isSimulated: true }]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMatchId(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                  selectedMatchId === m.id
                    ? 'bg-[#0E1F19] text-white border-[#0E1F19]'
                    : 'bg-white text-[#526059] border-[#E1E4DF] hover:text-[#111915]'
                }`}
              >
                {m.title}
                {m.isSimulated || (m.id === selectedMatchId ? match?.status === 'live' : m.status === 'live')
                  ? ' · Live'
                  : ' · Archive'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void toggleWicketAlerts()}
              aria-pressed={wicketAlerts}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                wicketAlerts
                  ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                  : 'bg-white text-[#526059] border-[#E1E4DF] hover:text-[#111915]'
              }`}
            >
              {wicketAlerts ? (
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {wicketAlerts ? 'Wicket alerts on' : 'Wicket alerts'}
            </button>

            <PWAInstallButton />

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => setAdminOpen((open) => !open)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                  adminOpen
                    ? 'bg-white border-[#D4D9D2] text-[#111915] hover:bg-[#ECEFEA]'
                    : 'bg-[#0E1F19] border-[#0E1F19] text-white hover:bg-[#162E25]'
                }`}
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                {adminOpen ? 'Fan view' : 'Admin Console'}
              </button>
            )}
          </div>
        </div>

        {adminOpen && user?.role === 'admin' ? (
          <AdminConsole
            matchId={selectedMatchId}
            currentUser={user}
            isPaused={Boolean(match?.paused)}
            onBack={() => setAdminOpen(false)}
            onSelectMatch={(id) => setSelectedMatchId(id)}
            onMatchesChanged={refreshMatches}
            onMatchUpdated={(updated) => {
              setMatches((prev) =>
                prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)),
              );
            }}
          />
        ) : (
        /* Desktop 2-column layout (1440px full presence) + Mobile tabbed single column */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Primary Column: Feed or Scorecard */}
          <div
            className={`lg:col-span-7 space-y-4 ${
              mobileTab === 'feed' || mobileTab === 'scorecard' ? 'block' : 'hidden lg:block'
            }`}
          >
            {/* Desktop toggle between Feed and Scorecard */}
            <div className="hidden lg:flex items-center gap-1 p-1 bg-[#E9ECE6] rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setPrimaryTab('feed')}
                className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  primaryTab === 'feed'
                    ? 'bg-white text-[#111915] shadow-xs'
                    : 'text-[#526059] hover:text-[#111915]'
                }`}
              >
                Live ball-by-ball
              </button>
              <button
                type="button"
                onClick={() => setPrimaryTab('scorecard')}
                className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  primaryTab === 'scorecard'
                    ? 'bg-white text-[#111915] shadow-xs'
                    : 'text-[#526059] hover:text-[#111915]'
                }`}
              >
                Full scorecard
              </button>
            </div>

            <div className={mobileTab === 'scorecard' ? 'block lg:hidden' : 'hidden'}>
              <ScorecardView scorecard={scorecard} />
            </div>
            <div className={mobileTab === 'feed' ? 'block lg:hidden' : 'hidden'}>
              <BallFeed
                balls={balls}
                summaries={summaries}
                isLoading={connectionState === 'connecting'}
              />
            </div>

            <div className="hidden lg:block">
              {primaryTab === 'feed' ? (
                <BallFeed
                  balls={balls}
                  summaries={summaries}
                  isLoading={connectionState === 'connecting'}
                />
              ) : (
                <ScorecardView scorecard={scorecard} />
              )}
            </div>
          </div>

          {/* Right Interactive Rail: Predict & Leaderboard · Fan Chat · Ask Match */}
          <aside
            aria-label="Predictions, chat, and match Q&A"
            className={`lg:col-span-5 lg:sticky lg:top-20 bg-white border border-[#E1E4DF] rounded-2xl overflow-hidden ${
              mobileTab === 'predict' || mobileTab === 'chat' || mobileTab === 'ask'
                ? 'block'
                : 'hidden lg:block'
            }`}
          >
            <div
              className="grid grid-cols-3 border-b border-[#E1E4DF] bg-[#F8F9F7]"
              role="tablist"
              aria-label="Match centre tools"
            >
              {(
                [
                  { id: 'predict', label: 'Predict' },
                  { id: 'chat', label: 'Fan Chat' },
                  { id: 'ask', label: 'Ask Match' },
                ] as Array<{ id: SideTab; label: string }>
              ).map((tab) => {
                const active = sideTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSideTab(tab.id);
                      if (window.innerWidth < 1024) setMobileTab(tab.id);
                    }}
                    className={`py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap min-h-[44px] ${
                      active
                        ? 'border-[#0E1F19] text-[#111915] bg-white'
                        : 'border-transparent text-[#526059] hover:text-[#111915]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="p-5">
              {sideTab === 'predict' && (
                <PredictionsPanel
                  matchId={selectedMatchId}
                  scorecard={scorecard}
                  user={user}
                  leaderboard={leaderboard}
                  onLeaderboardUpdate={setLeaderboard}
                  onRequestAuth={() => setAuthOpen(true)}
                  scoredSignal={scoredSignal}
                />
              )}
              {sideTab === 'chat' && (
                <ChatPanel
                  matchId={selectedMatchId}
                  messages={chatMessages}
                  user={user}
                  onRequestAuth={() => setAuthOpen(true)}
                />
              )}
              {sideTab === 'ask' && <AskMatchPanel matchId={selectedMatchId} />}
            </div>
          </aside>
        </div>
        )}
      </main>

      {/* Subtle footer on desktop */}
      <footer className="hidden md:block border-t border-[#E1E4DF] bg-white/70 mt-auto">
        <div className="max-w-7xl mx-auto px-4 lg:px-8 py-4 flex items-center justify-between text-xs text-[#526059]">
          <span>Krikbuzz Live · Real-time cricket match centre</span>
          <span>Offline-ready scorecard · Grounded AI commentary &amp; Q&amp;A</span>
        </div>
      </footer>

      {/* Mobile Bottom Thumb Tab Bar (56px, combined with 48px top bar = 104px / 844px = 12.3% <= 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-white/95 backdrop-blur-md border-t border-[#E1E4DF] grid grid-cols-5"
      >
        {(
          [
            { id: 'feed', label: 'Feed', Icon: Radio },
            { id: 'predict', label: 'Predict', Icon: Trophy },
            { id: 'chat', label: 'Chat', Icon: MessageSquare },
            { id: 'ask', label: 'Ask', Icon: Sparkles },
            { id: 'scorecard', label: 'Card', Icon: ClipboardList },
          ] as Array<{ id: MobileTab; label: string; Icon: typeof Radio }>
        ).map(({ id, label, Icon }) => {
          const active = mobileTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => selectDesktopSection(id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                active ? 'text-[#0E1F19]' : 'text-[#627069]'
              }`}
            >
              <Icon className="w-4 h-4" strokeWidth={active ? 2.4 : 1.8} aria-hidden="true" />
              <span className="text-[10px] font-medium leading-none">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Wicket Notification Banner */}
      {wicketNotice && (
        <div
          role="alert"
          className="fixed bottom-16 lg:bottom-auto lg:top-20 left-4 right-4 sm:left-auto sm:right-5 sm:w-80 z-50 rounded-xl bg-[#B91C1C] text-white p-3.5 shadow-lg animate-toast-in flex items-start gap-3"
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold">{wicketNotice.title}</p>
            <p className="text-xs text-white/90 mt-0.5 line-clamp-2">{wicketNotice.body}</p>
          </div>
          <button
            type="button"
            onClick={dismissWicketNotice}
            aria-label="Dismiss wicket alert"
            className="p-1 rounded hover:bg-white/15 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Over scored notice */}
      {scoredToast && !wicketNotice && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-auto lg:top-20 left-4 right-4 sm:left-auto sm:right-5 sm:w-80 z-50 rounded-xl bg-[#0E1F19] text-white p-3.5 shadow-lg animate-toast-in"
        >
          <p className="text-xs font-medium">{scoredToast}</p>
        </div>
      )}

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          if (u.role === 'admin') {
            setAdminOpen(true);
          }
        }}
      />
    </div>
  );
}
