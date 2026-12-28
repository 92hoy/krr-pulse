/**
 * AI Architecture Advisor endpoints (Gemini via @google/genai).
 *
 *   POST /api/ai/recommend  → workload → one broker (JSON schema + Zod, cites benchmark facts, cached 24h)
 *   POST /api/ai/consult    → multi-turn chat → off_topic / need_info / recommend (0-token precheck + JSON schema + grounding, cached 24h)
 *   POST /api/ai/diagnose   → benchmark numbers → bottleneck report (SSE stream, grounding-checked, cached 24h)
 *   GET  /api/ai/quota      → remaining daily analyses for this client IP
 *
 * Guardrails: the recommender must cite fact ids from shared/benchmarkFacts.ts
 * (the server fills in the numbers), and every "number + unit" claim in free
 * text is checked against the data the model was given (worker/grounding.ts).
 * An answer with unverifiable numbers is regenerated once on the fallback model
 * and, if still flagged, returned with the flags shown and never cached.
 *
 * Usage limits are counted in a Durable Object (worker/aiBudget.ts); without it no Gemini call is made.
 *
 * Answers are cached in the Workers standard `caches.default` (no paid KV binding).
 * Note: `caches.default` is per data center and is a no-op on `*.workers.dev`
 * hostnames, so each lookup is backed by a small in-isolate memory map as well.
 */
import { ApiError, GoogleGenAI, ThinkingLevel, type ThinkingConfig } from '@google/genai';
import { z } from 'zod';
import {
  AI_DAILY_CALL_CAP,
  AI_DAILY_LIMIT,
  visitorNetwork,
  type AiBudgetNamespace,
  type AiBudgetStub,
  type BudgetState,
  type Reservation,
} from './aiBudget.ts';
import { BENCHMARK_FACTS, FACT_BY_ID, factsForPrompt, type BenchmarkFact } from '../shared/benchmarkFacts.ts';
import {
  extractUserAllowedNumbers,
  MAX_CONSULT_MESSAGE_CHARS,
  MAX_CONSULT_USER_TURNS,
  precheckConsultMessages,
  type ConsultMessage,
} from './consultGuard.ts';
import { buildAllowed, checkGrounding, countCitations, factNumbers, type AllowedNumber, type GroundingReport } from './grounding.ts';
import {
  addUsage,
  groundingSummary,
  logTelemetry,
  newRequestId,
  serverTiming,
  usageFrom,
  type Attempt,
  type Telemetry,
  type TokenUsage,
} from './telemetry.ts';

// ───────────────────────────── Model constants ─────────────────────────────

export const PRIMARY_MODEL = 'gemini-helium';
export const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

/**
 * The primary model thinks at HIGH unless told otherwise, which alone can take tens of seconds.
 * The fallback already defaults to its fastest level.
 */
function thinkingFor(model: string): ThinkingConfig | undefined {
  return model === PRIMARY_MODEL ? { thinkingLevel: ThinkingLevel.LOW } : undefined;
}

// ───────────────────────────── Limits ─────────────────────────────

/** Ceiling per Gemini call, thinking included. A normal answer uses about 5,000 tokens in total. */
const MAX_OUTPUT_TOKENS = 8192;
const RECOMMEND_CACHE_TTL_SECONDS = 24 * 60 * 60;
const DIAGNOSE_CACHE_TTL_SECONDS = 24 * 60 * 60;
const MAX_BODY_BYTES = 8 * 1024;
const CACHE_ORIGIN = 'https://krr-pulse-ai.internal';
/** Part of every cache key: bump when prompts or checks change so old answers aren't served. */
const PROMPT_VERSION = 'p5';
const CONSULT_PROMPT_VERSION = 'c1';

export interface AiEnv {
  GEMINI_API_KEY: string;
  AI_BUDGET?: AiBudgetNamespace;
}

export interface AiContext {
  waitUntil(promise: Promise<unknown>): void;
}

// ───────────────────────────── Schemas ─────────────────────────────

export const BROKER_NAMES = ['Apache Kafka', 'Redis Streams', 'RabbitMQ'] as const;
const FACT_IDS = BENCHMARK_FACTS.map((f) => f.id) as [string, ...string[]];

const RecommendRequestSchema = z.object({
  expectedTps: z.number().int().min(1).max(10_000_000),
  strictOrdering: z.boolean(),
  messageLossTolerance: z.enum(['none', 'low', 'tolerable']),
  opsOverhead: z.enum(['minimal', 'moderate', 'dedicated']),
});
export type RecommendRequest = z.infer<typeof RecommendRequestSchema>;

/** What the model must return. `evidence` cites fact ids; the server attaches the numbers. */
export const RecommendationSchema = z.object({
  recommendedBroker: z.enum(BROKER_NAMES),
  confidenceScore: z.number().min(0).max(100),
  summary: z.string().min(1),
  reasons: z.array(z.string().min(1)).min(1),
  tradeOffs: z.array(z.string().min(1)).min(1),
  evidence: z
    .array(z.object({ factId: z.enum(FACT_IDS), claim: z.string().min(1) }))
    .min(2, '벤치마크 근거를 2개 이상 인용해야 합니다.')
    .max(5),
  suggestedConfig: z.array(
    z.object({
      key: z.string().min(1),
      value: z.string().min(1),
      note: z.string().optional(),
    }),
  ),
});
export type ModelRecommendation = z.infer<typeof RecommendationSchema>;

export interface CitedEvidence {
  factId: string;
  claim: string;
  fact: BenchmarkFact;
}

export type Recommendation = Omit<ModelRecommendation, 'evidence'> & { evidence: CitedEvidence[] };

/** JSON Schema handed to Gemini via `responseJsonSchema` (mirrors the Zod schema). */
const RECOMMENDATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    recommendedBroker: { type: 'string', enum: [...BROKER_NAMES] },
    confidenceScore: { type: 'number', minimum: 0, maximum: 100, description: '0-100 confidence' },
    summary: { type: 'string', description: 'One or two sentence verdict in Korean' },
    reasons: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 5 },
    tradeOffs: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 },
    evidence: {
      type: 'array',
      minItems: 2,
      maxItems: 4,
      description: 'Benchmark facts that support the verdict. Cite ids from the fact table only.',
      items: {
        type: 'object',
        properties: {
          factId: { type: 'string', enum: FACT_IDS },
          claim: { type: 'string', description: 'What this fact shows for this workload, in Korean (one sentence)' },
        },
        required: ['factId', 'claim'],
      },
    },
    suggestedConfig: {
      type: 'array',
      minItems: 2,
      maxItems: 6,
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Config key, e.g. acks or x-max-length' },
          value: { type: 'string' },
          note: { type: 'string', description: 'Why this value, in Korean' },
        },
        required: ['key', 'value'],
      },
    },
  },
  required: ['recommendedBroker', 'confidenceScore', 'summary', 'reasons', 'tradeOffs', 'evidence', 'suggestedConfig'],
} as const;

const BrokerMetricSchema = z.object({
  throughputTps: z.number().min(0).max(100_000_000),
  p99LatencyMs: z.number().min(0).max(10_000_000),
  payloadBytes: z.number().int().min(1).max(100 * 1024 * 1024),
});

