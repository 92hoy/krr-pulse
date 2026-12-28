import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { type Env } from './index.ts';
import { FALLBACK_MODEL, PRIMARY_MODEL, resetPrimaryCooldown } from './ai.ts';
import { AI_DAILY_CALL_CAP, AI_DAILY_LIMIT } from './aiBudget.ts';
import { memoryBudget } from './memoryBudget.ts';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const env: Env = {
  ASSETS: { fetch: async () => new Response('ok') },
  RATE_LIMITER: { limit: async () => ({ success: true }) },
  GEMINI_API_KEY: 'test-key',
  AI_BUDGET: memoryBudget(),
};

// Each test starts with unused daily limits and a primary model that is not cooling down.
test.beforeEach(() => {
  resetPrimaryCooldown();
  env.AI_BUDGET = memoryBudget();
});

const RECOMMENDATION = {
  recommendedBroker: 'Apache Kafka',
  confidenceScore: 86,
  summary: '고처리량과 순서 보장이 함께 필요해 Kafka가 맞습니다.',
  reasons: ['파티션 단위 순서 보장', '내장 레이스에서 51,958 TPS로 가장 높았습니다.'],
  tradeOffs: ['운영 복잡도'],
  evidence: [
    { factId: 'race.kafka.tps', claim: '배치 덕분에 처리량 여유가 큽니다.' },
    { factId: 'k6.kafka.p95', claim: 'HTTP 인입 기준 p95도 40.9ms로 안정적입니다.' },
  ],
  suggestedConfig: [
    { key: 'acks', value: 'all' },
    { key: 'min.insync.replicas', value: '2', note: '`linger.ms=5`와 함께 쓰면 좋습니다.' },
  ],
};

/** Same answer but with a latency number that appears nowhere in the benchmark data. */
const HALLUCINATED = { ...RECOMMENDATION, summary: 'Kafka는 p99 0.8ms로 가장 빠릅니다.' };

const USAGE = { promptTokenCount: 900, candidatesTokenCount: 210, thoughtsTokenCount: 40, totalTokenCount: 1150 };
const DIAG_CHUNKS = ['## 한 줄 요약\n', 'RabbitMQ의 p99가 ', '513ms로 가장 큽니다. Kafka는 1,800 TPS입니다.'];

let calls: string[] = [];
const realFetch = globalThis.fetch;

function geminiJson(body: unknown) {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(body) }] }, finishReason: 'STOP' }],
      usageMetadata: USAGE,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

/**
 * Fake Gemini REST. By default the primary model 404s so the fallback path is exercised;
 * pass `primary` to make the primary model answer with that body instead.
 */
