/**
 * DEMO simulation engine.
 *
 * Runs entirely in the browser when no backend is reachable (e.g. the public
 * Cloudflare Pages build). It implements the same ArenaTransport contract as
 * the LIVE SSE transport and emits the exact same event envelopes, so every
 * interaction — race, Kafka replay, Redis spike, RabbitMQ DLQ — behaves the
 * same way in both modes.
 *
 * Timings and latencies are illustrative profiles, NOT measurements. Real
 * numbers come from the k6 benchmark against the Docker broker stack.
 */
import { BROKER_META } from '../lib/brokers';
import { fmtInt, newId, newRunId } from '../lib/format';
import {
  BROKERS,
  type ArenaEvent,
  type ArenaEventType,
  type ArenaPayloadMap,
  type ArenaTransport,
  type BrokerId,
  type DlqItem,
  type DlqReasonCode,
  type DlqReplayResult,
  type DlqSummary,
  type MilestoneStage,
} from '../types/brokerArena';

type Channel = 'race' | 'kafka' | 'redis' | 'rabbit';
type Listener = (event: ArenaEvent) => void;

const RACE_TICK_MS = 50;
const SCENARIO_TICK_MS = 60;
/** Time the bounded worker pool needs to publish all orders. */
const PUBLISH_SEC = 0.42;
const STAGES: { pct: number; stage: MilestoneStage }[] = [
  { pct: 25, stage: '25%' },
  { pct: 50, stage: '50%' },
  { pct: 75, stage: '75%' },
];

interface RaceProfile {
  /** seconds to drain 2,000 orders, normal / with +50ms consumer delay */
  durationSec: number;
  delayedSec: number;
  p95LatencyMs: number;
  /** progress curve: x in [0,1] (time fraction) → fraction processed */
  curve: (x: number) => number;
}

/** Kafka consumes in poll batches and commits offsets per batch → staircase. */
const kafkaCurve = (x: number) => {
  const batches = 9;
  const s = x * batches;
  const k = Math.floor(s);
  const f = s - k;
  return Math.min(1, (k + Math.min(1, f * 1.45)) / batches);
};

const PROFILES: Record<BrokerId, RaceProfile> = {
  REDIS_STREAMS: { durationSec: 0.68, delayedSec: 1.95, p95LatencyMs: 4.2, curve: (x) => 1 - Math.pow(1 - x, 1.6) },
  KAFKA: { durationSec: 1.14, delayedSec: 2.45, p95LatencyMs: 18.4, curve: kafkaCurve },
  RABBITMQ: { durationSec: 2.05, delayedSec: 3.82, p95LatencyMs: 34.1, curve: (x) => Math.pow(x, 1.15) },
};

const jitter = (spread: number) => 1 + (Math.random() * 2 - 1) * spread;
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

const shuffle = <T,>(arr: T[]) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const PRODUCTS = [
  { id: 'prod_limited_01', price: 15000 },
  { id: 'prod_sneakers_02', price: 129000 },
  { id: 'prod_hoodie_03', price: 59000 },
  { id: 'prod_cap_04', price: 32000 },
];

const REASON_LABEL: Record<DlqReasonCode, string> = {
  NEGATIVE_QUANTITY: '음수 수량',
  PG_TIMEOUT: 'PG 결제 타임아웃',
};

const emptyBreakdown = (): Record<DlqReasonCode, number> => ({ NEGATIVE_QUANTITY: 0, PG_TIMEOUT: 0 });

export class DemoSimulationEngine implements ArenaTransport {
  readonly mode = 'DEMO' as const;

  private listeners = new Set<Listener>();
  private timers: Record<Channel, ReturnType<typeof setTimeout>[]> = { race: [], kafka: [], redis: [], rabbit: [] };
  private consumerDelayMs = 0;

  // RabbitMQ state that survives between commands (the DLQ is durable).
  private dlqItems: DlqItem[] = [];
  private rabbitSuccess = 0;
  private replayRound = 0;

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose() {
    (Object.keys(this.timers) as Channel[]).forEach((c) => this.cancel(c));
    this.listeners.clear();
  }

  // ───────────────────────────── plumbing ─────────────────────────────

  private emit<K extends ArenaEventType>(eventType: K, runId: string, startedAt: number, payload: ArenaPayloadMap[K]) {
    const event = {
      eventId: newId('evt'),
      eventType,
      runId,
      timestamp: new Date().toISOString(),
      elapsedMs: Math.round(performance.now() - startedAt),
      payload,
    } as ArenaEvent;
    this.listeners.forEach((l) => l(event));
  }

  private every(channel: Channel, ms: number, fn: () => void) {
    this.timers[channel].push(setInterval(fn, ms));
  }

