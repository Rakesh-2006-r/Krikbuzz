import { useEffect, useRef, useState } from 'react';
import { computeScorecard } from '../lib/cricket';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  MatchScorecard,
  WsServerMessage,
} from '../lib/types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface CachedMatchState {
  match: MatchInfo;
  balls: BallEvent[];
  summaries: InningsSummary[];
  savedAt: string;
}

function cacheKey(matchId: string): string {
  return `krikbuzz_offline_cache_${matchId}`;
}

function readCache(matchId: string): CachedMatchState | null {
  try {
    const raw = localStorage.getItem(cacheKey(matchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMatchState;
    if (parsed && parsed.match && Array.isArray(parsed.balls)) return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeCache(matchId: string, data: CachedMatchState): void {
  try {
    localStorage.setItem(cacheKey(matchId), JSON.stringify(data));
  } catch {
    // quota exceeded; ignore
  }
}

export interface WicketNotice {
  id: number;
  title: string;
  body: string;
}

interface UseMatchSocketOptions {
  matchId: string;
  wicketAlertsEnabled: boolean;
  onScoredOver?: (info: { innings: 1 | 2; over: number; actualRuns: number; actualBucket: string }) => void;
  onMatchesChanged?: () => void;
}

export function useMatchSocket({
  matchId,
  wicketAlertsEnabled,
  onScoredOver,
  onMatchesChanged,
}: UseMatchSocketOptions) {
  const [match, setMatch] = useState<MatchInfo | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [lastReplayedCount, setLastReplayedCount] = useState(0);
  const [wicketNotice, setWicketNotice] = useState<WicketNotice | null>(null);
  const [lastSeq, setLastSeq] = useState(0);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const lastSeqRef = useRef(0);
  const matchRef = useRef<MatchInfo | null>(null);
  const ballsRef = useRef<BallEvent[]>([]);
  const summariesRef = useRef<InningsSummary[]>([]);
  const wicketAlertsRef = useRef(wicketAlertsEnabled);
  const onScoredOverRef = useRef(onScoredOver);
  const onMatchesChangedRef = useRef(onMatchesChanged);
  const initialReplayRemainingRef = useRef(0);
  const snapshotReceivedAtRef = useRef(0);

  wicketAlertsRef.current = wicketAlertsEnabled;
  onScoredOverRef.current = onScoredOver;
  onMatchesChangedRef.current = onMatchesChanged;

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    initialReplayRemainingRef.current = 0;
    snapshotReceivedAtRef.current = 0;

    // Reset state & hydrate offline cache immediately for instant scorecard display
    const cached = readCache(matchId);
    if (cached) {
      matchRef.current = cached.match;
      ballsRef.current = cached.balls;
      summariesRef.current = cached.summaries || [];
      const lastCachedSeq = cached.balls.length > 0 ? cached.balls[cached.balls.length - 1].seq : 0;
      lastSeqRef.current = 0;
      setMatch(cached.match);
      setBalls(cached.balls);
      setSummaries(cached.summaries || []);
      setScorecard(computeScorecard(cached.match, cached.balls));
      setLastSeq(lastCachedSeq);
      setCachedAt(cached.savedAt);
    } else {
      matchRef.current = null;
      ballsRef.current = [];
      summariesRef.current = [];
      lastSeqRef.current = 0;
      setMatch(null);
      setBalls([]);
      setSummaries([]);
      setScorecard(null);
      setLastSeq(0);
      setCachedAt(null);
    }
    setChatMessages([]);
    setLeaderboard([]);
    setLastReplayedCount(0);
    setWicketNotice(null);

    const persist = () => {
      if (!matchRef.current) return;
      const savedAt = new Date().toISOString();
      setCachedAt(savedAt);
      writeCache(matchId, {
        match: matchRef.current,
        balls: ballsRef.current,
        summaries: summariesRef.current,
        savedAt,
      });
    };

    // Hydrate chat and leaderboard over REST on match open
    fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { messages?: ChatMessage[] } | null) => {
        if (active && data?.messages) setChatMessages(data.messages);
      })
      .catch(() => {});

    fetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { leaderboard?: LeaderboardEntry[] } | null) => {
        if (active && data?.leaderboard) setLeaderboard(data.leaderboard);
      })
      .catch(() => {});

    const notifyWicket = (ball: BallEvent) => {
      const title = `WICKET! ${ball.dismissedBatter || ball.batter} out`;
      const body = `${ball.overDisplay} ov — ${ball.commentary}`;
      setWicketNotice({ id: Date.now() + ball.seq, title, body });
      if (
        wicketAlertsRef.current &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(title, { body, icon: '/pwa-192x192.png' });
        } catch {
          // ignore notification error in sandboxed iframes
        }
      }
    };

    const connect = () => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const since = lastSeqRef.current;
      const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!active) return;
        attempt = 0;
        setConnectionState('live');
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20_000);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(event.data as string) as WsServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'snapshot') {
          matchRef.current = msg.match;
          setMatch(msg.match);
          setScorecard(msg.scorecard);
          summariesRef.current = msg.summaries || [];
          setSummaries(msg.summaries || []);
          snapshotReceivedAtRef.current = Date.now();
          initialReplayRemainingRef.current = msg.lastSeq;
          if (msg.replayedCount > 0) {
            setLastReplayedCount(msg.replayedCount);
          }
          // If server reset to a lower seq than our client had, resync cleanly
          if (msg.lastSeq < lastSeqRef.current) {
            ballsRef.current = [];
            lastSeqRef.current = 0;
            setBalls([]);
            setLastSeq(0);
          }
          persist();
          return;
        }

        if (msg.type === 'ball') {
          const incoming = msg.ball;
          const prev = ballsRef.current;
          // Duplicate-safe idempotent merge by seq
          if (prev.some((b) => b.seq === incoming.seq)) {
            return;
          }
          const isHistoricalReplay =
            incoming.seq <= initialReplayRemainingRef.current ||
            Date.now() - snapshotReceivedAtRef.current < 1200;

          const nextBalls = [...prev, incoming].sort((a, b) => a.seq - b.seq);
          ballsRef.current = nextBalls;
          lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seq);
          setBalls(nextBalls);
          setLastSeq(lastSeqRef.current);

          if (matchRef.current) {
            matchRef.current = { ...matchRef.current, status: msg.matchStatus };
            setMatch(matchRef.current);
            setScorecard(computeScorecard(matchRef.current, nextBalls));
          } else {
            setScorecard(msg.scorecard);
          }

          if (incoming.isWicket && !isHistoricalReplay) {
            notifyWicket(incoming);
          }
          persist();
          return;
        }

        if (msg.type === 'commentary_update') {
          const nextBalls = ballsRef.current.map((b) =>
            b.seq === msg.seq
              ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource }
              : b,
          );
          ballsRef.current = nextBalls;
          setBalls(nextBalls);
          persist();
          return;
        }

        if (msg.type === 'chat') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            return [...prev, msg.message].slice(-120);
          });
          return;
        }

        if (msg.type === 'chat_deleted') {
          setChatMessages((prev) => prev.filter((m) => m.id !== msg.messageId));
          return;
        }

        if (msg.type === 'chat_cleared') {
          setChatMessages([]);
          return;
        }

        if (msg.type === 'match_updated') {
          matchRef.current = msg.match;
          setMatch(msg.match);
          setScorecard(computeScorecard(msg.match, ballsRef.current));
          persist();
          return;
        }

        if (msg.type === 'matches_changed') {
          onMatchesChangedRef.current?.();
          return;
        }

        if (msg.type === 'leaderboard') {
          setLeaderboard(msg.leaderboard);
          if (msg.scoredOver && onScoredOverRef.current) {
            onScoredOverRef.current(msg.scoredOver);
          }
          return;
        }

        if (msg.type === 'innings_summary') {
          setSummaries((prev) => {
            if (prev.some((s) => s.innings === msg.summary.innings)) return prev;
            const next = [...prev, msg.summary].sort((a, b) => a.innings - b.innings);
            summariesRef.current = next;
            return next;
          });
          persist();
          return;
        }

        if (msg.type === 'match_reset') {
          matchRef.current = msg.match;
          ballsRef.current = [];
          summariesRef.current = [];
          lastSeqRef.current = 0;
          setMatch(msg.match);
          setBalls([]);
          setSummaries([]);
          setScorecard(msg.scorecard);
          setLeaderboard([]);
          setLastSeq(0);
          setLastReplayedCount(0);
          persist();
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!active) return;
        attempt += 1;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setConnectionState('offline');
          return;
        }
        setConnectionState('reconnecting');
        const delay = Math.min(8000, 600 * Math.pow(1.6, Math.min(attempt, 6)));
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // close handler schedules reconnect
      };
    };

    const handleOnline = () => {
      attempt = 0;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        connect();
      }
    };
    const handleOffline = () => {
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [matchId]);

  const dismissWicketNotice = () => setWicketNotice(null);

  return {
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
  };
}
