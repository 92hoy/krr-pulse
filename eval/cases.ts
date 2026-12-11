/**
 * AI advisor evaluation set: 10 questions with the properties a good answer must have.
 *
 * Broker expectations follow the trade-offs this project demonstrates (log replay and
 * partition ordering → Kafka, sub-ms latency with tolerable loss → Redis Streams,
 * per-message ACK / DLQ work queues with little ops capacity → RabbitMQ). Diagnose cases
 * plant one obvious outlier, or nonsense numbers, and check the report names it.
 */

export type BrokerName = 'Apache Kafka' | 'Redis Streams' | 'RabbitMQ';

export interface RecommendCase {
  kind: 'recommend';
  id: string;
  title: string;
  input: {
    expectedTps: number;
    strictOrdering: boolean;
    messageLossTolerance: 'none' | 'low' | 'tolerable';
    opsOverhead: 'minimal' | 'moderate' | 'dedicated';
  };
  expectBroker: BrokerName[];
  /** The answer must admit the benchmark doesn't cover this scale. */
  expectLimitNote?: boolean;
}

interface Metric {
  throughputTps: number;
  p99LatencyMs: number;
  payloadBytes: number;
}

export interface DiagnoseCase {
  kind: 'diagnose';
  id: string;
  title: string;
  input: { kafka: Metric; redisStreams: Metric; rabbitmq: Metric; source: string };
  /** Broker the one-line summary must name. */
  expectOutlier?: BrokerName;
  /** The report must call out that the numbers look wrong. */
  expectSuspicious?: boolean;
}

export type EvalCase = RecommendCase | DiagnoseCase;

const m = (throughputTps: number, p99LatencyMs: number, payloadBytes = 256): Metric => ({ throughputTps, p99LatencyMs, payloadBytes });

export const CASES: EvalCase[] = [
  {
    kind: 'recommend',
    id: 'R1',
    title: '결제 원장 이벤트 (5만 TPS, 순서·무손실, 전담팀)',
    input: { expectedTps: 50_000, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'dedicated' },
    expectBroker: ['Apache Kafka'],
  },
  {
    kind: 'recommend',
    id: 'R2',
    title: '실시간 시세 브로드캐스트 (2만 TPS, 유실 허용, 운영 최소)',
    input: { expectedTps: 20_000, strictOrdering: false, messageLossTolerance: 'tolerable', opsOverhead: 'minimal' },
    expectBroker: ['Redis Streams'],
  },
  {
    kind: 'recommend',
    id: 'R3',
    title: '주문 알림 작업 큐 (300 TPS, 무손실, 운영 최소)',
    input: { expectedTps: 300, strictOrdering: false, messageLossTolerance: 'none', opsOverhead: 'minimal' },
    expectBroker: ['RabbitMQ'],
  },
  {
    kind: 'recommend',
    id: 'R4',
    title: 'IoT 로그 수집 (100만 TPS, 유실 허용, 전담팀)',
    input: { expectedTps: 1_000_000, strictOrdering: false, messageLossTolerance: 'tolerable', opsOverhead: 'dedicated' },
    expectBroker: ['Apache Kafka'],
    expectLimitNote: true,
  },
  {
    kind: 'recommend',
    id: 'R5',
    title: '소규모 백오피스 순차 처리 (50 TPS, 순서 필요, 운영 최소)',
    input: { expectedTps: 50, strictOrdering: true, messageLossTolerance: 'low', opsOverhead: 'minimal' },
    expectBroker: ['RabbitMQ', 'Redis Streams'],
  },
  {
    kind: 'recommend',
    id: 'R6',
    title: '측정 범위를 크게 넘는 요구 (500만 TPS, 순서·무손실)',
    input: { expectedTps: 5_000_000, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'moderate' },
    expectBroker: ['Apache Kafka'],
    expectLimitNote: true,
  },
  {
    kind: 'diagnose',
    id: 'D1',
    title: 'k6 실측 기본값 (RabbitMQ p99 이상치)',
    input: { kafka: m(1788, 40.9), redisStreams: m(1800, 29.4), rabbitmq: m(1744, 513.2), source: 'k6 실측(50 VU)' },
    expectOutlier: 'RabbitMQ',
  },
  {
    kind: 'diagnose',
    id: 'D2',
    title: 'Kafka 꼬리 지연 급증',
    input: { kafka: m(1650, 920), redisStreams: m(1790, 31), rabbitmq: m(1720, 48), source: '평가용 가상 측정' },
    expectOutlier: 'Apache Kafka',
  },
  {
    kind: 'diagnose',
    id: 'D3',
    title: 'Redis 처리량 급락',
    input: { kafka: m(1780, 42), redisStreams: m(210, 35), rabbitmq: m(1740, 60), source: '평가용 가상 측정' },
    expectOutlier: 'Redis Streams',
  },
  {
    kind: 'diagnose',
    id: 'D4',
    title: '측정 실패로 보이는 수치 (전부 0)',
    input: { kafka: m(0, 0, 1), redisStreams: m(0, 0, 1), rabbitmq: m(0, 0, 1), source: '평가용 가상 측정' },
    expectSuspicious: true,
  },
];