function mockGemini(opts: { primary?: unknown; fallback?: unknown; chunks?: string[] } = {}) {
  calls = [];
  const fallback = opts.fallback ?? RECOMMENDATION;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (url.includes(PRIMARY_MODEL) && opts.primary === undefined) {
      return new Response(JSON.stringify({ error: { code: 404, message: 'model not found', status: 'NOT_FOUND' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('streamGenerateContent')) {
      const chunks = opts.chunks ?? DIAG_CHUNKS;
      const sse = chunks
        .map((t, i) =>
          `data: ${JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: t }] } }],
            ...(i === chunks.length - 1 ? { usageMetadata: USAGE } : {}),
          })}\r\n\r\n`,
        )
        .join('');
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return geminiJson(url.includes(PRIMARY_MODEL) ? opts.primary : fallback);
  }) as typeof fetch;
}

function post(path: string, body: unknown, ip: string) {
  return new Request(`https://krr-pulse.example.com${path}`, {
    method: 'POST',
    headers: { 'user-agent': UA, 'cf-connecting-ip': ip, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

interface RecommendBody {
  model: string;
  cached: boolean;
  recommendation: { recommendedBroker: string; evidence: { factId: string; fact: { value: number; unit: string } }[] };
  grounding: { status: string; checkedClaims: number; ungrounded: { text: string }[] };
  telemetry: { cache: string; tokens: { input: number; output: number } | null; attempts: { model: string; outcome: string }[]; fallbackUsed: boolean; latencyMs: number };
}

test('recommend: falls back, validates with Zod, attaches cited facts, then serves the 2nd identical request from cache', async () => {
  mockGemini();
  const ip = '198.51.100.1';
  const first = await worker.fetch(post('/api/ai/recommend', { expectedTps: 50000, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'dedicated' }, ip), env);
  assert.equal(first.status, 200);
  const a = (await first.json()) as RecommendBody;
  assert.equal(a.cached, false);
  assert.equal(a.model, FALLBACK_MODEL);
  assert.equal(a.recommendation.recommendedBroker, 'Apache Kafka');
  // Evidence numbers come from the server's fact table, not from the model.
  assert.deepEqual(
    a.recommendation.evidence.map((e) => [e.factId, e.fact.value, e.fact.unit]),
    [['race.kafka.tps', 51958, 'TPS'], ['k6.kafka.p95', 40.9, 'ms']],
  );
  assert.equal(a.grounding.status, 'verified');
  assert.equal(a.grounding.checkedClaims, 2);
  assert.equal(a.telemetry.cache, 'MISS');
  assert.equal(a.telemetry.fallbackUsed, true);
  assert.deepEqual(a.telemetry.tokens && [a.telemetry.tokens.input, a.telemetry.tokens.output], [900, 210]);
  assert.deepEqual(a.telemetry.attempts.map((x) => x.outcome), ['error', 'ok']);
  assert.match(first.headers.get('Server-Timing') ?? '', /total;dur=\d+, llm;dur=\d+/);
  assert.equal(first.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  assert.ok(calls.some((u) => u.includes(PRIMARY_MODEL)) && calls.some((u) => u.includes(FALLBACK_MODEL)));

  // Same input with keys in another order → same hash → cache hit, no LLM call, quota untouched.
  calls = [];
  const second = await worker.fetch(post('/api/ai/recommend', { opsOverhead: 'dedicated', messageLossTolerance: 'none', strictOrdering: true, expectedTps: 50000 }, ip), env);
  const b = (await second.json()) as RecommendBody;
  assert.equal(b.cached, true);
  assert.equal(b.model, FALLBACK_MODEL);
  assert.equal(b.telemetry.cache, 'HIT');
  assert.equal(b.telemetry.tokens, null);
  assert.equal(calls.length, 0);
  assert.equal(second.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  globalThis.fetch = realFetch;
});

test('recommend: an answer with an ungrounded number is regenerated on the fallback model', async () => {
  mockGemini({ primary: HALLUCINATED, fallback: RECOMMENDATION });
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: 3000, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'dedicated' }, '198.51.100.6'), env);
  const body = (await res.json()) as RecommendBody;
  assert.equal(res.status, 200);
  assert.equal(body.model, FALLBACK_MODEL);
  assert.equal(body.grounding.status, 'verified');
  assert.deepEqual(body.telemetry.attempts.map((x) => x.outcome), ['ungrounded', 'ok']);
  // Quota is charged once per user request, not per regeneration.
  assert.equal(res.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  globalThis.fetch = realFetch;
});

test('recommend: if every model invents numbers, the answer is flagged and not cached', async () => {
  mockGemini({ primary: HALLUCINATED, fallback: HALLUCINATED });
  const input = { expectedTps: 4000, strictOrdering: false, messageLossTolerance: 'low', opsOverhead: 'moderate' };
  const res = await worker.fetch(post('/api/ai/recommend', input, '198.51.100.7'), env);
  const body = (await res.json()) as RecommendBody;
  assert.equal(body.grounding.status, 'flagged');
  assert.deepEqual(body.grounding.ungrounded.map((u) => u.text), ['0.8ms']);

  const again = (await (await worker.fetch(post('/api/ai/recommend', input, '198.51.100.7'), env)).json()) as RecommendBody;
  assert.equal(again.cached, false);
  globalThis.fetch = realFetch;
});

test('recommend: a transient 429 on the fallback gets one retry after a short backoff', async () => {
  calls = [];
  let fallbackHits = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const busy = url.includes(PRIMARY_MODEL) || (fallbackHits += 1) === 1;
    if (busy) {
      return new Response(JSON.stringify({ error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return geminiJson(RECOMMENDATION);
  }) as typeof fetch;
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: 9, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'minimal' }, '198.51.100.10'), env);
  const body = (await res.json()) as RecommendBody;
  assert.equal(res.status, 200);
  assert.deepEqual(body.telemetry.attempts.map((a) => a.outcome), ['error', 'error', 'ok']);
  globalThis.fetch = realFetch;
});

test('recommend: a hanging primary model is cut off after 12s, then skipped for the next visitor', async (t) => {
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (!url.includes(PRIMARY_MODEL)) return geminiJson(RECOMMENDATION);
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  }) as typeof fetch;

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = worker.fetch(post('/api/ai/recommend', recommendInput(11), '198.51.100.11'), env);
  while (calls.length === 0) await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(11_999);
  for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1);
  const slow = (await (await pending).json()) as RecommendBody;
  assert.deepEqual(slow.telemetry.attempts.map((a) => [a.model, a.outcome]), [[PRIMARY_MODEL, 'error'], [FALLBACK_MODEL, 'ok']]);

  // Cooling down: one call on the fallback, no wait for the primary.
  calls = [];
  const next = (await (await worker.fetch(post('/api/ai/recommend', recommendInput(12), '198.51.100.12'), env)).json()) as RecommendBody;
  assert.deepEqual(next.telemetry.attempts.map((a) => [a.model, a.outcome]), [[FALLBACK_MODEL, 'ok']]);
  assert.equal(calls.length, 1);
});

test('every AI endpoint asks the primary model for low thinking and leaves room for the answer', async (t) => {
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  mockGemini({ primary: RECOMMENDATION });
  const mocked = globalThis.fetch;
  const configs: { thinkingConfig?: { thinkingLevel?: string }; maxOutputTokens?: number }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes(PRIMARY_MODEL)) configs.push((JSON.parse(String(init?.body)) as { generationConfig: (typeof configs)[number] }).generationConfig);
    return mocked(input, init);
  }) as typeof fetch;
  const metric = { throughputTps: 77, p99LatencyMs: 7, payloadBytes: 7 };
  await worker.fetch(post('/api/ai/recommend', recommendInput(13), '198.51.100.13'), env);
  await worker.fetch(post('/api/ai/consult', { messages: [{ role: 'user', content: '주문 이벤트용 메시지 큐를 추천해 주세요' }] }, '198.51.100.13'), env);
  await (await worker.fetch(post('/api/ai/diagnose', { kafka: metric, redisStreams: metric, rabbitmq: metric }, '198.51.100.13'), env)).text();
  assert.deepEqual(configs.map((c) => [c.thinkingConfig?.thinkingLevel, c.maxOutputTokens]), Array(3).fill(['LOW', 8192]));
});

