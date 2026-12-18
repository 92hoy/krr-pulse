/**
 * Client for the Worker's AI Architecture Advisor endpoints (/api/ai/*).
 * Same origin as the SPA, so no CORS or API keys are involved here.
 */

import type { BenchmarkFact } from '../../../shared/benchmarkFacts.ts';

export const AI_DAILY_LIMIT = 15;

export type LossTolerance = 'none' | 'low' | 'tolerable';
export type OpsOverhead = 'minimal' | 'moderate' | 'dedicated';
export type BrokerName = 'Apache Kafka' | 'Redis Streams' | 'RabbitMQ';

export interface RecommendInput {
  expectedTps: number;
  strictOrdering: boolean;
  messageLossTolerance: LossTolerance;
  opsOverhead: OpsOverhead;
}

export interface Recommendation {
  recommendedBroker: BrokerName;
  confidenceScore: number;
  summary: string;
  reasons: string[];
  tradeOffs: string[];
  /** Benchmark facts the model cited; the numbers come from the server's table. */
  evidence: { factId: string; claim: string; fact: BenchmarkFact }[];
  suggestedConfig: { key: string; value: string; note?: string }[];
}

/** Server-side check that every number + unit in the answer exists in the data the model saw. */
export interface Grounding {
  status: 'verified' | 'flagged';
  checkedClaims: number;
  citedFacts: number;
  /** Diagnose only: distinct input values that could be cited. */
  totalInputs?: number;
  ungrounded: { text: string; field: string }[];
}

/** Per-request observability returned by the Worker. */
export interface Telemetry {
  requestId: string;
  endpoint: 'recommend' | 'diagnose' | 'consult';
  model: string | null;
  cache: 'HIT' | 'MISS';
  latencyMs: number;
  llmMs: number | null;
  ttftMs: number | null;
  tokens: { input: number; output: number; thinking: number; total: number } | null;
  attempts: { model: string; outcome: 'ok' | 'error' | 'ungrounded'; ms: number; status?: number }[];
  fallbackUsed: boolean;
}

export interface RecommendResult {
  recommendation: Recommendation;
  model: string;
  cached: boolean;
  grounding?: Grounding;
  telemetry?: Telemetry;
}

export interface ConsultMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface EstimatedWorkload extends RecommendInput {
  assumptions: string;
}

export interface ConsultResult {
  status: 'off_topic' | 'need_info' | 'recommend';
  reply: string;
  blockedByGuard?: boolean;
  guardReason?: 'too_short' | 'injection' | 'obvious_off_topic';
  followUpQuestions?: string[];
  quickReplies?: string[];
  estimatedWorkload?: EstimatedWorkload;
  recommendation?: Recommendation;
  grounding?: Grounding;
  model: string | null;
  cached: boolean;
  telemetry?: Telemetry;
}

export interface BrokerMetric {
  throughputTps: number;
  p99LatencyMs: number;
  payloadBytes: number;
}

export interface DiagnoseInput {
  kafka: BrokerMetric;
  redisStreams: BrokerMetric;
  rabbitmq: BrokerMetric;
  source?: string;
}

/** What the status badges show; filled from response headers + JSON/SSE metadata. */
export interface AiMeta {
  cached: boolean | null;
  model: string | null;
  remaining: number | null;
  limit: number;
}

export class AiRequestError extends Error {
  readonly status: number;
  readonly remaining: number | null;
  constructor(message: string, status: number, remaining: number | null) {
    super(message);
    this.status = status;
    this.remaining = remaining;
  }
}

function remainingFrom(res: Response): number | null {
  const raw = res.headers.get('X-RateLimit-Remaining');
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

function limitFrom(res: Response): number {
  const n = Number.parseInt(res.headers.get('X-RateLimit-Limit') ?? '', 10);
  return Number.isFinite(n) ? n : AI_DAILY_LIMIT;
}

async function errorFrom(res: Response): Promise<AiRequestError> {
  let message = `요청에 실패했습니다 (HTTP ${res.status}).`;
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    if (body.message) message = body.message;
    else if (body.error) message = body.error;
  } catch {
    // keep the generic message
  }
  if (res.status === 404 || res.status === 405) {
    message = 'AI API를 찾을 수 없습니다. Cloudflare Worker로 배포된 환경(또는 `wrangler dev`)에서 실행해 주세요.';
  }
  return new AiRequestError(message, res.status, remainingFrom(res));
}