const DiagnoseRequestSchema = z.object({
  kafka: BrokerMetricSchema,
  redisStreams: BrokerMetricSchema,
  rabbitmq: BrokerMetricSchema,
  source: z.string().max(200).optional(),
});
export type DiagnoseRequest = z.infer<typeof DiagnoseRequestSchema>;

const ConsultMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(MAX_CONSULT_MESSAGE_CHARS),
});

const ConsultRequestSchema = z
  .object({
    messages: z
      .array(ConsultMessageSchema)
      .min(1)
      .max(MAX_CONSULT_USER_TURNS * 2),
    forceRecommend: z.boolean().optional(),
  })
  .refine((v) => v.messages[v.messages.length - 1]?.role === 'user', {
    message: '마지막 메시지는 사용자 질문이어야 합니다.',
  })
  .refine((v) => v.messages.filter((m) => m.role === 'user').length <= MAX_CONSULT_USER_TURNS, {
    message: `한 상담은 최대 ${MAX_CONSULT_USER_TURNS}턴까지 진행할 수 있습니다. 새 상담을 시작해 주세요.`,
  });
export type ConsultRequest = z.infer<typeof ConsultRequestSchema>;

const EstimatedWorkloadSchema = z.object({
  expectedTps: z.number().int().min(1).max(10_000_000),
  strictOrdering: z.boolean(),
  messageLossTolerance: z.enum(['none', 'low', 'tolerable']),
  opsOverhead: z.enum(['minimal', 'moderate', 'dedicated']),
  assumptions: z.string().min(1),
});
export type EstimatedWorkload = z.infer<typeof EstimatedWorkloadSchema>;

const ConsultModelOutputSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('off_topic'),
    reply: z.string().min(1),
  }),
  z.object({
    status: z.literal('need_info'),
    reply: z.string().min(1),
    followUpQuestions: z.array(z.string().min(1)).min(1).max(3),
    quickReplies: z.array(z.string().min(1)).min(2).max(4),
  }),
  z.object({
    status: z.literal('recommend'),
    reply: z.string().min(1),
    estimatedWorkload: EstimatedWorkloadSchema,
    recommendation: RecommendationSchema,
  }),
]);

/** Flat JSON Schema for Gemini (avoids `oneOf` compatibility quirks). */
const CONSULT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['off_topic', 'need_info', 'recommend'],
      description: 'off_topic if unrelated to message brokers/async queues; need_info if critical workload info is missing; recommend when ready',
    },
    reply: {
      type: 'string',
      description: 'Concise Korean conversational response to the user',
    },
    followUpQuestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Required when status is need_info: 1-2 short follow-up questions in Korean',
    },
    quickReplies: {
      type: 'array',
      items: { type: 'string' },
      description: 'Required when status is need_info: 2-4 clickable Korean quick-reply options',
    },
    estimatedWorkload: {
      type: 'object',
      description: 'Required when status is recommend',
      properties: {
        expectedTps: { type: 'integer', minimum: 1, maximum: 10_000_000 },
        strictOrdering: { type: 'boolean' },
        messageLossTolerance: { type: 'string', enum: ['none', 'low', 'tolerable'] },
        opsOverhead: { type: 'string', enum: ['minimal', 'moderate', 'dedicated'] },
        assumptions: {
          type: 'string',
          description: 'One concise Korean sentence explaining how scale/users were translated into TPS and constraints',
        },
      },
      required: ['expectedTps', 'strictOrdering', 'messageLossTolerance', 'opsOverhead', 'assumptions'],
    },
    recommendation: RECOMMENDATION_JSON_SCHEMA,
  },
  required: ['status', 'reply'],
} as const;

// ───────────────────────────── Small helpers ─────────────────────────────

/** Short-lived in-isolate memory, used next to caches.default. */
const memory = new Map<string, { value: string; expiresAt: number }>();

function memoryGet(key: string): string | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return hit.value;
}