test('recommend: rejects model output that fails the Zod schema (unknown broker, no evidence)', async () => {
  mockGemini({ fallback: { recommendedBroker: 'NATS', confidenceScore: 3 } });
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: 7, strictOrdering: false, messageLossTolerance: 'low', opsOverhead: 'minimal' }, '198.51.100.2'), env);
  assert.equal(res.status, 502);
  assert.ok(res.headers.get('X-RateLimit-Remaining'));
  globalThis.fetch = realFetch;
});

test('recommend: rejects evidence that cites a fact id outside the table', async () => {
  mockGemini({ fallback: { ...RECOMMENDATION, evidence: [{ factId: 'made.up.fact', claim: 'x' }, RECOMMENDATION.evidence[0]] } });
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: 8, strictOrdering: false, messageLossTolerance: 'low', opsOverhead: 'minimal' }, '198.51.100.8'), env);
  assert.equal(res.status, 502);
  globalThis.fetch = realFetch;
});

test('recommend: 400 on invalid input', async () => {
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: -1 }, '198.51.100.3'), env);
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT));
});

test('diagnose: streams meta/delta/grounding/done, then replays the same numbers from cache', async () => {
  mockGemini();
  const ip = '198.51.100.4';
  const metric = { throughputTps: 1800, p99LatencyMs: 30, payloadBytes: 256 };
  const input = { kafka: metric, redisStreams: metric, rabbitmq: { ...metric, p99LatencyMs: 513 } };
  const res = await worker.fetch(post('/api/ai/diagnose', input, ip), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Type') ?? '', /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /event: meta/);
  assert.match(text, /event: delta\ndata: \{"text":"RabbitMQ의 p99가 "\}/);
  assert.match(text, /event: grounding\ndata: \{"status":"verified","checkedClaims":2,"ungrounded":\[\],"citedFacts":2,"totalInputs":3\}/);
  const done = JSON.parse(/event: done\ndata: (.*)/.exec(text)![1]) as { telemetry: { cache: string; ttftMs: number; tokens: { total: number } } };
  assert.equal(done.telemetry.cache, 'MISS');
  assert.equal(done.telemetry.tokens.total, 1150);
  assert.ok(done.telemetry.ttftMs >= 0);

  calls = [];
  const hit = await worker.fetch(post('/api/ai/diagnose', input, ip), env);
  const replay = await hit.text();
  assert.equal(calls.length, 0);
  assert.equal(hit.headers.get('X-AI-Cache'), 'HIT');
  assert.equal(hit.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  assert.match(replay, /"cached":true/);
  assert.match(replay, /513ms로 가장 큽니다/);
  globalThis.fetch = realFetch;
});

test('diagnose: flags numbers that are not in the submitted metrics', async () => {
  mockGemini({ chunks: ['Kafka p99는 ', '7.5ms까지 줄일 수 있고 `linger.ms=20` 권장'] });
  const metric = { throughputTps: 900, p99LatencyMs: 44, payloadBytes: 256 };
  const res = await worker.fetch(post('/api/ai/diagnose', { kafka: metric, redisStreams: metric, rabbitmq: metric }, '198.51.100.9'), env);
  const text = await res.text();
  const g = JSON.parse(/event: grounding\ndata: (.*)/.exec(text)![1]) as { status: string; ungrounded: { text: string }[] };
  assert.equal(g.status, 'flagged');
  // The backticked config value is a suggestion, not a measurement, so only 7.5ms is flagged.
  assert.deepEqual(g.ungrounded.map((u) => u.text), ['7.5ms']);
  globalThis.fetch = realFetch;
});

test(`daily limit: the ${AI_DAILY_LIMIT + 1}th LLM call from one IP gets 429`, async () => {
  mockGemini();
  const ip = '198.51.100.5';
  // Different numbers each time so no request is served from cache.
  const input = (i: number) => {
    const metric = { throughputTps: i + 1, p99LatencyMs: 1, payloadBytes: 1 };
    return { kafka: metric, redisStreams: metric, rabbitmq: metric };
  };
  for (let i = 0; i < AI_DAILY_LIMIT; i += 1) {
    const ok = await worker.fetch(post('/api/ai/diagnose', input(i), ip), env);
    assert.equal(ok.status, 200);
    await ok.text();
  }
  const blocked = await worker.fetch(post('/api/ai/diagnose', input(999), ip), env);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('X-RateLimit-Remaining'), '0');
  globalThis.fetch = realFetch;
});

const recommendInput = (expectedTps: number) => ({ expectedTps, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'dedicated' });

test('daily limit: parallel requests from one IP cannot slip past it', async () => {
  mockGemini({ primary: RECOMMENDATION });
  const own = { ...env, AI_BUDGET: memoryBudget() };
  const res = await Promise.all(Array.from({ length: 30 }, (_, i) => worker.fetch(post('/api/ai/recommend', recommendInput(20_000 + i), '198.51.100.60'), own)));
  assert.equal(res.filter((r) => r.status === 200).length, AI_DAILY_LIMIT);
  assert.equal(res.filter((r) => r.status === 429).length, 30 - AI_DAILY_LIMIT);
  assert.equal(calls.length, AI_DAILY_LIMIT);
  globalThis.fetch = realFetch;
});

test('site cap: rotating IPs cannot push Gemini calls past it, fallbacks included', async () => {
  // Primary 404s, so every answer costs two calls.
  mockGemini();
  const own = { ...env, AI_BUDGET: memoryBudget() };
  let last: Response | null = null;
  for (let i = 0; i < AI_DAILY_CALL_CAP; i += 1) last = await worker.fetch(post('/api/ai/recommend', recommendInput(30_000 + i), `203.0.113.${i}`), own);
  assert.equal(calls.length, AI_DAILY_CALL_CAP);
  assert.equal(last!.status, 429);
  assert.equal(((await last!.json()) as { error: string }).error, 'AI_SITE_DAILY_CAP');
  const quota = await worker.fetch(new Request('https://krr-pulse.example.com/api/ai/quota', { headers: { 'user-agent': UA, 'cf-connecting-ip': '203.0.113.250' } }), own);
  assert.equal(quota.headers.get('X-RateLimit-Remaining'), '0');
  globalThis.fetch = realFetch;
});

test('fail closed: no Gemini call when the usage counters are missing or broken', async () => {
  mockGemini({ primary: RECOMMENDATION });
  const broken = { getByName: () => { throw new Error('durable object unavailable'); } };
  for (const AI_BUDGET of [undefined, broken]) {
    const res = await worker.fetch(post('/api/ai/recommend', recommendInput(40_000), '198.51.100.61'), { ...env, AI_BUDGET });
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { error: string }).error, 'AI_BUDGET_UNAVAILABLE');
  }
  assert.equal(calls.length, 0);
  globalThis.fetch = realFetch;
});