export async function fetchQuota(signal?: AbortSignal): Promise<AiMeta | null> {
  try {
    const res = await fetch('/api/ai/quota', { signal, headers: { Accept: 'application/json' } });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    return { cached: null, model: null, remaining: remainingFrom(res), limit: limitFrom(res) };
  } catch {
    return null;
  }
}

export async function requestRecommendation(
  input: RecommendInput,
  signal?: AbortSignal,
): Promise<{ result: RecommendResult; meta: AiMeta }> {
  const res = await fetch('/api/ai/recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok) throw await errorFrom(res);
  const result = (await res.json()) as RecommendResult;
  return {
    result,
    meta: {
      cached: result.cached ?? res.headers.get('X-AI-Cache') === 'HIT',
      model: result.model ?? res.headers.get('X-AI-Model'),
      remaining: remainingFrom(res),
      limit: limitFrom(res),
    },
  };
}

export async function requestConsultation(
  messages: ConsultMessage[],
  opts?: { forceRecommend?: boolean; signal?: AbortSignal },
): Promise<{ result: ConsultResult; meta: AiMeta }> {
  const res = await fetch('/api/ai/consult', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      messages,
      ...(opts?.forceRecommend ? { forceRecommend: true } : {}),
    }),
    signal: opts?.signal,
  });
  if (!res.ok) throw await errorFrom(res);
  const result = (await res.json()) as ConsultResult;
  return {
    result,
    meta: {
      cached: result.cached ?? res.headers.get('X-AI-Cache') === 'HIT',
      model: result.model ?? res.headers.get('X-AI-Model'),
      remaining: remainingFrom(res),
      limit: limitFrom(res),
    },
  };
}

export interface DiagnoseHandlers {
  onMeta(meta: AiMeta): void;
  onDelta(text: string): void;
  onGrounding?(g: Grounding): void;
  onDone?(t: Telemetry | null): void;
}

/** POSTs the metrics and reads the `text/event-stream` body chunk by chunk. */
export async function streamDiagnosis(input: DiagnoseInput, handlers: DiagnoseHandlers, signal?: AbortSignal): Promise<void> {
  const res = await fetch('/api/ai/diagnose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok) throw await errorFrom(res);
  if (!res.body || !(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    throw new AiRequestError('스트리밍 응답이 아닙니다. Worker 배포 환경에서 실행해 주세요.', res.status, remainingFrom(res));
  }

  handlers.onMeta({
    cached: res.headers.get('X-AI-Cache') === 'HIT',
    model: res.headers.get('X-AI-Model'),
    remaining: remainingFrom(res),
    limit: limitFrom(res),
  });

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value.replace(/\r\n/g, '\n');
    let sep = buffer.indexOf('\n\n');
    while (sep !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      sep = buffer.indexOf('\n\n');

      let event = 'message';
      const dataLines: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length === 0) continue;
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (event === 'delta' && typeof data.text === 'string') handlers.onDelta(data.text);
      else if (event === 'grounding') handlers.onGrounding?.(data as unknown as Grounding);
      else if (event === 'done') handlers.onDone?.((data.telemetry ?? null) as Telemetry | null);
      else if (event === 'meta') {
        handlers.onMeta({
          cached: Boolean(data.cached),
          model: typeof data.model === 'string' ? data.model : null,
          remaining: typeof data.remaining === 'number' ? data.remaining : null,
          limit: typeof data.limit === 'number' ? data.limit : AI_DAILY_LIMIT,
        });
      } else if (event === 'error') {
        throw new AiRequestError(typeof data.message === 'string' ? data.message : '스트리밍 중 오류가 발생했습니다.', 502, null);
      }
    }
  }
}
