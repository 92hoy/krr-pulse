/**
 * AI Architecture Advisor endpoints (Gemini via @google/genai).
 *
 *   POST /api/ai/recommend  → workload → one broker (JSON, Zod-validated, cached 24h)
 *   POST /api/ai/diagnose   → benchmark numbers → bottleneck report (SSE stream)
 *   GET  /api/ai/quota      → remaining daily analyses for this client IP
 *
 * Storage uses only the Workers standard `caches.default` (no paid KV binding).
 * Note: `caches.default` is per data center and is a no-op on `*.workers.dev`
 * hostnames, so each lookup is backed by a small in-isolate memory map as well.
 */
import { ApiError, GoogleGenAI } from '@google/genai';
import { z } from 'zod';

// ───────────────────────────── Model constants ─────────────────────────────

export const PRIMARY_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

// ───────────────────────────── Limits ─────────────────────────────

export const AI_DAILY_LIMIT = 15;
const RECOMMEND_CACHE_TTL_SECONDS = 24 * 60 * 60;
const MAX_BODY_BYTES = 8 * 1024;
const CACHE_ORIGIN = 'https://krr-pulse-ai.internal';

export interface AiEnv {
  GEMINI_API_KEY: string;
}

export interface AiContext {
  waitUntil(promise: Promise<unknown>): void;
}

// ───────────────────────────── Schemas ─────────────────────────────

export const BROKER_NAMES = ['Apache Kafka', 'Redis Streams', 'RabbitMQ'] as const;

const RecommendRequestSchema = z.object({
  expectedTps: z.number().int().min(1).max(10_000_000),
  strictOrdering: z.boolean(),
  messageLossTolerance: z.enum(['none', 'low', 'tolerable']),
  opsOverhead: z.enum(['minimal', 'moderate', 'dedicated']),
});
export type RecommendRequest = z.infer<typeof RecommendRequestSchema>;

export const RecommendationSchema = z.object({
  recommendedBroker: z.enum(BROKER_NAMES),
  confidenceScore: z.number().min(0).max(100),
  summary: z.string().min(1),
  reasons: z.array(z.string().min(1)).min(1),
  tradeOffs: z.array(z.string().min(1)).min(1),
  suggestedConfig: z.array(
    z.object({
      key: z.string().min(1),
      value: z.string().min(1),
      note: z.string().optional(),
    }),
  ),
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

/** JSON Schema handed to Gemini via `responseJsonSchema` (mirrors the Zod schema). */
const RECOMMENDATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    recommendedBroker: { type: 'string', enum: [...BROKER_NAMES] },
    confidenceScore: { type: 'number', minimum: 0, maximum: 100, description: '0-100 confidence' },
    summary: { type: 'string', description: 'One or two sentence verdict in Korean' },
    reasons: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 5 },
    tradeOffs: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 },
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
  required: ['recommendedBroker', 'confidenceScore', 'summary', 'reasons', 'tradeOffs', 'suggestedConfig'],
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
  'Access-Control-Expose-Headers': 'X-RateLimit-Remaining, X-RateLimit-Limit, X-AI-Model, X-AI-Cache',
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

// ───────────────────────────── Daily IP rate limiter ─────────────────────────────

interface QuotaState {
  used: number;
  remaining: number;
}

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function secondsUntilUtcMidnight(): number {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - now.getTime()) / 1000));
}

async function quotaKey(ip: string): Promise<string> {
  // Hash the IP so raw addresses never end up in cache keys.
  return `ratelimit/${utcDay()}/${(await sha256Hex(`krr-pulse:${ip}`)).slice(0, 32)}`;
}

async function readQuota(ip: string): Promise<QuotaState> {
  const raw = await cacheGet(await quotaKey(ip));
  const used = raw ? Math.max(0, Number.parseInt(raw, 10) || 0) : 0;
  return { used, remaining: Math.max(0, AI_DAILY_LIMIT - used) };
}

async function consumeQuota(ip: string): Promise<QuotaState> {
  const key = await quotaKey(ip);
  const current = await readQuota(ip);
  const used = current.used + 1;
  await cachePut(key, String(used), secondsUntilUtcMidnight());
  return { used, remaining: Math.max(0, AI_DAILY_LIMIT - used) };
}

function quotaHeaders(q: QuotaState): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(AI_DAILY_LIMIT),
    'X-RateLimit-Remaining': String(q.remaining),
  };
}

