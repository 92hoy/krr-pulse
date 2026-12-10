import { K6_BENCHMARK_ROWS } from '../content/guide';
import { BROKERS, type ArenaState, type BrokerId } from '../types/brokerArena';
import type { BrokerMetric, DiagnoseInput } from './aiClient';

/**
 * Estimated size of one order message (JSON order event: ids, sku, qty,
 * amount, timestamps). Neither the DEMO engine nor k6 records payload size,
 * so this is a default the user can edit on the advisor tab.
 */
export const DEFAULT_PAYLOAD_BYTES = 256;

export interface BenchmarkSnapshot {
  metrics: Record<BrokerId, BrokerMetric>;
  /** Where each number came from, shown on the advisor tab and sent to the model. */
  source: string;
  capturedAt: string;
}

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Captures the numbers currently shown on the "실시간 벤치마크" tab. */
export function buildBenchmarkSnapshot(state: ArenaState): BenchmarkSnapshot {
  const k6 = Object.fromEntries(K6_BENCHMARK_ROWS.map((r) => [r.broker, r])) as Record<
    BrokerId,
    (typeof K6_BENCHMARK_ROWS)[number]
  >;

  const usedRace = BROKERS.some((b) => state.lanes[b].result || state.lanes[b].currentTps > 0);
  const usedSpike = BROKERS.some((b) => state.spike.lanes[b].result || state.spike.lanes[b].progress);

  const metrics = Object.fromEntries(
    BROKERS.map((b) => {
      const lane = state.lanes[b];
      const spike = state.spike.lanes[b].result ?? state.spike.lanes[b].progress;
      const throughputTps = lane.result?.avgTps ?? (lane.currentTps > 0 ? lane.currentTps : k6[b].avgTps);
      // p99 comes from the spike run; without one, fall back to the k6 measured p95 (closest stored tail latency).
      const p99LatencyMs = spike ? spike.p99LatencyMs : k6[b].p95Ms;
      return [b, { throughputTps: Math.round(throughputTps), p99LatencyMs: round(p99LatencyMs, 2), payloadBytes: DEFAULT_PAYLOAD_BYTES }];
    }),
  ) as Record<BrokerId, BrokerMetric>;

  const mode = state.mode === 'LIVE' ? 'LIVE 백엔드' : 'DEMO 시뮬레이션';
  const tpsSource = usedRace ? `${mode} 레이스 ${state.totalCount.toLocaleString('ko-KR')}건${state.consumerDelayMs ? ` (컨슈머 지연 ${state.consumerDelayMs}ms)` : ''}` : 'k6 실측(50 VU)';
  const latSource = usedSpike ? `${mode} 스파이크 p99` : 'k6 실측 p95(스파이크 미실행)';
  return {
    metrics,
    source: `처리량: ${tpsSource} · 지연: ${latSource} · Payload: 추정 ${DEFAULT_PAYLOAD_BYTES}B`,
    capturedAt: new Date().toISOString(),
  };
}

export function snapshotToDiagnoseInput(s: BenchmarkSnapshot): DiagnoseInput {
  return {
    kafka: s.metrics.KAFKA,
    redisStreams: s.metrics.REDIS_STREAMS,
    rabbitmq: s.metrics.RABBITMQ,
    source: s.source.slice(0, 200),
  };
}