function memorySet(key: string, value: string, ttlSeconds: number) {
  if (memory.size > 500) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

function defaultCache(): Cache | null {
  return typeof caches !== 'undefined' && 'default' in caches ? (caches as unknown as { default: Cache }).default : null;
}

async function cacheGet(key: string): Promise<string | null> {
  const fromMemory = memoryGet(key);
  if (fromMemory !== null) return fromMemory;
  const cache = defaultCache();
  if (!cache) return null;
  try {
    const res = await cache.match(new Request(`${CACHE_ORIGIN}/${key}`));
    return res ? await res.text() : null;
  } catch {
    return null;
  }
}

async function cachePut(key: string, value: string, ttlSeconds: number): Promise<void> {
  memorySet(key, value, ttlSeconds);
  const cache = defaultCache();
  if (!cache) return;
  try {
    await cache.put(
      new Request(`${CACHE_ORIGIN}/${key}`),
      new Response(value, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttlSeconds}` },
      }),
    );
  } catch {
    // Cache is best effort.
  }
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable JSON: object keys sorted so `{a,b}` and `{b,a}` hash the same. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'Access-Control-Expose-Headers': 'X-RateLimit-Remaining, X-RateLimit-Limit, X-AI-Model, X-AI-Cache, X-AI-Request-Id, Server-Timing',
} as const;

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...BASE_HEADERS, ...headers },
  });
}

async function readJsonBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > MAX_BODY_BYTES) {
    return { ok: false, response: json(413, { error: 'PAYLOAD_TOO_LARGE', message: '요청 본문이 너무 큽니다.' }) };
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, response: json(413, { error: 'PAYLOAD_TOO_LARGE', message: '요청 본문이 너무 큽니다.' }) };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: json(400, { error: 'INVALID_JSON', message: 'JSON 본문을 해석할 수 없습니다.' }) };
  }
}

// ───────────────────────────── Daily limits ─────────────────────────────

function secondsUntilUtcMidnight(): number {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - now.getTime()) / 1000));
}

function budgetStub(env: AiEnv): AiBudgetStub {
  if (!env.AI_BUDGET) throw new Error('AI_BUDGET binding is missing');
  return env.AI_BUDGET.getByName('site');
}

/** Hash the visitor's network so raw addresses are never stored. */
async function visitorKey(ip: string): Promise<string> {
  return (await sha256Hex(`krr-pulse:${visitorNetwork(ip)}`)).slice(0, 32);
}

function logBudgetError(error: unknown): void {
  console.error(JSON.stringify({ event: 'ai_budget_unavailable', message: error instanceof Error ? error.message.slice(0, 200) : String(error) }));
}

/** For display only. Unreachable counters read as "nothing left". */
async function readQuota(env: AiEnv, ip: string): Promise<BudgetState> {
  try {
    return await budgetStub(env).peek(await visitorKey(ip));
  } catch (error) {
    logBudgetError(error);
    return { remaining: 0, siteRemaining: 0 };
  }
}

function quotaHeaders(q: BudgetState): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(AI_DAILY_LIMIT),
    'X-RateLimit-Remaining': String(q.remaining),
  };
}

/** Books one analysis, or returns the response that refuses it. Must succeed before any Gemini call. */
async function reserveAnalysis(env: AiEnv, ip: string): Promise<{ ok: true; quota: BudgetState } | { ok: false; response: Response }> {
  if (!env.GEMINI_API_KEY) {
    return { ok: false, response: json(503, { error: 'AI_NOT_CONFIGURED', message: 'GEMINI_API_KEY 시크릿이 설정되지 않았습니다.' }) };
  }
  let result: Reservation;
  try {
    result = await budgetStub(env).reserve(await visitorKey(ip));
  } catch (error) {
    // Fail closed: without working counters there is no spending limit, so don't call Gemini.
    logBudgetError(error);
    return {
      ok: false,
      response: json(
        503,
        { error: 'AI_BUDGET_UNAVAILABLE', message: 'AI 사용량을 확인할 수 없어 요청을 처리하지 않았습니다. 잠시 후 다시 시도해 주세요.' },
        quotaHeaders({ remaining: 0, siteRemaining: 0 }),
      ),
    };
  }
  if (result.ok) return { ok: true, quota: result };
  const site = result.reason === 'site';
  if (site) console.warn(JSON.stringify({ event: 'ai_site_cap_reached', cap: AI_DAILY_CALL_CAP }));
  return {
    ok: false,
    response: json(
      429,
      {
        error: site ? 'AI_SITE_DAILY_CAP' : 'AI_DAILY_LIMIT',
        message: site
          ? '오늘 사이트 전체의 AI 사용 한도에 도달했습니다. 내일(UTC 0시) 다시 시도해 주세요. 다른 실험은 그대로 이용할 수 있습니다.'
          : `오늘의 AI 분석 한도(${AI_DAILY_LIMIT}회)를 모두 사용했습니다. 내일(UTC 0시) 다시 시도해 주세요.`,
      },
      { ...quotaHeaders(result), 'Retry-After': String(secondsUntilUtcMidnight()) },
    ),
  };
}

/** Fallbacks and retries cost money too, so each one is booked against the site cap first. */
async function takeExtraCall(env: AiEnv): Promise<boolean> {
  try {
    return await budgetStub(env).takeCall();
  } catch (error) {
    logBudgetError(error);
    return false;
  }
}

// ───────────────────────────── Gemini helpers ─────────────────────────────

function client(env: AiEnv): GoogleGenAI {
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
}

function shouldFallback(error: unknown): boolean {
  // Any failure of the primary model (429 quota, 404 unknown model, 5xx, bad JSON…) falls back once.
  if (error instanceof ApiError) return error.status !== 400 || /model/i.test(error.message);
  return true;
}

interface RunResult<T> {
  value: T;
  model: string;
  attempts: Attempt[];
  usage: TokenUsage | null;
  llmMs: number;
}

class AttemptsError extends Error {
  readonly attempts: Attempt[];
  readonly usage: TokenUsage | null;
  constructor(cause: unknown, attempts: Attempt[], usage: TokenUsage | null) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.attempts = attempts;
    this.usage = usage;
  }
}

function isTransient(error: unknown): boolean {
  if (error instanceof ApiError) return [429, 500, 502, 503, 504].includes(error.status);
  return error instanceof Error && /abort|timeout/i.test(`${error.name} ${error.message}`);
}

interface AttemptStep {
  model: string;
  timeoutMs: number;
  backoffMs: number;
  onlyAfterTransient: boolean;
}

/**
 * Attempt plan: the primary model gets a short time budget so a slow or overloaded model can't hold
 * the request; the fallback (normally 2-4s) gets one extra try after a short backoff when the failure
 * was transient (429 / 5xx / timeout). The budget covers the call (or opening a stream), not streaming.
 */
const ATTEMPT_PLAN: readonly AttemptStep[] = [
  { model: PRIMARY_MODEL, timeoutMs: 12_000, backoffMs: 0, onlyAfterTransient: false },
  { model: FALLBACK_MODEL, timeoutMs: 15_000, backoffMs: 0, onlyAfterTransient: false },
  { model: FALLBACK_MODEL, timeoutMs: 15_000, backoffMs: 1_500, onlyAfterTransient: true },
];

/** Used while the primary model is cooling down; the second try also covers an ungrounded answer. */
const COOLDOWN_PLAN: readonly AttemptStep[] = [
  { model: FALLBACK_MODEL, timeoutMs: 15_000, backoffMs: 0, onlyAfterTransient: false },
  { model: FALLBACK_MODEL, timeoutMs: 15_000, backoffMs: 1_500, onlyAfterTransient: false },
];

/**
 * After an overload or timeout the primary model is skipped for a while, so the next visitors don't
 * wait for it again or spend two calls of the daily site cap per answer. Kept per isolate (best effort).
 */
const PRIMARY_COOLDOWN_MS = 10 * 60 * 1000;
let primaryCooldownUntil = 0;

/** Tests only: the cooldown is module state. */
export function resetPrimaryCooldown(): void {
  primaryCooldownUntil = 0;
}

/**
 * Tries the primary model, then the fallback. `problems` scores an answer (0 = accept);
 * an answer with problems (e.g. ungrounded numbers) is regenerated on the next model,
 * and the answer with the fewest problems wins if none is clean.
 */
async function runWithFallback<T>(
  env: AiEnv,
  run: (model: string, signal: AbortSignal) => Promise<{ value: T; usage: TokenUsage | null }>,
  problems: (value: T) => number = () => 0,
): Promise<RunResult<T>> {
  const attempts: Attempt[] = [];
  let usage: TokenUsage | null = null;
  let llmMs = 0;
  let best: { value: T; model: string; score: number } | null = null;
  let lastError: unknown = null;

  for (const step of Date.now() < primaryCooldownUntil ? COOLDOWN_PLAN : ATTEMPT_PLAN) {
    if (step.onlyAfterTransient && (best || !isTransient(lastError))) break;
    // The first call was booked by reserveAnalysis.
    if (attempts.length > 0 && !(await takeExtraCall(env))) break;
    if (step.backoffMs) await new Promise((r) => setTimeout(r, step.backoffMs));
    const model = step.model;
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error(`timeout after ${step.timeoutMs}ms`)), step.timeoutMs);
    try {
      const r = await run(model, ctrl.signal);
      clearTimeout(timer);
      const ms = Date.now() - t0;
      llmMs += ms;
      usage = addUsage(usage, r.usage);
      const score = problems(r.value);
      if (score === 0) {
        attempts.push({ model, outcome: 'ok', ms });
        return { value: r.value, model, attempts, usage, llmMs };
      }
      attempts.push({ model, outcome: 'ungrounded', ms });
      console.warn(JSON.stringify({ event: 'ai_regenerate', model, reason: 'ungrounded_numbers', count: score }));
      if (!best || score < best.score) best = { value: r.value, model, score };
    } catch (error) {
      clearTimeout(timer);
      const ms = Date.now() - t0;
      llmMs += ms;
      attempts.push({ model, outcome: 'error', ms, status: error instanceof ApiError ? error.status : undefined });
      lastError = error;
      if (model === PRIMARY_MODEL && isTransient(error)) primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
      console.warn(
        JSON.stringify({
          event: 'ai_fallback',
          from: model,
          status: error instanceof ApiError ? error.status : undefined,
          message: error instanceof Error ? error.message.slice(0, 200) : String(error),
        }),
      );
      if (!shouldFallback(error)) break;
    }
  }
  if (best) return { value: best.value, model: best.model, attempts, usage, llmMs };
  throw new AttemptsError(lastError, attempts, usage);
}

const LOSS_LABEL: Record<RecommendRequest['messageLossTolerance'], string> = {
  none: '유실 불가 (모든 메시지 보존 필수)',
  low: '극히 드문 유실만 허용',
  tolerable: '일부 유실 허용 (최신 값이 더 중요)',
};
const OPS_LABEL: Record<RecommendRequest['opsOverhead'], string> = {
  minimal: '운영 인력 거의 없음 (매니지드/단순 구성 선호)',
  moderate: '일반적인 운영 여력',
  dedicated: '전담 플랫폼 팀 보유',
};

const GROUNDING_RULES = [
  '규칙:',
  '- 측정 수치(TPS, ms, 초, 건, %)는 아래에 주어진 데이터에 있는 값만 그대로 쓴다. 없는 수치를 추정해 만들지 않는다.',
  '- 설정 키와 값은 반드시 `acks=all`처럼 백틱 코드로 쓴다. 측정 수치에는 백틱을 쓰지 않는다.',
  '- 데이터에 없는 개선 효과(예: "지연이 10ms로 줄어든다")를 숫자로 약속하지 않는다. 효과는 말로 설명한다.',
  '- 데이터가 이 판단에 직접 맞지 않으면(예: 측정 TPS가 요구 TPS보다 훨씬 낮음) 그 한계를 tradeOffs나 본문에서 밝힌다.',
].join('\n');

function recommendPrompt(input: RecommendRequest): string {
  return [
    '다음 워크로드에 가장 적합한 메시지 브로커를 Apache Kafka, Redis Streams, RabbitMQ 중 정확히 1개 추천해 줘.',
    '',
    `- 예상 처리량: ${input.expectedTps.toLocaleString('en-US')} TPS`,
    `- 엄격한 순서 보장 필요: ${input.strictOrdering ? '예' : '아니오'}`,
    `- 메시지 유실 허용치: ${LOSS_LABEL[input.messageLossTolerance]}`,
    `- 운영 여력: ${OPS_LABEL[input.opsOverhead]}`,
    '',
    '참고할 수 있는 실측 벤치마크 사실 표 (id | 브로커 | 항목 = 값 (출처)):',
    factsForPrompt(),
    '',
    '판단 기준(우선순위 순):',
    '0. 규모가 먼저다: 수십만 TPS 이상이면 유실 허용 여부와 관계없이 파티션으로 수평 확장하고 디스크에 보존하는 Kafka. 인메모리 단일 스레드인 Redis Streams는 이 규모에서 메모리와 샤딩 부담이 크다.',
    '1. 유실 불가 + 엄격한 순서 + 수만 TPS 이상 → 복제 로그와 파티션 순서를 가진 Kafka가 기본값이다.',
    '2. 운영 여력이 최소이고 수천 TPS 이하 → 운영 단순성이 성능보다 우선이다. 작업 큐 · 개별 ACK · DLQ가 필요하면 RabbitMQ, 이미 Redis를 쓰거나 유실을 허용하면 Redis Streams.',
    '3. 수만 TPS 이하에서 유실을 허용하고 최신 값 · 저지연이 중요 → 인메모리 Redis Streams.',
    '4. 요구 TPS가 실측 최대치를 넘으면, 실측 데이터로는 그 규모를 보장할 수 없다는 점을 tradeOffs에 "실측 범위를 넘는다"고 명시한다.',
    '',
    GROUNDING_RULES,
    '- evidence에는 판단을 뒷받침하는 사실 id를 2~4개 인용하고, claim에는 그 수치가 이 워크로드에 주는 의미를 한 문장으로 쓴다.',
    '',
    'confidenceScore는 0~100 정수, summary/reasons/tradeOffs/claim/note는 한국어로 간결하게 작성해.',
    'suggestedConfig에는 추천 브로커의 실제 설정 키(예: acks, min.insync.replicas, MAXLEN, x-queue-type, prefetch)와 초기값을 넣어.',
  ].join('\n');
}

function consultPrompt(input: ConsultRequest): string {
  const userTurns = input.messages.filter((m) => m.role === 'user').length;
  const mustRecommend = Boolean(input.forceRecommend) || userTurns >= 3;
  const history = input.messages
    .map((m) => `${m.role === 'user' ? '사용자' : '어드바이저'}: ${m.content}`)
    .join('\n');

  return [
    '아래 사용자와의 대화를 읽고 Apache Kafka, Redis Streams, RabbitMQ 중 어떤 메시지 브로커가 맞는지 상담 응답 JSON을 작성해 줘.',
    '',
    '대화 내역:',
    history,
    '',
    '응답 status 3가지 분기 규칙:',
    '1. status = "off_topic": 질문이 메시지 브로커, 비동기 작업 큐, 이벤트 스트리밍, 백엔드 트래픽·장애 처리 아키텍처와 무관한 일상/잡담/타 분야 질문이면 선택한다. reply에 "이 상담은 메시지 브로커·비동기 큐 아키텍처 추천 전용입니다." 취지의 정중한 1문장 거절만 적고 나머지 필드는 생략한다.',
    `2. status = "need_info": ${
      mustRecommend
        ? '사용자가 바로 추천을 요청했거나 대화가 충분히 진행되었으므로 이번 턴에서는 need_info를 선택하지 말고 반드시 recommend로 답하라.'
        : '서비스 형태와 규모·트래픽·신뢰성/운영 여력 중 핵심 정보가 2가지 이상 빠져 판단 근거가 부족할 때만 선택한다. 이미 대략적인 서비스와 규모가 주어졌으면 바로 recommend로 답한다.'
    }`,
    '   - need_info일 때 reply에는 왜 추가 확인이 필요한지 1문장으로 쓰고, followUpQuestions에 핵심 질문 1~2개, quickReplies에 클릭만으로 답할 수 있는 짧은 선택지 2~4개를 적는다.',
    '3. status = "recommend": 추천에 충분한 맥락이 있으면 즉시 선택한다.',
    '   - reply에는 상담 답변 1~2문장을 작성한다.',
    '   - estimatedWorkload에는 대화 내용에서 추산한 expectedTps(정수), strictOrdering(boolean), messageLossTolerance(none|low|tolerable), opsOverhead(minimal|moderate|dedicated), assumptions(이용자 수·일 주문량 등을 어떻게 TPS와 제약 조건으로 환산했는지 한국어 1문장)를 채운다.',
    '   - recommendation은 아래 실측 벤치마크 사실 표와 판단 기준을 바탕으로 작성하고, evidence에는 사실 id 2~4개를 반드시 인용한다.',
    '',
    '참고할 수 있는 실측 벤치마크 사실 표 (id | 브로커 | 항목 = 값 (출처)):',
    factsForPrompt(),
    '',
    '판단 기준(우선순위 순):',
    '0. 규모가 먼저다: 수십만 TPS 이상이면 유실 허용 여부와 관계없이 파티션으로 수평 확장하고 디스크에 보존하는 Kafka. 인메모리 단일 스레드인 Redis Streams는 이 규모에서 메모리와 샤딩 부담이 크다.',
    '1. 유실 불가 + 엄격한 순서 + 수만 TPS 이상 → 복제 로그와 파티션 순서를 가진 Kafka가 기본값이다.',
    '2. 운영 여력이 최소이고 수천 TPS 이하 → 운영 단순성이 성능보다 우선이다. 작업 큐 · 개별 ACK · DLQ가 필요하면 RabbitMQ, 이미 Redis를 쓰거나 유실을 허용하면 Redis Streams.',
    '3. 수만 TPS 이하에서 유실을 허용하고 최신 값 · 저지연이 중요 → 인메모리 Redis Streams.',
    '4. 추정 TPS가 실측 최대치를 넘으면, 실측 데이터로는 그 규모를 보장할 수 없다는 점을 tradeOffs에 "실측 범위를 넘는다"고 명시한다.',
    '',
    GROUNDING_RULES,
    '- 사용자가 말한 인원수(명)는 명 단위로만 쓰고, TPS 수치는 estimatedWorkload.expectedTps 또는 실측 표 값만 사용한다.',
    '- evidence에는 판단을 뒷받침하는 사실 id를 2~4개 인용하고, claim에는 그 수치가 이 워크로드에 주는 의미를 한 문장으로 쓴다.',
    '- recommendation.confidenceScore는 0~100 정수, summary/reasons/tradeOffs/claim/note는 한국어로 간결하게 작성한다.',
    '- suggestedConfig에는 추천 브로커의 실제 설정 키(예: acks, min.insync.replicas, MAXLEN, x-queue-type, prefetch)와 초기값을 넣는다.',
  ].join('\n');
}

function normalizeConsultRaw(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  for (const key of ['followUpQuestions', 'quickReplies', 'estimatedWorkload', 'recommendation']) {
    if (obj[key] === null) delete obj[key];
  }
  if (obj.estimatedWorkload && typeof obj.estimatedWorkload === 'object' && !Array.isArray(obj.estimatedWorkload)) {
    const ew = { ...(obj.estimatedWorkload as Record<string, unknown>) };
    if (typeof ew.expectedTps === 'number' && Number.isFinite(ew.expectedTps)) {
      ew.expectedTps = Math.max(1, Math.min(10_000_000, Math.round(ew.expectedTps)));
    }
    obj.estimatedWorkload = ew;
  }
  return obj;
}

const SYSTEM_INSTRUCTION =
  '너는 Kafka, Redis Streams, RabbitMQ를 실무에서 운영해 본 시니어 메시징 아키텍트다. 근거 없는 수치를 지어내지 말고, 주어진 조건과 측정 데이터에 맞춰 판단한다.';

/** Replaces cited ids with the server's own fact rows (deduplicated). */
function attachFacts(rec: ModelRecommendation): Recommendation {
  const seen = new Set<string>();
  const evidence: CitedEvidence[] = [];
  for (const e of rec.evidence) {
    const fact = FACT_BY_ID.get(e.factId);
    if (!fact || seen.has(e.factId)) continue;
    seen.add(e.factId);
    evidence.push({ factId: e.factId, claim: e.claim, fact });
  }
  return { ...rec, evidence };
}

export function groundRecommendation(rec: Recommendation, input: RecommendRequest): GroundingReport {
  const allowed = buildAllowed([
    ...factNumbers(),
    { value: input.expectedTps, unit: 'TPS' },
    { value: Math.round(rec.confidenceScore), unit: '%' },
  ]);
  return checkGrounding(
    [
      { field: 'summary', text: rec.summary },
      ...rec.reasons.map((text, i) => ({ field: `reasons[${i}]`, text })),
      ...rec.tradeOffs.map((text, i) => ({ field: `tradeOffs[${i}]`, text })),
      ...rec.evidence.map((e, i) => ({ field: `evidence[${i}].claim`, text: e.claim })),
      ...rec.suggestedConfig.map((c, i) => ({ field: `suggestedConfig[${i}].note`, text: c.note ?? '' })),
    ],
    allowed,
    rec.evidence.length,
  );
}

export function groundConsultation(
  rec: Recommendation,
  estimatedWorkload: EstimatedWorkload,
  messages: readonly ConsultMessage[],
): GroundingReport {
  const allowed = buildAllowed([
    ...factNumbers(),
    ...extractUserAllowedNumbers(messages),
    { value: estimatedWorkload.expectedTps, unit: 'TPS' },
    { value: Math.round(rec.confidenceScore), unit: '%' },
  ]);
  return checkGrounding(
    [
      { field: 'summary', text: rec.summary },
      ...rec.reasons.map((text, i) => ({ field: `reasons[${i}]`, text })),
      ...rec.tradeOffs.map((text, i) => ({ field: `tradeOffs[${i}]`, text })),
      ...rec.evidence.map((e, i) => ({ field: `evidence[${i}].claim`, text: e.claim })),
      ...rec.suggestedConfig.map((c, i) => ({ field: `suggestedConfig[${i}].note`, text: c.note ?? '' })),
    ],
    allowed,
    rec.evidence.length,
  );
}

/** Distinct throughput / p99 values the user submitted (payload size is context, not a claim). */
function diagnoseInputs(input: DiagnoseRequest): AllowedNumber[] {
  const all = [input.kafka, input.redisStreams, input.rabbitmq].flatMap((m) => [
    { value: m.throughputTps, unit: 'TPS' },
    { value: m.p99LatencyMs, unit: 'ms' },
  ]);
  return all.filter((n, i) => all.findIndex((o) => o.unit === n.unit && o.value === n.value) === i);
}

export function groundDiagnosis(text: string, input: DiagnoseRequest): GroundingReport {
  const inputs = diagnoseInputs(input);
  const allowed = buildAllowed([...inputs, ...factNumbers()]);
  return checkGrounding([{ field: 'report', text }], allowed, countCitations(text, inputs));
}

function telemetryHeaders(t: Telemetry): Record<string, string> {
  return { 'X-AI-Request-Id': t.requestId, 'Server-Timing': serverTiming(t), 'X-AI-Cache': t.cache, ...(t.model ? { 'X-AI-Model': t.model } : {}) };
}

// ───────────────────────────── Handlers ─────────────────────────────

interface CachedRecommendation {
  recommendation: Recommendation;
  model: string;
  grounding: GroundingReport;
}

async function handleRecommend(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response> {
  const startedAt = Date.now();
  const requestId = newRequestId();
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = RecommendRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return json(400, { error: 'INVALID_REQUEST', message: '입력값이 올바르지 않습니다.', issues: parsed.error.issues });
  }

  const cacheKey = `recommend/${PROMPT_VERSION}/${await sha256Hex(canonicalJson(parsed.data))}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    // Cache hits don't call the LLM and don't consume the daily quota.
    const quota = await readQuota(env, ip);
    const data = JSON.parse(cached) as CachedRecommendation;
    const telemetry: Telemetry = {
      requestId,
      endpoint: 'recommend',
      model: data.model,
      cache: 'HIT',
      latencyMs: Date.now() - startedAt,
      llmMs: null,
      ttftMs: null,
      tokens: null,
      attempts: [],
      fallbackUsed: false,
      grounding: groundingSummary(data.grounding),
    };
    logTelemetry(telemetry);
    return json(200, { ...data, cached: true, telemetry }, { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) });
  }

  const reserved = await reserveAnalysis(env, ip);
  if (!reserved.ok) return reserved.response;
  const { quota } = reserved;

  const ai = client(env);
  let result: RunResult<{ recommendation: Recommendation; grounding: GroundingReport }>;
  try {
    result = await runWithFallback(
      env,
      async (model, signal) => {
        const response = await ai.models.generateContent({
          model,
          contents: recommendPrompt(parsed.data),
          config: {
            abortSignal: signal,
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseJsonSchema: RECOMMENDATION_JSON_SCHEMA,
            temperature: 0.2,
            thinkingConfig: thinkingFor(model),
            maxOutputTokens: MAX_OUTPUT_TOKENS,
          },
        });
        let raw: unknown;
        try {
          raw = JSON.parse(response.text ?? '');
        } catch {
          throw new Error('Model returned non-JSON output');
        }
        const checked = RecommendationSchema.safeParse(raw);
        if (!checked.success) throw new Error(`Model output failed schema validation: ${checked.error.message.slice(0, 200)}`);
        const recommendation = attachFacts(checked.data);
        if (recommendation.evidence.length < 2) throw new Error('Model cited fewer than 2 distinct benchmark facts');
        return {
          value: { recommendation, grounding: groundRecommendation(recommendation, parsed.data) },
          usage: usageFrom(response.usageMetadata),
        };
      },
      (v) => v.grounding.ungrounded.length,
    );
  } catch (error) {
    const attempts = error instanceof AttemptsError ? error.attempts : [];
    const telemetry: Telemetry = {
      requestId,
      endpoint: 'recommend',
      model: null,
      cache: 'MISS',
      latencyMs: Date.now() - startedAt,
      llmMs: attempts.reduce((s, a) => s + a.ms, 0),
      ttftMs: null,
      tokens: error instanceof AttemptsError ? error.usage : null,
      attempts,
      fallbackUsed: attempts.length > 1,
      grounding: null,
    };
    logTelemetry(telemetry);
    console.error(JSON.stringify({ event: 'ai_recommend_failed', requestId, message: error instanceof Error ? error.message.slice(0, 300) : String(error) }));
    return json(
      502,
      { error: 'AI_UPSTREAM_ERROR', message: 'AI 모델 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.', telemetry },
      { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) },
    );
  }

  const { recommendation, grounding } = result.value;
  const payload: CachedRecommendation = { recommendation, model: result.model, grounding };
  // Only verified answers are cached, so a flagged one is never served again for 24h.
  if (grounding.status === 'verified') ctx.waitUntil(cachePut(cacheKey, JSON.stringify(payload), RECOMMEND_CACHE_TTL_SECONDS));

  const telemetry: Telemetry = {
    requestId,
    endpoint: 'recommend',
    model: result.model,
    cache: 'MISS',
    latencyMs: Date.now() - startedAt,
    llmMs: result.llmMs,
    ttftMs: null,
    tokens: result.usage,
    attempts: result.attempts,
    fallbackUsed: result.model !== PRIMARY_MODEL,
    grounding: groundingSummary(grounding),
  };
  logTelemetry(telemetry);
  return json(200, { ...payload, cached: false, telemetry }, { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) });
}

