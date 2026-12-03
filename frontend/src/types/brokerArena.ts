/**
 * KRR Pulse — shared event schema.
 *
 * The backend SSE stream (GET /api/events, SSE event name = eventType) and the
 * in-browser demoSimulationEngine emit exactly the same envelopes, so the UI
 * never knows (or cares) which one is feeding it.
 */

// ───────────────────────────── Primitives ─────────────────────────────

export type BrokerId = 'KAFKA' | 'REDIS_STREAMS' | 'RABBITMQ';
export const BROKERS: readonly BrokerId[] = ['KAFKA', 'REDIS_STREAMS', 'RABBITMQ'] as const;

export type BacklogLabel = 'LAG' | 'PENDING' | 'QUEUE';
export type MilestoneStage = '25%' | '50%' | '75%';
export type DlqReasonCode = 'NEGATIVE_QUANTITY' | 'PG_TIMEOUT';
export type ArenaMode = 'LIVE' | 'DEMO';

// ───────────────────────────── Envelope ─────────────────────────────

export interface ArenaEnvelope<T extends ArenaEventType, P> {
  /** Unique id, used to de-duplicate events after an SSE reconnect. */
  eventId: string;
  eventType: T;
  /** Issued per command execution; stale runs are filtered out client-side. */
  runId: string;
  /** ISO-8601 */
  timestamp: string;
  /** Milliseconds since the run started. */
  elapsedMs: number;
  payload: P;
}

// ───────────────────────────── Race ─────────────────────────────

export interface RaceStartedPayload {
  totalCount: number;
  consumerDelayMs: number;
}

export interface MilestoneInfo {
  reached: boolean;
  stage: MilestoneStage;
  message: string;
}

/** Shape shared by RACE_PROGRESS (milestone = null) and RACE_MILESTONE. */
export interface RaceSnapshotPayload {
  broker: BrokerId;
  processedCount: number;
  totalCount: number;
  progressPercent: number;
  currentTps: number;
  backlogCount: number;
  backlogLabel: BacklogLabel;
  milestone: MilestoneInfo | null;
}

export interface RaceFinishedPayload {
  broker: BrokerId;
  rank: number;
  totalCount: number;
  durationSec: number;
  avgTps: number;
  p95LatencyMs: number;
  feedMessage: string;
}

export interface ConsumerDelayChangedPayload {
  delayMs: number;
}

// ───────────────────────────── Kafka replay ─────────────────────────────

export interface KafkaReplayProgressPayload {
  fromOffset: number;
  currentOffset: number;
  processedCount: number;
  totalCount: number;
}

export interface KafkaReplayCompletedPayload {
  fromOffset: number;
  totalCount: number;
  durationSec: number;
}

// ───────────────────────────── Redis spike ─────────────────────────────

export interface RedisSpikeProgressPayload {
  count: number;
  processedCount: number;
  streamLength: number;
  maxLen: number;
  trimmedCount: number;
  avgLatencyMs: number;
  p99LatencyMs: number;
}

export interface RedisSpikeCompletedPayload {
  count: number;
  avgLatencyMs: number;
  p99LatencyMs: number;
  maxLen: number;
  streamLength: number;
  trimmedCount: number;
}

// ───────────────────────────── RabbitMQ DLQ ─────────────────────────────

export interface DlqSummary {
  successCount: number;
  retryingCount: number;
  dlqCount: number;
  reasonBreakdown: Record<DlqReasonCode, number>;
}

export interface DlqRawPayload {
  orderId: string;
  productId: string;
  quantity: number;
  amount: number;
  [key: string]: unknown;
}

export interface DlqItem {
  dlqId: string;
  orderId: string;
  status: 'QUARANTINED';
  reasonCode: DlqReasonCode;
  reasonLabel: string;
  errorMessage: string;
  retryCount: number;
  maxRetry: number;
  quarantinedAt: string;
  rawPayload: DlqRawPayload;
  /** Optional AMQP headers (e.g. x-death) — shown in the drawer when present. */
  headers?: Record<string, unknown>;
}

export interface DlqRetryProgressPayload {
  summary: DlqSummary;
}

export interface DlqQuarantinedPayload {
  broker: 'RABBITMQ';
  summary: DlqSummary;
  items: DlqItem[];
}

export interface DlqReplayResult {
  dlqId: string;
  orderId: string;
  status: 'RECOVERED' | 'STILL_FAILED';
  recoveredAt?: string;
  note: string;
}

export interface DlqReplayCompletedPayload {
  replayId: string;
  totalCount: number;
  recoveredCount: number;
  stillFailedCount: number;
  remainingDlqCount: number;
  summary: DlqSummary;
  results: DlqReplayResult[];
}

// ───────────────────────────── Union ─────────────────────────────

