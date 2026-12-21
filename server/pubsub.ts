import type { WsServerMessage } from '../src/lib/types';

export type PubSubHandler = (channel: string, message: WsServerMessage) => void;

export interface PubSubAdapter {
  mode: 'in-process' | 'redis';
  publish(channel: string, message: WsServerMessage): Promise<void>;
  subscribe(channel: string, handler: PubSubHandler): () => void;
}

/**
 * In-process pub/sub hub for single-instance deployments.
 * For horizontal multi-instance WebSocket scaling (G1), set REDIS_URL and wire
 * a Redis publisher/subscriber client implementing this same PubSubAdapter contract.
 */
export class InProcessPubSub implements PubSubAdapter {
  readonly mode = 'in-process' as const;
  private readonly listeners = new Map<string, Set<PubSubHandler>>();

  async publish(channel: string, message: WsServerMessage): Promise<void> {
    const set = this.listeners.get(channel);
    if (!set || set.size === 0) return;
    for (const handler of set) {
      handler(channel, message);
    }
  }

  subscribe(channel: string, handler: PubSubHandler): () => void {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.listeners.delete(channel);
      }
    };
  }
}

export function createPubSub(): PubSubAdapter {
  if (process.env.REDIS_URL) {
    console.info(
      '[pubsub] REDIS_URL detected. Configure ioredis/redis adapter package for multi-instance fan-out; falling back to in-process pub/sub for this single-node runtime.',
    );
  }
  return new InProcessPubSub();
}
