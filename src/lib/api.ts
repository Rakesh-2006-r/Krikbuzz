import type {
  BallEvent,
  ChatMessage,
  ExtraType,
  LeaderboardEntry,
  MatchScorecard,
  MatchWithSummary,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  WicketType,
} from './types';

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

const TOKEN_KEY = 'krikbuzz_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const errObj = payload as { error?: string; reason?: string } | null;
    const msg = errObj?.error || errObj?.reason || `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, payload);
  }
  return payload as T;
}

export const api = {
  signup: (body: { email: string; password: string; name: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  me: () => request<{ user: PublicUser }>('/api/auth/me'),

  forgotPassword: (body: { email: string; name: string }) =>
    request<{ ok: boolean; message: string; resetCode?: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  resetPassword: (body: { email: string; code: string; newPassword: string }) =>
    request<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getMatches: () => request<{ matches: MatchWithSummary[] }>('/api/matches'),

  getBalls: (matchId: string, since = 0) =>
    request<{ balls: BallEvent[] }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    ),

  getMyPredictions: (matchId: string) =>
    request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
    ),

  placePrediction: (
    matchId: string,
    body: { innings: 1 | 2; over: number; bucket: PredictionBucket },
  ) =>
    request<{ prediction: PredictionRecord; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  sendChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage; remainingInWindow?: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
    ),

  askMatch: (matchId: string, question: string) =>
    request<{ answer: string; grounded: boolean; source: string; note?: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      },
    ),

  simulate: (
    matchId: string,
    body: {
      action?: 'ball' | 'reset' | 'pause' | 'resume';
      runs?: number;
      isWicket?: boolean;
      wicketType?: WicketType;
      extraType?: ExtraType;
      batter?: string;
      bowler?: string;
      commentary?: string;
    },
  ) =>
    request<{ ball?: BallEvent; scorecard?: MatchScorecard; status?: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  getAdminOverview: (matchId: string) =>
    request<import('./types').AdminOverview>(
      `/api/admin/overview?matchId=${encodeURIComponent(matchId)}`,
    ),

  updateMatchInfo: (
    matchId: string,
    body: { title?: string; series?: string; venue?: string; toss?: string },
  ) =>
    request<{ match: import('./types').MatchInfo }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/info`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    ),

  sendAdminAnnouncement: (matchId: string, text: string) =>
    request<{ message: ChatMessage }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/announce`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
    ),

  deleteChatMessage: (matchId: string, messageId: string) =>
    request<{ ok: boolean; messageId: string }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/chat/${encodeURIComponent(messageId)}`,
      {
        method: 'DELETE',
      },
    ),

  clearMatchChat: (matchId: string) =>
    request<{ ok: boolean; removed: number }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/chat/clear`,
      {
        method: 'POST',
      },
    ),

  createMatch: (body: {
    teamAName: string;
    teamACode: string;
    teamBName: string;
    teamBCode: string;
    series?: string;
    venue?: string;
    format?: string;
    totalOvers?: number;
    toss?: string;
    status?: 'live' | 'upcoming' | 'completed';
    teamAPlayers?: string;
    teamBPlayers?: string;
    innings1?: { runs: number; wickets: number; overs: string };
    innings2?: { runs: number; wickets: number; overs: string };
  }) =>
    request<{ match: import('./types').MatchInfo; scorecard: MatchScorecard }>(
      '/api/admin/matches',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  updateMatchScore: (
    matchId: string,
    body: {
      innings1: { runs: number; wickets: number; overs: string };
      innings2?: { runs: number; wickets: number; overs: string };
      status?: 'live' | 'upcoming' | 'completed';
    },
  ) =>
    request<{ match: import('./types').MatchInfo; scorecard: MatchScorecard }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/score`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  deleteMatch: (matchId: string) =>
    request<{ ok: boolean; id: string }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}`,
      {
        method: 'DELETE',
      },
    ),

  updateUserRole: (userId: string, role: 'fan' | 'admin') =>
    request<{ user: PublicUser }>(
      `/api/admin/users/${encodeURIComponent(userId)}/role`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
    ),
};
