/**
 * LIVE transport: one SSE stream for events + REST commands.
 *
 *   GET  /api/health                → { status: "UP" }      (LIVE detection)
 *   GET  /api/events                → SSE, event name = eventType, data = envelope
 *   POST /api/race/start            { totalCount }          → { runId }
 *   POST /api/control/delay         { delayMs }
 *   POST /api/reset
 *   POST /api/replay                { fromOffset }          → { runId }   (all brokers)
 *   POST /api/spike                 { count }               → { runId }   (all brokers)
 *   POST /api/poison                { badCount, goodCount } → { runId }   (all brokers)
 *   POST /api/dlq/replay                                    → { runId }   (all brokers)
 */
import { ARENA_EVENT_TYPES, type ArenaEvent, type ArenaTransport } from '../types/brokerArena';

export type SseStatus = 'CONNECTING' | 'OPEN' | 'RECONNECTING' | 'FAILED';

export interface SseClientOptions {
  url: string;
  onEvent: (event: ArenaEvent) => void;
  onStatus?: (status: SseStatus) => void;
  /** Consecutive failed reconnects before giving up (→ FAILED). */
  maxRetries?: number;
}

/**
 * Opens an EventSource with exponential-backoff reconnects and de-duplicates
 * events by eventId (the server may replay recent events after a reconnect).
 */
export function createSseClient({ url, onEvent, onStatus, maxRetries = 4 }: SseClientOptions) {
  let source: EventSource | null = null;
  let retries = 0;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const seen = new Set<string>();
  const seenOrder: string[] = [];

  const dispatch = (raw: MessageEvent<string>) => {
    let event: ArenaEvent;
    try {
      event = JSON.parse(raw.data) as ArenaEvent;
    } catch {
      return;
    }
    if (!event?.eventId || seen.has(event.eventId)) return;
    seen.add(event.eventId);
    seenOrder.push(event.eventId);
    if (seenOrder.length > 1000) seen.delete(seenOrder.shift()!);
    onEvent(event);
  };

  const connect = () => {
    if (closed) return;
    onStatus?.(retries === 0 ? 'CONNECTING' : 'RECONNECTING');
    source = new EventSource(url);
    source.onopen = () => {
      retries = 0;
      onStatus?.('OPEN');
    };
    // Named events (event: RACE_PROGRESS …) and unnamed `message` events.
    ARENA_EVENT_TYPES.forEach((type) => source!.addEventListener(type, dispatch as EventListener));
    source.onmessage = dispatch;
    source.onerror = () => {
      source?.close();
      source = null;
      if (closed) return;
      retries += 1;
      if (retries > maxRetries) {
        onStatus?.('FAILED');
        return;
      }
      onStatus?.('RECONNECTING');
      retryTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** (retries - 1)));
    };
  };

  connect();

  return {
    close() {
      closed = true;
      clearTimeout(retryTimer);
      source?.close();
    },
  };
}

/** Resolves true if the backend answers /api/health within `timeoutMs`. */
export async function probeBackend(baseUrl: string, timeoutMs = 1500): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: ctrl.signal });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => ({}))) as { status?: string };
    return body.status === undefined || body.status === 'UP';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export class LiveArenaTransport implements ArenaTransport {
  readonly mode = 'LIVE' as const;
  private listeners = new Set<(e: ArenaEvent) => void>();
  private client: ReturnType<typeof createSseClient>;

  constructor(
    private readonly baseUrl: string,
    onStatus: (status: SseStatus) => void,
  ) {
    this.client = createSseClient({
      url: `${baseUrl}/api/events`,
      onEvent: (e) => this.listeners.forEach((l) => l(e)),
      onStatus,
    });
  }

  subscribe(listener: (e: ArenaEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose() {
    this.client.close();
    this.listeners.clear();
  }

  private async post<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  startRace(req: { totalCount: number }) {
    return this.post<{ runId: string }>('/api/race/start', req);
  }
  async setConsumerDelay(req: { delayMs: number }) {
    await this.post('/api/control/delay', req);
  }
  async reset() {
    await this.post('/api/reset');
  }
  replay(req: { fromOffset: number }) {
    return this.post<{ runId: string }>('/api/replay', req);
  }
  spike(req: { count: number }) {
    return this.post<{ runId: string }>('/api/spike', req);
  }
  poison(req: { badCount: number; goodCount: number }) {
    return this.post<{ runId: string }>('/api/poison', req);
  }
  dlqReplay() {
    return this.post<{ runId: string }>('/api/dlq/replay');
  }
}
