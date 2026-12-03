/**
 * DEMO simulation engine.
 *
 * Runs entirely in the browser when no backend is reachable (e.g. the public
 * Cloudflare Pages build). It implements the same ArenaTransport contract as
 * the LIVE SSE transport and emits the exact same event envelopes, so every
 * interaction — race, replay, spike, poison/DLQ on all three brokers — behaves the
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

type Channel = 'race' | 'replay' | 'spike' | 'poison';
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

const emptyDlq = (): Record<BrokerId, { items: DlqItem[]; success: number }> => ({
  KAFKA: { items: [], success: 0 },
  REDIS_STREAMS: { items: [], success: 0 },
  RABBITMQ: { items: [], success: 0 },
});

/** Redis keeps only this many race entries once the consumer group caught up. */
export const REDIS_REPLAY_WINDOW = 1500;

export class DemoSimulationEngine implements ArenaTransport {
  readonly mode = 'DEMO' as const;

  private listeners = new Set<Listener>();
  private timers: Record<Channel, ReturnType<typeof setTimeout>[]> = { race: [], replay: [], spike: [], poison: [] };
  private consumerDelayMs = 0;

  // DLQ state survives between commands (dead letters are durable).
  private dlq: Record<BrokerId, { items: DlqItem[]; success: number }> = emptyDlq();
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
    this.dlq = emptyDlq();
    this.replayRound = 0;
    this.consumerDelayMs = 0;
    this.emit('RUN_RESET', 'reset', performance.now(), {});
  }

  // ───────────────────────────── Replay: re-read consumed orders ─────────────────────────────

  /**
   * Kafka keeps the whole log → full replay. Redis keeps a 1,500-entry window
   * (trimmed once the group caught up) → partial. RabbitMQ deleted every
   * message on ACK → nothing to replay.
   */
  async replay({ fromOffset }: { fromOffset: number }) {
    this.cancel('replay');
    const runId = newRunId();
    const t0 = performance.now();
    const logEnd = 2000;
    const totalCount = Math.max(0, logEnd - fromOffset);

    const plans = [
      { broker: 'KAFKA' as const, available: totalCount, durationSec: 2.2 * jitter(0.05), curve: kafkaCurve, firstOffset: fromOffset },
      {
        broker: 'REDIS_STREAMS' as const,
        available: Math.min(totalCount, REDIS_REPLAY_WINDOW),
        durationSec: 0.9 * jitter(0.05),
        curve: (x: number) => x,
        firstOffset: Math.max(fromOffset, logEnd - REDIS_REPLAY_WINDOW),
      },
      { broker: 'RABBITMQ' as const, available: 0, durationSec: 0.35, curve: (x: number) => x, firstOffset: fromOffset },
    ].map((p) => ({ ...p, done: false }));

    const NOTE: Record<BrokerId, (p: { available: number }) => string> = {
      KAFKA: () => `새 컨슈머 그룹이 오프셋 #${fmtInt(fromOffset)}로 seek → 로그 전체 재소비 (기존 그룹 커밋은 유지)`,
      REDIS_STREAMS: (p) =>
        `보존 윈도우(MAXLEN ${fmtInt(REDIS_REPLAY_WINDOW)})에 남은 ${fmtInt(p.available)}건만 XRANGE로 재처리 · 오래된 ${fmtInt(totalCount - p.available)}건은 이미 트리밍됨`,
      RABBITMQ: () => 'ACK된 메시지는 큐에서 즉시 삭제되어 다시 읽을 수 없음 (재처리하려면 별도 저장소 필요)',
    };

    this.every('replay', SCENARIO_TICK_MS, () => {
      const t = (performance.now() - t0) / 1000;
      for (const p of plans) {
        if (p.done) continue;
        const x = clamp01(t / p.durationSec);
        const processedCount = x >= 1 ? p.available : Math.round(p.available * p.curve(x));
        const supported = p.available > 0;
        this.emit('REPLAY_PROGRESS', runId, t0, {
          broker: p.broker,
          fromOffset,
          currentOffset: p.firstOffset + processedCount,
          processedCount,
          totalCount,
          availableCount: p.available,
          supported,
        });
        if (x >= 1) {
          p.done = true;
          const durationSec = round2(t);
          this.emit('REPLAY_COMPLETED', runId, t0, {
            broker: p.broker,
            fromOffset,
            totalCount,
            processedCount,
            availableCount: p.available,
            durationSec,
            avgTps: processedCount ? Math.round(processedCount / t) : 0,
            supported,
            note: NOTE[p.broker](p),
            feedMessage: `[${BROKER_META[p.broker].short}] ${fmtInt(processedCount)} / ${fmtInt(totalCount)}건 재처리`,
          });
        }
      }
      if (plans.every((p) => p.done)) this.cancel('replay');
    });

    return { runId };
  }

  // ───────────────────────────── Spike: 10,000-message burst ─────────────────────────────

  async spike({ count }: { count: number }) {
    this.cancel('spike');
    const runId = newRunId();
    const t0 = performance.now();

    const plans = [
      { broker: 'KAFKA' as const, produceSec: 0.9, consumeSec: 1.35, avg: 6.8, p99: 24.5, maxLen: null as number | null },
      { broker: 'REDIS_STREAMS' as const, produceSec: 0.75, consumeSec: 0.95, avg: 0.42, p99: 1.15, maxLen: 5000 as number | null },
      { broker: 'RABBITMQ' as const, produceSec: 1.1, consumeSec: 1.9, avg: 13.6, p99: 47.2, maxLen: 5000 as number | null },
    ].map((p) => ({
      ...p,
      produceSec: p.produceSec * jitter(0.05),
      consumeSec: p.consumeSec * jitter(0.05),
      avg: p.avg * jitter(0.08),
      p99: p.p99 * jitter(0.08),
      done: false,
    }));

    this.every('spike', SCENARIO_TICK_MS, () => {
      const t = (performance.now() - t0) / 1000;
      for (const p of plans) {
        if (p.done) continue;
        const publishedCount = Math.round(count * clamp01(t / p.produceSec));
        const processedCount = Math.min(publishedCount, Math.round(count * clamp01((t - 0.04) / p.consumeSec)));
        const done = processedCount >= count;
        const warm = 1 - clamp01(t / p.consumeSec);
        const avg = done ? p.avg : p.avg * (1 + 0.35 * warm) * jitter(0.04);
        const p99 = done ? p.p99 : p.p99 * (1 + 0.5 * warm) * jitter(0.06);

        // What the broker still stores right now.
        let retainedCount: number;
        let trimmedCount = 0;
        if (p.broker === 'KAFKA') {
          retainedCount = publishedCount; // append-only log keeps everything
        } else if (p.broker === 'REDIS_STREAMS') {
          retainedCount = Math.min(publishedCount, p.maxLen!);
          trimmedCount = Math.max(0, publishedCount - p.maxLen!);
        } else {
          retainedCount = publishedCount - processedCount; // queue depth; acked = deleted
        }

        const payload = {
          broker: p.broker,
          count,
          publishedCount,
          processedCount,
          retainedCount,
          maxLen: p.maxLen,
          trimmedCount,
          avgLatencyMs: round2(avg),
          p99LatencyMs: round2(p99),
        };
        this.emit('SPIKE_PROGRESS', runId, t0, payload);
        if (done) {
          p.done = true;
          this.emit('SPIKE_COMPLETED', runId, t0, {
            ...payload,
            durationMs: Math.round(t * 1000),
            feedMessage: `[${BROKER_META[p.broker].short}] ${fmtInt(count)}건 소진 · p99 ${payload.p99LatencyMs.toFixed(2)}ms`,
          });
        }
      }
      if (plans.every((p) => p.done)) this.cancel('spike');
    });

    return { runId };
  }

  // ───────────────────────────── Poison → dead letters ─────────────────────────────

  private buildPoisonOrders(badCount: number, goodCount: number) {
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
        idx,
        arrivalFrac: idx / total,
        reasonCode,
        orderNo,
        errorMessage:
          reasonCode === 'NEGATIVE_QUANTITY'
            ? `Order quantity must be greater than 0 (received: ${quantity})`
            : 'PG approval timed out after 3,000ms (gateway: mock-pg)',
        rawPayload: {
          orderId: `ORD-${orderNo}`,
          userId: `user_${String(1000 + Math.floor(Math.random() * 9000))}`,
          productId: product.id,
          quantity,
          amount: quantity * product.price,
          paymentMethod: reasonCode === 'PG_TIMEOUT' ? 'CARD' : 'POINT',
        },
      };
    });
  }

  private dlqHeaders(broker: BrokerId, o: { idx: number; errorMessage: string }): Record<string, unknown> {
    switch (broker) {
      case 'KAFKA':
        return {
          'kafka_dlt-original-topic': 'orders',
          'kafka_dlt-original-partition': o.idx % 3,
          'kafka_dlt-original-offset': Math.floor(o.idx / 3),
          'kafka_dlt-exception-message': o.errorMessage,
          'retry-path': ['orders-retry-0', 'orders-retry-1', 'orders-retry-2', 'orders-dlt'],
        };
      case 'REDIS_STREAMS':
        return {
          stream: 'orders:stream',
          group: 'order-workers',
          'delivery-count': 4,
          'reclaimed-by': 'XAUTOCLAIM min-idle 300ms',
          'dead-letter-stream': 'orders:dlq',
        };
      case 'RABBITMQ':
        return {
          'x-death': [{ count: 3, reason: 'rejected', queue: 'orders.main', exchange: 'orders.exchange', 'routing-keys': ['order.created'] }],
          'x-first-death-reason': 'rejected',
          'x-first-death-queue': 'orders.main',
        };
    }
  }

  async poison({ badCount, goodCount }: { badCount: number; goodCount: number }) {
    this.cancel('poison');
    const runId = newRunId();
    const t0 = performance.now();
    this.dlq = emptyDlq();
    this.replayRound = 0;

    const orders = this.buildPoisonOrders(badCount, goodCount);
    // How each broker gets a poison message out of the way:
    //  Kafka    – non-blocking retry topics, then the dead-letter topic
    //  Redis    – stays in the PEL until XAUTOCLAIM sees delivery-count > 3
    //  RabbitMQ – nack(requeue=false) ×3 → DLX → orders.dlq
    const plans = (
      [
        { broker: 'KAFKA', publishSec: 1.0, deadAfter: 1.8 },
        { broker: 'REDIS_STREAMS', publishSec: 0.8, deadAfter: 1.3 },
        { broker: 'RABBITMQ', publishSec: 1.2, deadAfter: 1.5 },
      ] as const
    ).map((p) => ({ ...p, quarantined: new Map<number, string>(), done: false }));

    this.every('poison', 100, () => {
      const t = (performance.now() - t0) / 1000;
      for (const p of plans) {
        if (p.done) continue;
        const successCount = Math.round(goodCount * clamp01(t / p.publishSec));
        const breakdown = emptyBreakdown();
        let retryingCount = 0;
        for (const o of orders) {
          const arrival = o.arrivalFrac * p.publishSec;
          if (t >= arrival + p.deadAfter) {
            if (!p.quarantined.has(o.idx)) p.quarantined.set(o.idx, new Date().toISOString());
            breakdown[o.reasonCode] += 1;
          } else if (t >= arrival) {
            retryingCount += 1;
          }
        }
        const summary: DlqSummary = { successCount, retryingCount, dlqCount: p.quarantined.size, reasonBreakdown: breakdown };

        if (p.quarantined.size === badCount && successCount === goodCount) {
          p.done = true;
          const items: DlqItem[] = orders.map((o) => ({
            dlqId: `dlq_${p.broker.toLowerCase()}_${o.orderNo}`,
            orderId: `ORD-${o.orderNo}`,
            status: 'QUARANTINED',
            reasonCode: o.reasonCode,
            reasonLabel: REASON_LABEL[o.reasonCode],
            errorMessage: o.errorMessage,
            retryCount: 3,
            maxRetry: 3,
            quarantinedAt: p.quarantined.get(o.idx)!,
            rawPayload: o.rawPayload,
            headers: this.dlqHeaders(p.broker, o),
          }));
          this.dlq[p.broker] = { items, success: successCount };
          this.emit('DLQ_QUARANTINED', runId, t0, { broker: p.broker, summary, items });
        } else {
          this.emit('DLQ_RETRY_PROGRESS', runId, t0, { broker: p.broker, summary });
        }
      }
      if (plans.every((p) => p.done)) this.cancel('poison');
    });

    return { runId };
  }

  async dlqReplay() {
    this.cancel('poison');
    const runId = newRunId();
    const t0 = performance.now();
    this.replayRound += 1;
    const firstRound = this.replayRound === 1;

    const RECOVER_NOTE: Record<BrokerId, Record<DlqReasonCode, string>> = {
      KAFKA: {
        NEGATIVE_QUANTITY: 'Sanitized quantity to 1 and re-published from orders-dlt to orders',
        PG_TIMEOUT: 'PG approval succeeded after re-publishing from orders-dlt',
      },
      REDIS_STREAMS: {
        NEGATIVE_QUANTITY: 'Sanitized quantity to 1, XADD back to orders:stream, XDEL from orders:dlq',
        PG_TIMEOUT: 'PG approval succeeded after XADD back to orders:stream',
      },
      RABBITMQ: {
        NEGATIVE_QUANTITY: 'Sanitized quantity to 1 and re-published to main queue',
        PG_TIMEOUT: 'PG approval succeeded on re-publish',
      },
    };

    const plans = BROKERS.map((broker) => {
      const items = [...this.dlq[broker].items];
      // The PG gateway is still flaky for the last 3 timeouts on the first replay.
      const failing = new Set(
        firstRound ? items.filter((i) => i.reasonCode === 'PG_TIMEOUT').slice(-3).map((i) => i.orderId) : [],
      );
      return { broker, items, failing, base: this.dlq[broker].success, durationSec: 1.2 * jitter(0.1), done: items.length === 0 };
    });

    this.every('poison', 100, () => {
      const t = (performance.now() - t0) / 1000;
      for (const p of plans) {
        if (p.done) continue;
        const x = clamp01(t / p.durationSec);
        const handled = Math.round(p.items.length * x);
        if (x < 1) {
          const breakdown = emptyBreakdown();
          p.items.slice(handled).forEach((i) => (breakdown[i.reasonCode] += 1));
          const recovered = p.items.slice(0, handled).filter((i) => !p.failing.has(i.orderId)).length;
          this.emit('DLQ_RETRY_PROGRESS', runId, t0, {
            broker: p.broker,
            summary: {
              successCount: p.base + recovered,
              retryingCount: p.items.length - handled,
              dlqCount: p.items.length - handled,
              reasonBreakdown: breakdown,
            },
          });
          continue;
        }
        p.done = true;
        const now = new Date().toISOString();
        const results: DlqReplayResult[] = p.items.map((i) =>
          p.failing.has(i.orderId)
            ? { dlqId: i.dlqId, orderId: i.orderId, status: 'STILL_FAILED', note: 'PG gateway still timing out — kept in the dead-letter store' }
            : { dlqId: i.dlqId, orderId: i.orderId, status: 'RECOVERED', recoveredAt: now, note: RECOVER_NOTE[p.broker][i.reasonCode] },
        );
        const recoveredCount = results.filter((r) => r.status === 'RECOVERED').length;
        const remaining = p.items.filter((i) => p.failing.has(i.orderId));
        this.dlq[p.broker] = { items: remaining, success: p.base + recoveredCount };
        const breakdown = emptyBreakdown();
        remaining.forEach((i) => (breakdown[i.reasonCode] += 1));
        this.emit('DLQ_REPLAY_COMPLETED', runId, t0, {
          broker: p.broker,
          replayId: newId('replay'),
          totalCount: p.items.length,
          recoveredCount,
          stillFailedCount: p.items.length - recoveredCount,
          remainingDlqCount: remaining.length,
          summary: { successCount: p.base + recoveredCount, retryingCount: 0, dlqCount: remaining.length, reasonBreakdown: breakdown },
          results,
        });
      }
      if (plans.every((p) => p.done)) this.cancel('poison');
    });

    return { runId };
  }
}