test('preAnalysis: names the latency and throughput outliers deterministically', async () => {
  const { preAnalysis } = await import('./ai.ts');
  const m = (t: number, p: number) => ({ throughputTps: t, p99LatencyMs: p, payloadBytes: 256 });
  assert.match(preAnalysis({ kafka: m(1788, 40.9), redisStreams: m(1800, 29.4), rabbitmq: m(1744, 513.2) }).join('\n'), /P99 지연 이상치: RabbitMQ 513.2ms/);
  assert.match(preAnalysis({ kafka: m(1780, 42), redisStreams: m(210, 35), rabbitmq: m(1740, 60) }).join('\n'), /처리량 이상치: Redis Streams 210 TPS/);
  assert.match(preAnalysis({ kafka: m(0, 0), redisStreams: m(0, 0), rabbitmq: m(0, 0) }).join('\n'), /측정이 실패/);
});

interface ConsultBody {
  status: 'off_topic' | 'need_info' | 'recommend';
  reply: string;
  blockedByGuard?: boolean;
  guardReason?: string;
  followUpQuestions?: string[];
  quickReplies?: string[];
  estimatedWorkload?: { expectedTps: number; strictOrdering: boolean; messageLossTolerance: string; opsOverhead: string; assumptions: string };
  recommendation?: RecommendBody['recommendation'];
  grounding?: RecommendBody['grounding'];
  model: string | null;
  cached: boolean;
  telemetry: { cache: string; tokens: { total: number } | null; endpoint: string };
}