  private cancel(channel: Channel) {
    this.timers[channel].forEach((t) => clearInterval(t));
    this.timers[channel] = [];
  }

  // ───────────────────────────── race ─────────────────────────────

  async startRace({ totalCount }: { totalCount: number }) {
    this.cancel('race');
    const runId = newRunId();
    const t0 = performance.now();
    const delayed = this.consumerDelayMs > 0;

    const lanes = BROKERS.map((broker) => ({
      broker,
      profile: PROFILES[broker],
      durationSec: (delayed ? PROFILES[broker].delayedSec : PROFILES[broker].durationSec) * jitter(0.05),
      history: [] as { t: number; n: number }[],
      reached: new Set<number>(),
      finished: false,
    }));

    this.emit('RACE_STARTED', runId, t0, { totalCount, consumerDelayMs: this.consumerDelayMs });

    let rank = 0;
    this.every('race', RACE_TICK_MS, () => {
      const t = (performance.now() - t0) / 1000;
      const published = Math.min(totalCount, Math.round((totalCount * t) / PUBLISH_SEC));

      for (const lane of lanes) {
        if (lane.finished) continue;
        const meta = BROKER_META[lane.broker];
        const x = clamp01(t / lane.durationSec);
        let processed = Math.min(published, Math.round(totalCount * lane.profile.curve(x)));
        if (x >= 1) processed = totalCount;

        // TPS over a ~300ms sliding window
        lane.history.push({ t, n: processed });
        while (lane.history.length > 2 && t - lane.history[0].t > 0.3) lane.history.shift();
        const first = lane.history[0];
        const dt = t - first.t;
        const currentTps = dt > 0 ? Math.round((processed - first.n) / dt) : 0;

        const snapshot = {
          broker: lane.broker,
          processedCount: processed,
          totalCount,
          progressPercent: round2((processed / totalCount) * 100),
          currentTps,
          backlogCount: Math.max(0, published - processed),
          backlogLabel: meta.backlogLabel,
        };

        const crossed = STAGES.filter((s) => !lane.reached.has(s.pct) && processed >= (totalCount * s.pct) / 100);
        if (crossed.length === 0) {
          this.emit('RACE_PROGRESS', runId, t0, { ...snapshot, milestone: null });
        }
        for (const s of crossed) {
          lane.reached.add(s.pct);
          const mark = (totalCount * s.pct) / 100;
          this.emit('RACE_MILESTONE', runId, t0, {
            ...snapshot,
            milestone: {
              reached: true,
              stage: s.stage,
              message: `[${meta.short}] ${fmtInt(mark)} / ${fmtInt(totalCount)}건 처리 돌파 (${s.stage})`,
            },
          });
        }

        if (processed >= totalCount) {
          lane.finished = true;
          rank += 1;
          const durationSec = round2(t);
          const avgTps = Math.round(totalCount / t);
          const p95 = (delayed ? lane.profile.p95LatencyMs + 50 : lane.profile.p95LatencyMs) * jitter(0.06);
          this.emit('RACE_FINISHED', runId, t0, {
            broker: lane.broker,
            rank,
            totalCount,
            durationSec,
            avgTps,
            p95LatencyMs: round2(p95),
            feedMessage: `${durationSec.toFixed(2)}s [${meta.short}] #${totalCount} 완주 (${rank}위 · 평균 ${fmtInt(avgTps)} TPS)`,
          });
        }
      }

      if (lanes.every((l) => l.finished)) this.cancel('race');
    });

    return { runId };
  }

  async setConsumerDelay({ delayMs }: { delayMs: number }) {
    this.consumerDelayMs = delayMs;
    this.emit('CONSUMER_DELAY_CHANGED', 'control', performance.now(), { delayMs });
  }

  async reset() {
    (Object.keys(this.timers) as Channel[]).forEach((c) => this.cancel(c));
    this.dlqItems = [];
    this.rabbitSuccess = 0;
    this.replayRound = 0;
    this.consumerDelayMs = 0;
    this.emit('RUN_RESET', 'reset', performance.now(), {});
  }

  // ───────────────────────────── Kafka: offset replay ─────────────────────────────

