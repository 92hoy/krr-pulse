/**
 * Measured benchmark facts the AI advisor is allowed to cite.
 *
 * Every number here comes from load-test/RESULTS.md (k6 + built-in race runs,
 * 2026-12-03, 4 vCPU Linux container, local Docker brokers). The Worker hands
 * this table to Gemini with stable ids, the model cites ids, and the server
 * fills in the values itself — so a number shown as "evidence" can never be
 * one the model made up. The same table also drives the grounding check that
 * flags numeric claims in free text which match none of these values.
 *
 * Shared by worker/ (prompting + verification) and frontend/ (tooltips).
 */

export type FactBroker = 'Apache Kafka' | 'Redis Streams' | 'RabbitMQ' | 'all';

export interface BenchmarkFact {
  id: string;
  broker: FactBroker;
  /** Short Korean label, e.g. "k6 50VU E2E p95 지연". */
  label: string;
  value: number;
  unit: 'TPS' | 'ms' | '초' | '건' | '개';
  /** Where it was measured, shown next to the number. */
  source: string;
}

const K6 = 'k6 50 VU · 주문 2,000건 · HTTP 인입';
const K6_DELAY = 'k6 50 VU · 컨슈머 +50ms 지연';
const RACE = '내장 레이스 3회 중앙값 · 지연 없음';
const DESIGN = 'KRR Pulse 시연 설정';

export const BENCHMARK_FACTS: readonly BenchmarkFact[] = [
  // k6, 50 VUs, no consumer delay
  { id: 'k6.kafka.tps', broker: 'Apache Kafka', label: '평균 처리량', value: 1788, unit: 'TPS', source: K6 },
  { id: 'k6.redis.tps', broker: 'Redis Streams', label: '평균 처리량', value: 1800, unit: 'TPS', source: K6 },
  { id: 'k6.rabbit.tps', broker: 'RabbitMQ', label: '평균 처리량', value: 1744, unit: 'TPS', source: K6 },
  { id: 'k6.kafka.p95', broker: 'Apache Kafka', label: 'E2E p95 지연', value: 40.9, unit: 'ms', source: K6 },
  { id: 'k6.redis.p95', broker: 'Redis Streams', label: 'E2E p95 지연', value: 29.4, unit: 'ms', source: K6 },
  { id: 'k6.rabbit.p95', broker: 'RabbitMQ', label: 'E2E p95 지연', value: 513.2, unit: 'ms', source: K6 },
  { id: 'k6.kafka.finish', broker: 'Apache Kafka', label: '2,000건 완주 시간', value: 1.12, unit: '초', source: K6 },
  { id: 'k6.redis.finish', broker: 'Redis Streams', label: '2,000건 완주 시간', value: 1.11, unit: '초', source: K6 },
  { id: 'k6.rabbit.finish', broker: 'RabbitMQ', label: '2,000건 완주 시간', value: 1.15, unit: '초', source: K6 },
  // k6, +50ms consumer delay
  { id: 'k6d.kafka.finish', broker: 'Apache Kafka', label: '완주 시간(+50ms)', value: 3.46, unit: '초', source: K6_DELAY },
  { id: 'k6d.redis.finish', broker: 'Redis Streams', label: '완주 시간(+50ms)', value: 3.35, unit: '초', source: K6_DELAY },
  { id: 'k6d.rabbit.finish', broker: 'RabbitMQ', label: '완주 시간(+50ms)', value: 3.73, unit: '초', source: K6_DELAY },
  { id: 'k6d.kafka.p95', broker: 'Apache Kafka', label: 'E2E p95 지연(+50ms)', value: 2555.9, unit: 'ms', source: K6_DELAY },
  { id: 'k6d.redis.p95', broker: 'Redis Streams', label: 'E2E p95 지연(+50ms)', value: 2380.7, unit: 'ms', source: K6_DELAY },
  { id: 'k6d.rabbit.p95', broker: 'RabbitMQ', label: 'E2E p95 지연(+50ms)', value: 2784.1, unit: 'ms', source: K6_DELAY },
  // Built-in race (backend worker pools), median of 3 runs, no delay
  { id: 'race.kafka.tps', broker: 'Apache Kafka', label: '내장 레이스 처리량', value: 51958, unit: 'TPS', source: RACE },
  { id: 'race.redis.tps', broker: 'Redis Streams', label: '내장 레이스 처리량', value: 34123, unit: 'TPS', source: RACE },
  { id: 'race.rabbit.tps', broker: 'RabbitMQ', label: '내장 레이스 처리량', value: 23876, unit: 'TPS', source: RACE },
  { id: 'race.kafka.p95', broker: 'Apache Kafka', label: '내장 레이스 p95 지연', value: 23.3, unit: 'ms', source: RACE },
  { id: 'race.redis.p95', broker: 'Redis Streams', label: '내장 레이스 p95 지연', value: 50.3, unit: 'ms', source: RACE },
  { id: 'race.rabbit.p95', broker: 'RabbitMQ', label: '내장 레이스 p95 지연', value: 55.7, unit: 'ms', source: RACE },
  // Experiment settings the dashboard demonstrates
  { id: 'demo.orders', broker: 'all', label: '레이스 주문 수', value: 2000, unit: '건', source: DESIGN },
  { id: 'demo.redis.replayMaxlen', broker: 'Redis Streams', label: '재처리 보존 윈도우(MAXLEN)', value: 1500, unit: '건', source: DESIGN },
  { id: 'demo.spike.burst', broker: 'all', label: '스파이크 버스트 크기', value: 10000, unit: '건', source: DESIGN },
  { id: 'demo.redis.spikeMaxlen', broker: 'Redis Streams', label: '스파이크 후 보존(MAXLEN)', value: 5000, unit: '건', source: DESIGN },
  { id: 'demo.poison', broker: 'all', label: '격리 실험 불량 메시지', value: 50, unit: '건', source: DESIGN },
  { id: 'demo.consumerDelay', broker: 'all', label: '컨슈머 지연 옵션', value: 50, unit: 'ms', source: DESIGN },
  { id: 'demo.consumers', broker: 'all', label: '브로커별 컨슈머 워커', value: 32, unit: '개', source: DESIGN },
];

export const FACT_BY_ID: ReadonlyMap<string, BenchmarkFact> = new Map(BENCHMARK_FACTS.map((f) => [f.id, f]));

/** Compact table for the prompt: one fact per line, id first so the model can cite it. */
export function factsForPrompt(): string {
  return BENCHMARK_FACTS.map(
    (f) => `- ${f.id} | ${f.broker === 'all' ? '공통' : f.broker} | ${f.label} = ${f.value.toLocaleString('en-US')}${f.unit} (${f.source})`,
  ).join('\n');
}