function quotaExceeded(q: QuotaState): Response {
  return json(
    429,
    {
      error: 'AI_DAILY_LIMIT',
      message: `오늘의 AI 분석 한도(${AI_DAILY_LIMIT}회)를 모두 사용했습니다. 내일(UTC 0시) 다시 시도해 주세요.`,
    },
    { ...quotaHeaders(q), 'Retry-After': String(secondsUntilUtcMidnight()) },
  );
}

// ───────────────────────────── Gemini helpers ─────────────────────────────

function client(env: AiEnv): GoogleGenAI {
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
}

function shouldFallback(error: unknown): boolean {
  // Any failure of the primary model (429 quota, 404 unknown model, 5xx…) falls back once.
  if (error instanceof ApiError) return error.status !== 400 || /model/i.test(error.message);
  return true;
}

async function withFallback<T>(run: (model: string) => Promise<T>): Promise<{ value: T; model: string }> {
  try {
    return { value: await run(PRIMARY_MODEL), model: PRIMARY_MODEL };
  } catch (error) {
    if (!shouldFallback(error)) throw error;
    console.warn(
      JSON.stringify({
        event: 'ai_fallback',
        from: PRIMARY_MODEL,
        to: FALLBACK_MODEL,
        status: error instanceof ApiError ? error.status : undefined,
        message: error instanceof Error ? error.message.slice(0, 200) : String(error),
      }),
    );
    return { value: await run(FALLBACK_MODEL), model: FALLBACK_MODEL };
  }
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

function recommendPrompt(input: RecommendRequest): string {
  return [
    '다음 워크로드에 가장 적합한 메시지 브로커를 Apache Kafka, Redis Streams, RabbitMQ 중 정확히 1개 추천해 줘.',
    '',
    `- 예상 처리량: ${input.expectedTps.toLocaleString('en-US')} TPS`,
    `- 엄격한 순서 보장 필요: ${input.strictOrdering ? '예' : '아니오'}`,
    `- 메시지 유실 허용치: ${LOSS_LABEL[input.messageLossTolerance]}`,
    `- 운영 여력: ${OPS_LABEL[input.opsOverhead]}`,
    '',
    'confidenceScore는 0~100 정수, summary/reasons/tradeOffs/note는 한국어로 간결하게 작성해.',
    'suggestedConfig에는 추천 브로커의 실제 설정 키(예: acks, min.insync.replicas, MAXLEN, x-queue-type, prefetch)와 초기값을 넣어.',
  ].join('\n');
}

const SYSTEM_INSTRUCTION =
  '너는 Kafka, Redis Streams, RabbitMQ를 실무에서 운영해 본 시니어 메시징 아키텍트다. 근거 없는 수치를 지어내지 말고, 주어진 조건에 맞춰 판단한다.';

// ───────────────────────────── Handlers ─────────────────────────────

async function handleRecommend(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = RecommendRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return json(400, { error: 'INVALID_REQUEST', message: '입력값이 올바르지 않습니다.', issues: parsed.error.issues });
  }

  const cacheKey = `recommend/${await sha256Hex(canonicalJson(parsed.data))}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    // Cache hits don't call the LLM and don't consume the daily quota.
    const quota = await readQuota(ip);
    const data = JSON.parse(cached) as { recommendation: Recommendation; model: string };
    return json(200, { ...data, cached: true }, { ...quotaHeaders(quota), 'X-AI-Cache': 'HIT', 'X-AI-Model': data.model });
  }

  const before = await readQuota(ip);
  if (before.remaining <= 0) return quotaExceeded(before);
  if (!env.GEMINI_API_KEY) {
    return json(503, { error: 'AI_NOT_CONFIGURED', message: 'GEMINI_API_KEY 시크릿이 설정되지 않았습니다.' }, quotaHeaders(before));
  }
  const quota = await consumeQuota(ip);

  const ai = client(env);
  let result: { value: Recommendation; model: string };
  try {
    result = await withFallback(async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: recommendPrompt(parsed.data),
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseJsonSchema: RECOMMENDATION_JSON_SCHEMA,
          temperature: 0.2,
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
      return checked.data;
    });
  } catch (error) {
    console.error(JSON.stringify({ event: 'ai_recommend_failed', message: error instanceof Error ? error.message.slice(0, 300) : String(error) }));
    return json(502, { error: 'AI_UPSTREAM_ERROR', message: 'AI 모델 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.' }, quotaHeaders(quota));
  }

  const payload = { recommendation: result.value, model: result.model };
  ctx.waitUntil(cachePut(cacheKey, JSON.stringify(payload), RECOMMEND_CACHE_TTL_SECONDS));
  return json(200, { ...payload, cached: false }, { ...quotaHeaders(quota), 'X-AI-Cache': 'MISS', 'X-AI-Model': result.model });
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
    '이 수치를 근거로 한국어 Markdown 진단 리포트를 작성해 줘. 구성:',
    '1. **한 줄 요약**',
    '2. **브로커별 병목 진단** (각 브로커의 가장 유력한 병목 원인: 배치/fetch, ACK·prefetch, 메모리·MAXLEN, 디스크 fsync, 직렬화, 네트워크 등)',
    '3. **즉시 해볼 튜닝** (설정 키와 값 위주, 브로커별 2~3개)',
    '4. **추가로 측정하면 좋은 지표**',
    '수치가 비현실적이거나 측정 조건이 불분명하면 그 점을 먼저 짚어 줘. 600단어 이내.',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n');
}

async function handleDiagnose(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = DiagnoseRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return json(400, { error: 'INVALID_REQUEST', message: '벤치마크 지표 형식이 올바르지 않습니다.', issues: parsed.error.issues });
  }

  const before = await readQuota(ip);
  if (before.remaining <= 0) return quotaExceeded(before);
  if (!env.GEMINI_API_KEY) {
    return json(503, { error: 'AI_NOT_CONFIGURED', message: 'GEMINI_API_KEY 시크릿이 설정되지 않았습니다.' }, quotaHeaders(before));
  }
  const quota = await consumeQuota(ip);

  const ai = client(env);
  let started: { value: AsyncGenerator<{ text?: string }>; model: string };
  try {
    // Fallback applies to opening the stream (where 404/429 surface).
    started = await withFallback((model) =>
      ai.models.generateContentStream({
        model,
        contents: diagnosePrompt(parsed.data),
        config: { systemInstruction: SYSTEM_INSTRUCTION, temperature: 0.4 },
      }),
    );
  } catch (error) {
    console.error(JSON.stringify({ event: 'ai_diagnose_failed', message: error instanceof Error ? error.message.slice(0, 300) : String(error) }));
    return json(502, { error: 'AI_UPSTREAM_ERROR', message: 'AI 모델 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.' }, quotaHeaders(quota));
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event: string, data: unknown) =>
    writer.write(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

  const pump = (async () => {
    try {
      await send('meta', { model: started.model, cached: false, remaining: quota.remaining, limit: AI_DAILY_LIMIT });
      for await (const chunk of started.value) {
        const text = chunk.text;
        if (text) await send('delta', { text });
      }
      await send('done', { model: started.model });
    } catch (error) {
      await send('error', { message: error instanceof Error ? error.message.slice(0, 200) : '스트리밍 중 오류가 발생했습니다.' }).catch(() => {});
    } finally {
      await writer.close().catch(() => {});
    }
  })();
  ctx.waitUntil(pump);

  return new Response(readable, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...BASE_HEADERS,
      'Cache-Control': 'no-cache, no-transform',
      ...quotaHeaders(quota),
      'X-AI-Cache': 'MISS',
      'X-AI-Model': started.model,
    },
  });
}

/** Returns a Response for /api/ai/* paths, or null when the path isn't an AI route. */
export async function handleAiRequest(request: Request, env: AiEnv, ctx: AiContext, ip: string): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/api/ai/')) return null;
  const response = await routeAi(request, env, ctx, ip, pathname);
  // Every AI response carries the remaining daily quota.
  if (!response.headers.has('X-RateLimit-Remaining')) {
    const quota = await readQuota(ip);
    for (const [k, v] of Object.entries(quotaHeaders(quota))) response.headers.set(k, v);
  }
  return response;
}

async function routeAi(request: Request, env: AiEnv, ctx: AiContext, ip: string, pathname: string): Promise<Response> {
  if (pathname === '/api/ai/quota') {
    if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'METHOD_NOT_ALLOWED' }, { Allow: 'GET' });
    const quota = await readQuota(ip);
    return json(200, { limit: AI_DAILY_LIMIT, remaining: quota.remaining, models: { primary: PRIMARY_MODEL, fallback: FALLBACK_MODEL } }, quotaHeaders(quota));
  }

  if (pathname === '/api/ai/recommend' || pathname === '/api/ai/diagnose') {
    if (request.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' }, { Allow: 'POST' });
    const type = request.headers.get('content-type') ?? '';
    if (!type.toLowerCase().includes('application/json')) {
      return json(415, { error: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type: application/json 이 필요합니다.' });
    }
    return pathname === '/api/ai/recommend'
      ? handleRecommend(request, env, ctx, ip)
      : handleDiagnose(request, env, ctx, ip);
  }

  return json(404, { error: 'NOT_FOUND' });
}
