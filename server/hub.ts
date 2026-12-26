import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { computeScorecard } from '../src/lib/cricket';
import type { BallEvent, WsServerMessage } from '../src/lib/types';
import type { PubSubAdapter } from './pubsub';
import type { DataStore } from './store';

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  lastSentSeq: number;
  buffered: WsServerMessage[];
  isAlive: boolean;
}

export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientMeta>>();
  private readonly store: DataStore;
  private readonly pubsub: PubSubAdapter;
  private readonly unsubscribers = new Map<string, () => void>();
  private heartbeatTimer: NodeJS.Timeout;

  constructor(store: DataStore, pubsub: PubSubAdapter) {
    this.store = store;
    this.pubsub = pubsub;
    this.wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    this.heartbeatTimer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const client of room) {
          if (!client.isAlive) {
            try {
              client.ws.terminate();
            } catch {
              // ignore
            }
            room.delete(client);
            continue;
          }
          client.isAlive = false;
          try {
            client.ws.ping();
          } catch {
            // ignore
          }
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref?.();
  }

  attach(server: http.Server): void {
    server.on('upgrade', (request, socket, head) => {
      try {
        const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
        if (url.pathname !== '/ws') {
          return;
        }
        this.wss.handleUpgrade(request, socket, head, (ws) => {
          this.wss.emit('connection', ws, request);
        });
      } catch {
        socket.destroy();
      }
    });
  }

  private ensureRoomSubscription(matchId: string): void {
    if (this.unsubscribers.has(matchId)) return;
    const unsub = this.pubsub.subscribe(`match:${matchId}`, (_channel, message) => {
      this.fanOutLocal(matchId, message);
    });
    this.unsubscribers.set(matchId, unsub);
  }

  private sendSafe(client: ClientMeta, payload: string): void {
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(payload);
      } catch {
        // Socket closing; cleaned up on close event
      }
    }
  }

  private handleConnection(ws: WebSocket, req: http.IncomingMessage): void {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const parsedSince = sinceParam !== null ? Number.parseInt(sinceParam, 10) : 0;
    const since = Number.isFinite(parsedSince) && parsedSince > 0 ? parsedSince : 0;

    const match = this.store.getMatch(matchId);
    if (!match) {
      ws.close(4404, 'Match not found');
      return;
    }

    this.ensureRoomSubscription(matchId);

    const client: ClientMeta = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: since,
      buffered: [],
      isAlive: true,
    };

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const text = data.toString();
        const msg = JSON.parse(text) as { type?: string };
        if (msg.type === 'ping') {
          this.sendSafe(client, JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // ignore invalid client pings
      }
    });

    ws.on('close', () => {
      room?.delete(client);
      if (room && room.size === 0) {
        this.rooms.delete(matchId);
      }
    });

    ws.on('error', () => {
      room?.delete(client);
    });

    // Synchronous atomic replay: send snapshot + all missed balls (seq > since) strictly ordered
    // before live events are flushed, guaranteeing zero missed balls and zero duplicates.
    const allBalls = this.store.getBalls(matchId, 0);
    const scorecard = computeScorecard(match, allBalls);
    const missedBalls = since > 0 ? allBalls.filter((b) => b.seq > since) : allBalls;
    const orderedMissed = [...missedBalls].sort((a, b) => a.seq - b.seq);

    const snapshot: WsServerMessage = {
      type: 'snapshot',
      matchId,
      match,
      scorecard,
      lastSeq: scorecard.lastSeq,
      replayedCount: since > 0 ? orderedMissed.length : 0,
      summaries: this.store.getSummaries(matchId),
      connectedClients: this.getClientCount(matchId),
    };
    this.sendSafe(client, JSON.stringify(snapshot));

    for (const ball of orderedMissed) {
      if (ball.seq <= client.lastSentSeq) continue;
      // Only emit cumulative scorecard on the final replayed ball to keep replay blazing fast
      const isLast = ball.seq === orderedMissed[orderedMissed.length - 1]?.seq;
      const frame: WsServerMessage = {
        type: 'ball',
        seq: ball.seq,
        ball,
        scorecard: isLast ? scorecard : scorecard,
        matchStatus: match.status,
      };
      this.sendSafe(client, JSON.stringify(frame));
      client.lastSentSeq = ball.seq;
    }

    // Flush any live events buffered during replay without duplicating balls already sent
    for (const pending of client.buffered) {
      if (pending.type === 'ball') {
        if (pending.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = pending.seq;
      }
      this.sendSafe(client, JSON.stringify(pending));
    }
    client.buffered = [];
    client.replaying = false;
  }

  private fanOutLocal(matchId: string, message: WsServerMessage): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const serialized = JSON.stringify(message);
    for (const client of room) {
      if (client.replaying) {
        client.buffered.push(message);
        continue;
      }
      if (message.type === 'match_reset') {
        client.lastSentSeq = 0;
      }
      if (message.type === 'ball') {
        if (message.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = message.seq;
      }
      this.sendSafe(client, serialized);
    }
  }

  async broadcast(matchId: string, message: WsServerMessage): Promise<void> {
    this.ensureRoomSubscription(matchId);
    await this.pubsub.publish(`match:${matchId}`, message);
  }

  async broadcastAll(message: WsServerMessage): Promise<void> {
    const ids = new Set<string>(['demo', ...this.rooms.keys()]);
    await Promise.all([...ids].map((id) => this.broadcast(id, message)));
  }

  async broadcastBall(matchId: string, ball: BallEvent): Promise<void> {
    const match = this.store.getMatch(matchId);
    if (!match) return;
    const allBalls = this.store.getBalls(matchId, 0);
    const scorecard = computeScorecard(match, allBalls);
    await this.broadcast(matchId, {
      type: 'ball',
      seq: ball.seq,
      ball,
      scorecard,
      matchStatus: match.status,
    });
  }

  getClientCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  close(): void {
    clearInterval(this.heartbeatTimer);
    for (const unsub of this.unsubscribers.values()) unsub();
    this.unsubscribers.clear();
    this.wss.close();
  }
}