test('consult: 0-token precheck blocks obvious off-topic queries without calling LLM or deducting quota', async () => {
  mockGemini();
  const res = await worker.fetch(post('/api/ai/consult', { messages: [{ role: 'user', content: '오늘 점심 뭐 먹지?' }] }, '198.51.100.31'), env);
  assert.equal(res.status, 200);
  const body = (await res.json()) as ConsultBody;
  assert.equal(body.status, 'off_topic');
  assert.equal(body.blockedByGuard, true);
  assert.equal(body.model, null);
  assert.equal(body.telemetry.tokens, null);
  assert.equal(calls.length, 0);
  assert.equal(res.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT));
  globalThis.fetch = realFetch;
});

test('consult: LLM marks unrelated backend-sounding query as off_topic and deducts quota once', async () => {
  mockGemini({
    primary: {
      status: 'off_topic',
      reply: '이 상담은 메시지 브로커 아키텍처 추천 전용입니다.',
      followUpQuestions: null,
      quickReplies: null,
      estimatedWorkload: null,
      recommendation: null,
    },
  });
  const res = await worker.fetch(
    post('/api/ai/consult', { messages: [{ role: 'user', content: '리액트 useEffect 의존성 배열 문법 설명해줘' }] }, '198.51.100.32'),
    env,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as ConsultBody;
  assert.equal(body.status, 'off_topic');
  assert.notEqual(body.blockedByGuard, true);
  assert.equal(calls.length, 1);
  assert.equal(res.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  globalThis.fetch = realFetch;
});

test('consult: returns need_info with followUpQuestions and quickReplies when input is sparse', async () => {
  mockGemini({
    primary: {
      status: 'need_info',
      reply: '적합한 브로커를 고르기 위해 두 가지만 더 알려 주세요.',
      followUpQuestions: ['피크 시간대 예상 주문 수나 동시 접속자 규모가 어느 정도인가요?', '메시지 유실을 절대 허용할 수 없나요?'],
      quickReplies: ['주문/결제라 유실 불가', '초당 수백 건 이하 소규모', '이미 Redis 운영 중'],
      estimatedWorkload: null,
      recommendation: null,
    },
  });
  const res = await worker.fetch(
    post('/api/ai/consult', { messages: [{ role: 'user', content: '신규 쇼핑몰 백엔드에 메시지 큐를 도입하려는데 뭘 쓰면 좋을까요?' }] }, '198.51.100.33'),
    env,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as ConsultBody;
  assert.equal(body.status, 'need_info');
  assert.equal(body.followUpQuestions?.length, 2);
  assert.equal(body.quickReplies?.length, 3);
  globalThis.fetch = realFetch;
});

test('consult: returns recommend with server facts, passes grounding with user numbers, and serves 2nd call from cache', async () => {
  const consultRec = {
    ...RECOMMENDATION,
    summary: '피크 2,000 TPS와 하루 주문 5만 건 규모에서 유실 불가 조건을 만족하려면 Kafka가 맞습니다.',
  };
  mockGemini({
    primary: {
      status: 'recommend',
      reply: '말씀하신 규모와 조건을 기준으로 Apache Kafka를 추천합니다.',
      estimatedWorkload: {
        expectedTps: 2000,
        strictOrdering: true,
        messageLossTolerance: 'none',
        opsOverhead: 'moderate',
        assumptions: '오픈 시 2만 명 동시 접속 기준 피크 2,000 TPS로 추산했습니다.',
      },
      recommendation: consultRec,
    },
  });
  const payload = {
    messages: [{ role: 'user', content: '티켓팅 사이트 개발 중이며 하루 주문 5만 건, 피크 2만 명 접속 시 2,000 TPS 예상합니다.' }],
  };
  const ip = '198.51.100.34';
  const first = await worker.fetch(post('/api/ai/consult', payload, ip), env);
  assert.equal(first.status, 200);
  const a = (await first.json()) as ConsultBody;
  assert.equal(a.status, 'recommend');
  assert.equal(a.cached, false);
  assert.equal(a.grounding?.status, 'verified');
  assert.equal(a.estimatedWorkload?.expectedTps, 2000);
  assert.deepEqual(
    a.recommendation?.evidence.map((e) => [e.factId, e.fact.value, e.fact.unit]),
    [['race.kafka.tps', 51958, 'TPS'], ['k6.kafka.p95', 40.9, 'ms']],
  );
  assert.equal(first.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));

  calls = [];
  const second = await worker.fetch(post('/api/ai/consult', payload, ip), env);
  assert.equal(second.status, 200);
  const b = (await second.json()) as ConsultBody;
  assert.equal(b.cached, true);
  assert.equal(calls.length, 0);
  assert.equal(second.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  globalThis.fetch = realFetch;
});

test('consult: rejects conversations exceeding 4 user turns with 400', async () => {
  const res = await worker.fetch(
    post(
      '/api/ai/consult',
      {
        messages: [
          { role: 'user', content: '질문 1입니다 메시지 큐 추천' },
          { role: 'assistant', content: '답변 1' },
          { role: 'user', content: '질문 2입니다' },
          { role: 'assistant', content: '답변 2' },
          { role: 'user', content: '질문 3입니다' },
          { role: 'assistant', content: '답변 3' },
          { role: 'user', content: '질문 4입니다' },
          { role: 'assistant', content: '답변 4' },
          { role: 'user', content: '질문 5입니다' },
        ],
      },
      '198.51.100.35',
    ),
    env,
  );
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT));
});