export interface ArenaPayloadMap {
  RACE_STARTED: RaceStartedPayload;
  RACE_PROGRESS: RaceSnapshotPayload;
  RACE_MILESTONE: RaceSnapshotPayload;
  RACE_FINISHED: RaceFinishedPayload;
  CONSUMER_DELAY_CHANGED: ConsumerDelayChangedPayload;
  KAFKA_REPLAY_PROGRESS: KafkaReplayProgressPayload;
  KAFKA_REPLAY_COMPLETED: KafkaReplayCompletedPayload;
  REDIS_SPIKE_PROGRESS: RedisSpikeProgressPayload;
  REDIS_SPIKE_COMPLETED: RedisSpikeCompletedPayload;
  DLQ_RETRY_PROGRESS: DlqRetryProgressPayload;
  DLQ_QUARANTINED: DlqQuarantinedPayload;
  DLQ_REPLAY_COMPLETED: DlqReplayCompletedPayload;
  RUN_RESET: Record<string, never>;
}

export type ArenaEventType = keyof ArenaPayloadMap;

export const ARENA_EVENT_TYPES: readonly ArenaEventType[] = [
  'RACE_STARTED',
  'RACE_PROGRESS',
  'RACE_MILESTONE',
  'RACE_FINISHED',
  'CONSUMER_DELAY_CHANGED',
  'KAFKA_REPLAY_PROGRESS',
  'KAFKA_REPLAY_COMPLETED',
  'REDIS_SPIKE_PROGRESS',
  'REDIS_SPIKE_COMPLETED',
  'DLQ_RETRY_PROGRESS',
  'DLQ_QUARANTINED',
  'DLQ_REPLAY_COMPLETED',
  'RUN_RESET',
] as const;

export type ArenaEvent = {
  [K in ArenaEventType]: ArenaEnvelope<K, ArenaPayloadMap[K]>;
}[ArenaEventType];

// ───────────────────────────── Transport ─────────────────────────────

/**
 * Commands the UI can issue. Both the LIVE transport (REST + SSE) and the
 * DEMO engine implement this, and both answer with the runId of the work
 * they started.
 */
export interface ArenaTransport {
  readonly mode: ArenaMode;
  subscribe(listener: (event: ArenaEvent) => void): () => void;
  startRace(req: { totalCount: number }): Promise<{ runId: string }>;
  setConsumerDelay(req: { delayMs: number }): Promise<void>;
  reset(): Promise<void>;
  kafkaReplay(req: { fromOffset: number }): Promise<{ runId: string }>;
  redisSpike(req: { count: number }): Promise<{ runId: string }>;
  rabbitPoison(req: { badCount: number; goodCount: number }): Promise<{ runId: string }>;
  rabbitDlqReplay(): Promise<{ runId: string }>;
  dispose(): void;
}

// ───────────────────────────── UI state ─────────────────────────────

export type RaceStatus = 'READY' | 'RUNNING' | 'FINISHED';
export type ScenarioStatus = 'IDLE' | 'RUNNING' | 'DONE';
export type ConnectionStatus = 'DETECTING' | 'LIVE' | 'RECONNECTING' | 'DEMO';

export interface LaneState {
  broker: BrokerId;
  processedCount: number;
  totalCount: number;
  progressPercent: number;
  currentTps: number;
  backlogCount: number;
  backlogLabel: BacklogLabel;
  result: RaceFinishedPayload | null;
}

export interface FeedItem {
  id: string;
  broker: BrokerId;
  elapsedMs: number;
  kind: 'MILESTONE' | 'FINISH';
  message: string;
}

export interface KafkaReplayState {
  status: ScenarioStatus;
  runId: string | null;
  fromOffset: number;
  currentOffset: number;
  processedCount: number;
  totalCount: number;
  durationSec: number | null;
}

export interface RedisSpikeState {
  status: ScenarioStatus;
  runId: string | null;
  count: number;
  processedCount: number;
  streamLength: number;
  maxLen: number;
  trimmedCount: number;
  avgLatencyMs: number;
  p99LatencyMs: number;
}

export interface RabbitDlqState {
  status: 'IDLE' | 'INJECTING' | 'QUARANTINED' | 'REPLAYING' | 'REPLAYED';
  runId: string | null;
  summary: DlqSummary;
  items: DlqItem[];
  lastReplay: DlqReplayCompletedPayload | null;
}

export interface ArenaState {
  mode: ArenaMode;
  connection: ConnectionStatus;
  notice: string | null;
  raceStatus: RaceStatus;
  raceRunId: string | null;
  elapsedMs: number;
  totalCount: number;
  consumerDelayMs: number;
  lanes: Record<BrokerId, LaneState>;
  feed: FeedItem[];
  kafka: KafkaReplayState;
  redis: RedisSpikeState;
  rabbit: RabbitDlqState;
}