  async kafkaReplay({ fromOffset }: { fromOffset: number }) {
    this.cancel('kafka');
    const runId = newRunId();
    const t0 = performance.now();
    const logEnd = 2000;
    const totalCount = Math.max(0, logEnd - fromOffset);
    const durationSec = 2.6 * jitter(0.05);

    this.every('kafka', SCENARIO_TICK_MS, () => {
      const t = (performance.now() - t0) / 1000;
      const x = clamp01(t / durationSec);
      const processedCount = x >= 1 ? totalCount : Math.round(totalCount * kafkaCurve(x));
      this.emit('KAFKA_REPLAY_PROGRESS', runId, t0, {
        fromOffset,
        currentOffset: fromOffset + processedCount,
        processedCount,
        totalCount,
      });
      if (x >= 1) {
        this.cancel('kafka');
        this.emit('KAFKA_REPLAY_COMPLETED', runId, t0, { fromOffset, totalCount, durationSec: round2(t) });
      }
    });

    return { runId };
  }

  // ───────────────────────────── Redis: latency spike ─────────────────────────────

  async redisSpike({ count }: { count: number }) {
    this.cancel('redis');
    const runId = newRunId();
    const t0 = performance.now();
    const maxLen = 5000;
    const produceSec = 0.75 * jitter(0.05);
    const consumeSec = 0.95 * jitter(0.05);
    const finalAvg = 0.42 * jitter(0.08);
    const finalP99 = 1.15 * jitter(0.08);

    this.every('redis', SCENARIO_TICK_MS, () => {
      const t = (performance.now() - t0) / 1000;
      const added = Math.round(count * clamp01(t / produceSec));
      const processedCount = Math.min(added, Math.round(count * clamp01((t - 0.04) / consumeSec)));
      const done = processedCount >= count;
      const warm = 1 - clamp01(t / consumeSec);
      const avg = done ? finalAvg : finalAvg * (1 + 0.35 * warm) * jitter(0.04);
      const p99 = done ? finalP99 : finalP99 * (1 + 0.5 * warm) * jitter(0.06);
      const payload = {
        count,
        processedCount,
        streamLength: Math.min(added, maxLen),
        maxLen,
        trimmedCount: Math.max(0, added - maxLen),
        avgLatencyMs: round2(avg),
        p99LatencyMs: round2(p99),
      };
      this.emit('REDIS_SPIKE_PROGRESS', runId, t0, payload);
      if (done) {
        this.cancel('redis');
        const { processedCount: _p, ...rest } = payload;
        void _p;
        this.emit('REDIS_SPIKE_COMPLETED', runId, t0, rest);
      }
    });

    return { runId };
  }

  // ───────────────────────────── RabbitMQ: poison → DLQ ─────────────────────────────

