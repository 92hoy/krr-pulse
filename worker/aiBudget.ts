/**
 * Spending guard for the AI advisor. Two daily (UTC) limits, counted in one place:
 *
 *   - per visitor: AI_DAILY_LIMIT analyses (IPv6 visitors are counted per /64 network,
 *     because one household can rotate through billions of addresses inside it)
 *   - whole site:  AI_DAILY_CALL_CAP Gemini calls, counting fallbacks and retries too
 *
 * The counters live in a single Durable Object (worker/aiBudgetObject.ts), so they survive
 * isolate restarts and can't be raced by parallel requests. If the counters can't be reached,
 * no Gemini call is made (fail closed).
 */

export const AI_DAILY_LIMIT = 15;
/** Upper bound on Gemini calls per UTC day for all visitors together. */
export const AI_DAILY_CALL_CAP = 50;

/** Synchronous key → count storage. */
export interface CounterStore {
  get(key: string): number;
  set(key: string, value: number): void;
  clear(): void;
}

export interface BudgetState {
  /** Analyses this visitor can still start today (never more than what is left site-wide). */
  remaining: number;
  /** Gemini calls left today for the whole site. */
  siteRemaining: number;
}

export type Reservation = BudgetState & ({ ok: true } | { ok: false; reason: 'visitor' | 'site' });

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Counting rules. Every method is synchronous, so check + increment can't interleave. */
export class AiBudget {
  private readonly store: CounterStore;
  private readonly today: () => string;

  constructor(store: CounterStore, today: () => string = utcDay) {
    this.store = store;
    this.today = today;
  }

  peek(visitor: string): BudgetState {
    const day = this.today();
    const siteRemaining = Math.max(0, AI_DAILY_CALL_CAP - this.store.get(`${day}/site`));
    const own = Math.max(0, AI_DAILY_LIMIT - this.store.get(`${day}/visitor/${visitor}`));
    return { remaining: Math.min(own, siteRemaining), siteRemaining };
  }

  /** Books one analysis for the visitor together with its first Gemini call. */
  reserve(visitor: string): Reservation {
    const before = this.peek(visitor);
    if (before.siteRemaining <= 0) return { ok: false, reason: 'site', ...before };
    if (before.remaining <= 0) return { ok: false, reason: 'visitor', ...before };
    const day = this.today();
    this.addSiteCall(day);
    const key = `${day}/visitor/${visitor}`;
    this.store.set(key, this.store.get(key) + 1);
    return { ok: true, ...this.peek(visitor) };
  }

  /** Books one more Gemini call (fallback model or retry) for an analysis already reserved. */
  takeCall(): boolean {
    const day = this.today();
    if (this.store.get(`${day}/site`) >= AI_DAILY_CALL_CAP) return false;
    this.addSiteCall(day);
    return true;
  }

  private addSiteCall(day: string): void {
    const used = this.store.get(`${day}/site`);
    // First call of a new day: yesterday's counters (and hashed visitor keys) are dropped.
    if (used === 0) this.store.clear();
    this.store.set(`${day}/site`, used + 1);
  }
}

/** Expands an IPv6 address to its /64 prefix; IPv4 (also IPv4-mapped) is kept as is. */
export function visitorNetwork(ip: string): string {
  const addr = ip.trim().toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (mapped) return mapped[1];
  if (!addr.includes(':')) return addr;
  const [head, tail] = addr.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** What the request handlers use; implemented by the Durable Object stub (and by a fake in tests). */
export interface AiBudgetStub {
  peek(visitor: string): Promise<BudgetState>;
  reserve(visitor: string): Promise<Reservation>;
  takeCall(): Promise<boolean>;
}

export interface AiBudgetNamespace {
  getByName(name: string): AiBudgetStub;
}