type ConsultResultPayload =
  | { status: 'off_topic'; reply: string }
  | { status: 'need_info'; reply: string; followUpQuestions: string[]; quickReplies: string[] }
  | {
      status: 'recommend';
      reply: string;
      estimatedWorkload: EstimatedWorkload;
      recommendation: Recommendation;
      grounding: GroundingReport;
    };

type CachedConsultation = ConsultResultPayload & { model: string };

async function handleConsult(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response> {
  const startedAt = Date.now();
  const requestId = newRequestId();
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = ConsultRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return json(400, {
      error: 'INVALID_REQUEST',
      message: firstIssue || '대화 입력값이 올바르지 않습니다.',
      issues: parsed.error.issues,
    });
  }

  // Layer 1: 0-token deterministic guard (no quota deduction, no LLM call).
  const precheck = precheckConsultMessages(parsed.data.messages);
  if (!precheck.ok) {
    const quota = await readQuota(env, ip);
    const telemetry: Telemetry = {
      requestId,
      endpoint: 'consult',
      model: null,
      cache: 'MISS',
      latencyMs: Date.now() - startedAt,
      llmMs: 0,
      ttftMs: null,
      tokens: null,
      attempts: [],
      fallbackUsed: false,
      grounding: null,
    };
    logTelemetry(telemetry);
    return json(
      200,
      {
        status: 'off_topic',
        reply: precheck.reply,
        blockedByGuard: true,
        guardReason: precheck.reason,
        model: null,
        cached: false,
        telemetry,
      },
      { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) },
    );
  }

  const cacheInput = {
    messages: parsed.data.messages.map((m) => ({ role: m.role, content: m.content })),
    forceRecommend: Boolean(parsed.data.forceRecommend),
  };
  const cacheKey = `consult/${CONSULT_PROMPT_VERSION}/${await sha256Hex(canonicalJson(cacheInput))}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    const quota = await readQuota(env, ip);
    const data = JSON.parse(cached) as CachedConsultation;
    const grounding = data.status === 'recommend' ? data.grounding : null;
    const telemetry: Telemetry = {
      requestId,
      endpoint: 'consult',
      model: data.model,
      cache: 'HIT',
      latencyMs: Date.now() - startedAt,
      llmMs: null,
      ttftMs: null,
      tokens: null,
      attempts: [],
      fallbackUsed: false,
      grounding: groundingSummary(grounding),
    };
    logTelemetry(telemetry);
    return json(200, { ...data, cached: true, telemetry }, { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) });
  }

  const reserved = await reserveAnalysis(env, ip);
  if (!reserved.ok) return reserved.response;
  const { quota } = reserved;

  const ai = client(env);
  let result: RunResult<ConsultResultPayload>;
  try {
    result = await runWithFallback<ConsultResultPayload>(
      env,
      async (model, signal) => {
        const response = await ai.models.generateContent({
          model,
          contents: consultPrompt(parsed.data),
          config: {
            abortSignal: signal,
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseJsonSchema: CONSULT_JSON_SCHEMA,
            temperature: 0.2,
            thinkingConfig: thinkingFor(model),
            maxOutputTokens: MAX_OUTPUT_TOKENS,
          },
        });
        let raw: unknown;
        try {
          raw = JSON.parse(response.text ?? '');
        } catch {
          throw new Error('Model returned non-JSON output');
        }
        const checked = ConsultModelOutputSchema.safeParse(normalizeConsultRaw(raw));
        if (!checked.success) throw new Error(`Model output failed consult schema validation: ${checked.error.message.slice(0, 200)}`);

        const usage = usageFrom(response.usageMetadata);
        if (checked.data.status === 'off_topic') {
          return { value: { status: 'off_topic', reply: checked.data.reply }, usage };
        }
        if (checked.data.status === 'need_info') {
          return {
            value: {
              status: 'need_info',
              reply: checked.data.reply,
              followUpQuestions: checked.data.followUpQuestions,
              quickReplies: checked.data.quickReplies,
            },
            usage,
          };
        }

        const recommendation = attachFacts(checked.data.recommendation);
        if (recommendation.evidence.length < 2) throw new Error('Model cited fewer than 2 distinct benchmark facts');
        const grounding = groundConsultation(recommendation, checked.data.estimatedWorkload, parsed.data.messages);
        return {
          value: {
            status: 'recommend',
            reply: checked.data.reply,
            estimatedWorkload: checked.data.estimatedWorkload,
            recommendation,
            grounding,
          },
          usage,
        };
      },
      (v) => (v.status === 'recommend' ? v.grounding.ungrounded.length : 0),
    );
  } catch (error) {
    const attempts = error instanceof AttemptsError ? error.attempts : [];
    const telemetry: Telemetry = {
      requestId,
      endpoint: 'consult',
      model: null,
      cache: 'MISS',
      latencyMs: Date.now() - startedAt,
      llmMs: attempts.reduce((s, a) => s + a.ms, 0),
      ttftMs: null,
      tokens: error instanceof AttemptsError ? error.usage : null,
      attempts,
      fallbackUsed: attempts.length > 1,
      grounding: null,
    };
    logTelemetry(telemetry);
    console.error(JSON.stringify({ event: 'ai_consult_failed', requestId, message: error instanceof Error ? error.message.slice(0, 300) : String(error) }));
    return json(
      502,
      { error: 'AI_UPSTREAM_ERROR', message: 'AI 모델 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.', telemetry },
      { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) },
    );
  }

  const payload: CachedConsultation = { ...result.value, model: result.model };
  const grounding = payload.status === 'recommend' ? payload.grounding : null;
  if (payload.status !== 'recommend' || payload.grounding.status === 'verified') {
    ctx.waitUntil(cachePut(cacheKey, JSON.stringify(payload), RECOMMEND_CACHE_TTL_SECONDS));
  }

  const telemetry: Telemetry = {
    requestId,
    endpoint: 'consult',
    model: result.model,
    cache: 'MISS',
    latencyMs: Date.now() - startedAt,
    llmMs: result.llmMs,
    ttftMs: null,
    tokens: result.usage,
    attempts: result.attempts,
    fallbackUsed: result.model !== PRIMARY_MODEL,
    grounding: groundingSummary(grounding),
  };
  logTelemetry(telemetry);
  return json(200, { ...payload, cached: false, telemetry }, { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) });
}

const DIAG_NAMES = [
  ['Apache Kafka', 'kafka'],
  ['Redis Streams', 'redisStreams'],
  ['RabbitMQ', 'rabbitmq'],
] as const;

/**
 * Deterministic pre-analysis handed to the model: which broker is the outlier and by how much.
 * The arithmetic is done here, not by the LLM, and the derived numbers are grounded by construction.
 */
export function preAnalysis(input: DiagnoseRequest): string[] {
  const rows = DIAG_NAMES.map(([name, key]) => ({ name, ...input[key] }));
  if (rows.every((r) => r.throughputTps === 0 && r.p99LatencyMs === 0)) {
    return ['- 모든 처리량과 지연이 0이다. 측정이 실패했거나 수집되지 않은 값으로 보인다.'];
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[1];
  const p99Med = median(rows.map((r) => r.p99LatencyMs));
  const tpsMed = median(rows.map((r) => r.throughputTps));
  const worstLat = rows.reduce((a, b) => (b.p99LatencyMs > a.p99LatencyMs ? b : a));
  const worstTps = rows.reduce((a, b) => (b.throughputTps < a.throughputTps ? b : a));
  const out: string[] = [];
  const latRatio = p99Med > 0 ? worstLat.p99LatencyMs / p99Med : 0;
  const tpsRatio = tpsMed > 0 ? worstTps.throughputTps / tpsMed : 1;
  if (latRatio >= 2) out.push(`- P99 지연 이상치: ${worstLat.name} ${worstLat.p99LatencyMs}ms (중앙값 ${p99Med}ms의 약 ${latRatio.toFixed(1)}배)`);
  if (tpsRatio <= 0.5) out.push(`- 처리량 이상치: ${worstTps.name} ${worstTps.throughputTps.toLocaleString('en-US')} TPS (중앙값 ${tpsMed.toLocaleString('en-US')} TPS의 약 ${Math.round(tpsRatio * 100)}%)`);
  if (out.length === 0) out.push('- 뚜렷한 이상치 없음 (모든 지표가 중앙값의 2배 / 절반 이내)');
  return out;
}

function diagnosePrompt(input: DiagnoseRequest): string {
  const row = (name: string, m: DiagnoseRequest['kafka']) =>
    `| ${name} | ${m.throughputTps.toLocaleString('en-US')} | ${m.p99LatencyMs} | ${m.payloadBytes.toLocaleString('en-US')} |`;
  return [
    '아래는 같은 부하를 세 메시지 브로커에 동시에 걸어 측정한 대시보드 지표야.',
    input.source ? `측정 출처: ${input.source}` : '',
    '',
    '| 브로커 | 처리량(TPS) | P99 지연(ms) | Payload(bytes) |',
    '|---|---|---|---|',
    row('Apache Kafka', input.kafka),
    row('Redis Streams', input.redisStreams),
    row('RabbitMQ', input.rabbitmq),
    '',
    '서버 사전 분석(계산 결과, 그대로 신뢰해도 됨):',
    ...preAnalysis(input),
    '',
    '이 수치를 근거로 한국어 Markdown 진단 리포트를 작성해 줘. 구성:',
    '1. **한 줄 요약** (사전 분석의 이상치 브로커, 즉 가장 먼저 손봐야 할 병목을 첫 문장에서 그 수치와 함께 지목. 잘하는 브로커가 아니라 문제인 브로커를 먼저 쓴다)',
    '2. **브로커별 병목 진단** (브로커마다 첫 줄에 표의 처리량과 P99를 "1,788 TPS · 40.9ms"처럼 백틱 없이 그대로 인용하고, 가장 유력한 병목 원인: 배치/fetch, ACK·prefetch, 메모리·MAXLEN, 디스크 fsync, 직렬화, 네트워크 등)',
    '3. **즉시 해볼 튜닝** (설정 키와 값 위주, 브로커별 2~3개)',
    '4. **추가로 측정하면 좋은 지표**',
    '',
    GROUNDING_RULES,
    '- 표에 있는 값끼리의 차이나 배수는 써도 된다.',
    '',
    '수치가 비현실적이거나 측정 조건이 불분명하면 그 점을 한 줄 요약 바로 아래에서 먼저 짚어 줘. 600단어 이내.',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n');
}

interface CachedDiagnosis {
  text: string;
  model: string;
  grounding: GroundingReport;
}

function sseResponse(readable: ReadableStream<Uint8Array>, headers: Record<string, string>): Response {
  return new Response(readable, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...BASE_HEADERS,
      'Cache-Control': 'no-cache, no-transform',
      ...headers,
    },
  });
}

function sseWriter() {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event: string, data: unknown) => writer.write(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  return { readable, send, close: () => writer.close().catch(() => {}) };
}

function publicGrounding(g: GroundingReport, totalInputs: number) {
  return { ...g, totalInputs, ungrounded: g.ungrounded.map((u) => ({ text: u.text, field: u.field })) };
}

async function handleDiagnose(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response> {
  const startedAt = Date.now();
  const requestId = newRequestId();
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = DiagnoseRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return json(400, { error: 'INVALID_REQUEST', message: '벤치마크 지표 형식이 올바르지 않습니다.', issues: parsed.error.issues });
  }
  const totalInputs = diagnoseInputs(parsed.data).length;

  // Same numbers → replay the stored report over the same SSE protocol, without an LLM call or quota.
  const cacheKey = `diagnose/${PROMPT_VERSION}/${await sha256Hex(canonicalJson(parsed.data))}`;
  const cachedRaw = await cacheGet(cacheKey);
  if (cachedRaw) {
    const quota = await readQuota(env, ip);
    const cached = JSON.parse(cachedRaw) as CachedDiagnosis;
    const telemetry: Telemetry = {
      requestId,
      endpoint: 'diagnose',
      model: cached.model,
      cache: 'HIT',
      latencyMs: Date.now() - startedAt,
      llmMs: null,
      ttftMs: null,
      tokens: null,
      attempts: [],
      fallbackUsed: false,
      grounding: groundingSummary(cached.grounding),
    };
    logTelemetry(telemetry);
    const sse = sseWriter();
    const replay = (async () => {
      await sse.send('meta', { model: cached.model, cached: true, remaining: quota.remaining, limit: AI_DAILY_LIMIT, requestId });
      for (let i = 0; i < cached.text.length; i += 120) await sse.send('delta', { text: cached.text.slice(i, i + 120) });
      await sse.send('grounding', publicGrounding(cached.grounding, totalInputs));
      await sse.send('done', { model: cached.model, telemetry });
      await sse.close();
    })();
    ctx.waitUntil(replay);
    return sseResponse(sse.readable, { ...quotaHeaders(quota), ...telemetryHeaders(telemetry) });
  }

  const reserved = await reserveAnalysis(env, ip);
  if (!reserved.ok) return reserved.response;
  const { quota } = reserved;

  const ai = client(env);
  type Chunk = { text?: string; usageMetadata?: Parameters<typeof usageFrom>[0] };
  let started: RunResult<AsyncGenerator<Chunk>>;
  try {
    // Fallback applies to opening the stream (where 404/429 surface).
    // The timeout only guards opening the stream; once open it is cleared and streaming continues.
    started = await runWithFallback(env, async (model, signal) => ({
      value: (await ai.models.generateContentStream({
        model,
        contents: diagnosePrompt(parsed.data),
        config: { abortSignal: signal, systemInstruction: SYSTEM_INSTRUCTION, temperature: 0.4, thinkingConfig: thinkingFor(model), maxOutputTokens: MAX_OUTPUT_TOKENS },
      })) as AsyncGenerator<Chunk>,
      usage: null,
    }));
  } catch (error) {
    const attempts = error instanceof AttemptsError ? error.attempts : [];
    logTelemetry({
      requestId,
      endpoint: 'diagnose',
      model: null,
      cache: 'MISS',
      latencyMs: Date.now() - startedAt,
      llmMs: attempts.reduce((s, a) => s + a.ms, 0),
      ttftMs: null,
      tokens: null,
      attempts,
      fallbackUsed: attempts.length > 1,
      grounding: null,
    });
    console.error(JSON.stringify({ event: 'ai_diagnose_failed', requestId, message: error instanceof Error ? error.message.slice(0, 300) : String(error) }));
    return json(502, { error: 'AI_UPSTREAM_ERROR', message: 'AI 모델 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.' }, quotaHeaders(quota));
  }

  const sse = sseWriter();
  const streamStart = Date.now();
  const pump = (async () => {
    let text = '';
    let ttftMs: number | null = null;
    let usage: TokenUsage | null = null;
    try {
      await sse.send('meta', { model: started.model, cached: false, remaining: quota.remaining, limit: AI_DAILY_LIMIT, requestId });
      for await (const chunk of started.value) {
        if (chunk.usageMetadata) usage = usageFrom(chunk.usageMetadata);
        const piece = chunk.text;
        if (!piece) continue;
        if (ttftMs === null) ttftMs = Date.now() - startedAt;
        text += piece;
        await sse.send('delta', { text: piece });
      }
      const grounding = groundDiagnosis(text, parsed.data);
      await sse.send('grounding', publicGrounding(grounding, totalInputs));
      const telemetry: Telemetry = {
        requestId,
        endpoint: 'diagnose',
        model: started.model,
        cache: 'MISS',
        latencyMs: Date.now() - startedAt,
        llmMs: started.llmMs + (Date.now() - streamStart),
        ttftMs,
        tokens: usage,
        attempts: started.attempts,
        fallbackUsed: started.model !== PRIMARY_MODEL,
        grounding: groundingSummary(grounding),
      };
      logTelemetry(telemetry);
      await sse.send('done', { model: started.model, telemetry });
      if (text && grounding.status === 'verified') {
        await cachePut(cacheKey, JSON.stringify({ text, model: started.model, grounding } satisfies CachedDiagnosis), DIAGNOSE_CACHE_TTL_SECONDS);
      }
    } catch (error) {
      await sse.send('error', { message: error instanceof Error ? error.message.slice(0, 200) : '스트리밍 중 오류가 발생했습니다.' }).catch(() => {});
    } finally {
      await sse.close();
    }
  })();
  ctx.waitUntil(pump);

  return sseResponse(sse.readable, {
    ...quotaHeaders(quota),
    'X-AI-Cache': 'MISS',
    'X-AI-Model': started.model,
    'X-AI-Request-Id': requestId,
  });
}

/** Returns a Response for /api/ai/* paths, or null when the path isn't an AI route. */
export async function handleAiRequest(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/api/ai/')) return null;
  const response = await routeAi(request, env, ctx, ip, pathname);
  // Every AI response carries the remaining daily quota.
  if (!response.headers.has('X-RateLimit-Remaining')) {
    const quota = await readQuota(env, ip);
    for (const [k, v] of Object.entries(quotaHeaders(quota))) response.headers.set(k, v);
  }
  return response;
}

async function routeAi(request: Request, env: AiEnv, ctx: AiContext, ip: string, pathname: string): Promise<Response> {
  if (pathname === '/api/ai/quota') {
    if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'METHOD_NOT_ALLOWED' }, { Allow: 'GET' });
    const quota = await readQuota(env, ip);
    return json(200, { limit: AI_DAILY_LIMIT, remaining: quota.remaining, models: { primary: PRIMARY_MODEL, fallback: FALLBACK_MODEL } }, quotaHeaders(quota));
  }

  if (pathname === '/api/ai/recommend' || pathname === '/api/ai/consult' || pathname === '/api/ai/diagnose') {
    if (request.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' }, { Allow: 'POST' });
    const type = request.headers.get('content-type') ?? '';
    if (!type.toLowerCase().includes('application/json')) {
      return json(415, { error: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type: application/json 이 필요합니다.' });
    }
    if (pathname === '/api/ai/recommend') return handleRecommend(request, env, ctx, ip);
    if (pathname === '/api/ai/consult') return handleConsult(request, env, ctx, ip);
    return handleDiagnose(request, env, ctx, ip);
  }

  return json(404, { error: 'NOT_FOUND' });
}