  private buildPoisonItems(badCount: number, goodCount: number) {
    const total = badCount + goodCount;
    const negCount = Math.round(badCount * 0.56);
    const badIdx = shuffle(Array.from({ length: total }, (_, i) => i))
      .slice(0, badCount)
      .sort((a, b) => a - b);
    const reasons = shuffle<DlqReasonCode>([
      ...Array<DlqReasonCode>(negCount).fill('NEGATIVE_QUANTITY'),
      ...Array<DlqReasonCode>(badCount - negCount).fill('PG_TIMEOUT'),
    ]);

    return badIdx.map((idx, i) => {
      const reasonCode = reasons[i];
      const orderNo = 1000 + idx;
      const product = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];
      const quantity = reasonCode === 'NEGATIVE_QUANTITY' ? -1 - Math.floor(Math.random() * 4) : 1 + Math.floor(Math.random() * 3);
      return {
        arrivalSec: (1.2 * idx) / total,
        item: {
          dlqId: `dlq_ord_${orderNo}`,
          orderId: `ORD-${orderNo}`,
          status: 'QUARANTINED' as const,
          reasonCode,
          reasonLabel: REASON_LABEL[reasonCode],
          errorMessage:
            reasonCode === 'NEGATIVE_QUANTITY'
              ? `Order quantity must be greater than 0 (received: ${quantity})`
              : 'PG approval timed out after 3,000ms (gateway: mock-pg)',
          retryCount: 3,
          maxRetry: 3,
          quarantinedAt: '',
          rawPayload: {
            orderId: `ORD-${orderNo}`,
            userId: `user_${String(1000 + Math.floor(Math.random() * 9000))}`,
            productId: product.id,
            quantity,
            amount: quantity * product.price,
            paymentMethod: reasonCode === 'PG_TIMEOUT' ? 'CARD' : 'POINT',
          },
          headers: {
            'x-death': [
              {
                count: 3,
                reason: 'rejected',
                queue: 'orders.main',
                exchange: 'orders.exchange',
                'routing-keys': ['order.created'],
              },
            ],
            'x-first-death-reason': 'rejected',
            'x-first-death-queue': 'orders.main',
          },
        } satisfies DlqItem,
      };
    });
  }

  async rabbitPoison({ badCount, goodCount }: { badCount: number; goodCount: number }) {
    this.cancel('rabbit');
    const runId = newRunId();
    const t0 = performance.now();
    this.dlqItems = [];
    this.rabbitSuccess = 0;
    this.replayRound = 0;

    // Retry backoff: 1st +0.35s, 2nd +0.8s, 3rd +1.5s → dead-lettered.
    const DEAD_AFTER = 1.5;
    const poison = this.buildPoisonItems(badCount, goodCount);
    const quarantined = new Set<string>();

    this.every('rabbit', 100, () => {
      const t = (performance.now() - t0) / 1000;
      const successCount = Math.round(goodCount * clamp01(t / 1.2));
      const breakdown = emptyBreakdown();
      let retryingCount = 0;
      for (const p of poison) {
        if (t >= p.arrivalSec + DEAD_AFTER) {
          if (!quarantined.has(p.item.dlqId)) {
            quarantined.add(p.item.dlqId);
            p.item.quarantinedAt = new Date().toISOString();
          }
          breakdown[p.item.reasonCode] += 1;
        } else if (t >= p.arrivalSec) {
          retryingCount += 1;
        }
      }
      const summary: DlqSummary = { successCount, retryingCount, dlqCount: quarantined.size, reasonBreakdown: breakdown };

      if (quarantined.size === badCount && successCount === goodCount) {
        this.cancel('rabbit');
        this.rabbitSuccess = successCount;
        this.dlqItems = poison.map((p) => p.item);
        this.emit('DLQ_QUARANTINED', runId, t0, { broker: 'RABBITMQ', summary, items: this.dlqItems });
      } else {
        this.emit('DLQ_RETRY_PROGRESS', runId, t0, { summary });
      }
    });

    return { runId };
  }

  async rabbitDlqReplay() {
    this.cancel('rabbit');
    const runId = newRunId();
    const t0 = performance.now();
    const items = [...this.dlqItems];
    this.replayRound += 1;
    const firstRound = this.replayRound === 1;

    // First replay: negative quantities are sanitized and recovered; the PG
    // gateway is still flaky for the last 3 timeouts. A later replay clears them.
    const pgItems = items.filter((i) => i.reasonCode === 'PG_TIMEOUT');
    const stillFailingIds = new Set(firstRound ? pgItems.slice(-3).map((i) => i.dlqId) : []);
    const durationSec = 1.4 * jitter(0.05);
    const baseSuccess = this.rabbitSuccess;

    this.every('rabbit', 100, () => {
      const t = (performance.now() - t0) / 1000;
      const x = clamp01(t / durationSec);
      const handled = Math.round(items.length * x);
      const recoveredSoFar = items.slice(0, handled).filter((i) => !stillFailingIds.has(i.dlqId)).length;

      if (x < 1) {
        const breakdown = emptyBreakdown();
        items.slice(handled).forEach((i) => (breakdown[i.reasonCode] += 1));
        this.emit('DLQ_RETRY_PROGRESS', runId, t0, {
          summary: {
            successCount: baseSuccess + recoveredSoFar,
            retryingCount: items.length - handled,
            dlqCount: items.length - handled,
            reasonBreakdown: breakdown,
          },
        });
        return;
      }

      this.cancel('rabbit');
      const now = new Date().toISOString();
      const results: DlqReplayResult[] = items.map((i) =>
        stillFailingIds.has(i.dlqId)
          ? { dlqId: i.dlqId, orderId: i.orderId, status: 'STILL_FAILED', note: 'PG gateway still timing out — kept in DLQ for a later replay' }
          : {
              dlqId: i.dlqId,
              orderId: i.orderId,
              status: 'RECOVERED',
              recoveredAt: now,
              note:
                i.reasonCode === 'NEGATIVE_QUANTITY'
                  ? 'Sanitized quantity to 1 and re-published to main queue'
                  : 'PG approval succeeded on re-publish',
            },
      );
      const recoveredCount = results.filter((r) => r.status === 'RECOVERED').length;
      this.dlqItems = items.filter((i) => stillFailingIds.has(i.dlqId));
      this.rabbitSuccess = baseSuccess + recoveredCount;
      const breakdown = emptyBreakdown();
      this.dlqItems.forEach((i) => (breakdown[i.reasonCode] += 1));

      this.emit('DLQ_REPLAY_COMPLETED', runId, t0, {
        replayId: newId('replay'),
        totalCount: items.length,
        recoveredCount,
        stillFailedCount: items.length - recoveredCount,
        remainingDlqCount: this.dlqItems.length,
        summary: { successCount: this.rabbitSuccess, retryingCount: 0, dlqCount: this.dlqItems.length, reasonBreakdown: breakdown },
        results,
      });
    });

    return { runId };
  }
}
