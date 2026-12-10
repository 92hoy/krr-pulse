import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { type Env } from './index.ts';
import { AI_DAILY_LIMIT, FALLBACK_MODEL, PRIMARY_MODEL } from './ai.ts';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const env: Env = {
  ASSETS: { fetch: async () => new Response('ok') },
  RATE_LIMITER: { limit: async () => ({ success: true }) },
  GEMINI_API_KEY: 'test-key',
};

const RECOMMENDATION = {
  recommendedBroker: 'Apache Kafka',
  confidenceScore: 86,
  summary: '고처리량과 순서 보장이 함께 필요해 Kafka가 맞습니다.',
  reasons: ['파티션 단위 순서 보장', '디스크 로그 기반 내구성'],
  tradeOffs: ['운영 복잡도'],
  suggestedConfig: [
    { key: 'acks', value: 'all' },
    { key: 'min.insync.replicas', value: '2' },
  ],
};

let calls: string[] = [];
const realFetch = globalThis.fetch;

/** Fake Gemini REST: the primary model 404s so the fallback path is exercised. */
function mockGemini(body: unknown = RECOMMENDATION) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (url.includes(PRIMARY_MODEL)) {
      return new Response(JSON.stringify({ error: { code: 404, message: 'model not found', status: 'NOT_FOUND' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('streamGenerateContent')) {
      const chunks = ['## 한 줄 요약\n', 'RabbitMQ의 p99가 ', '가장 큽니다.'];
      const sse = chunks
        .map((t) => `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] })}\r\n\r\n`)
        .join('');
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response(
      JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(body) }] }, finishReason: 'STOP' }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;
}

function post(path: string, body: unknown, ip: string) {
  return new Request(`https://krr-pulse.example.com${path}`, {
    method: 'POST',
    headers: { 'user-agent': UA, 'cf-connecting-ip': ip, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('recommend: falls back, validates with Zod, then serves the 2nd identical request from cache', async () => {
  mockGemini();
  const ip = '198.51.100.1';
  const first = await worker.fetch(post('/api/ai/recommend', { expectedTps: 50000, strictOrdering: true, messageLossTolerance: 'none', opsOverhead: 'dedicated' }, ip), env);
  assert.equal(first.status, 200);
  const a = (await first.json()) as { model: string; cached: boolean; recommendation: { recommendedBroker: string } };
  assert.equal(a.cached, false);
  assert.equal(a.model, FALLBACK_MODEL);
  assert.equal(a.recommendation.recommendedBroker, 'Apache Kafka');
  assert.equal(first.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  assert.ok(calls.some((u) => u.includes(PRIMARY_MODEL)) && calls.some((u) => u.includes(FALLBACK_MODEL)));

  // Same input with keys in another order → same hash → cache hit, no LLM call, quota untouched.
  calls = [];
  const second = await worker.fetch(post('/api/ai/recommend', { opsOverhead: 'dedicated', messageLossTolerance: 'none', strictOrdering: true, expectedTps: 50000 }, ip), env);
  const b = (await second.json()) as { cached: boolean; model: string };
  assert.equal(b.cached, true);
  assert.equal(b.model, FALLBACK_MODEL);
  assert.equal(calls.length, 0);
  assert.equal(second.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT - 1));
  globalThis.fetch = realFetch;
});

test('recommend: rejects model output that fails the Zod schema', async () => {
  mockGemini({ recommendedBroker: 'NATS', confidenceScore: 3 });
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: 7, strictOrdering: false, messageLossTolerance: 'low', opsOverhead: 'minimal' }, '198.51.100.2'), env);
  assert.equal(res.status, 502);
  assert.ok(res.headers.get('X-RateLimit-Remaining'));
  globalThis.fetch = realFetch;
});

test('recommend: 400 on invalid input', async () => {
  const res = await worker.fetch(post('/api/ai/recommend', { expectedTps: -1 }, '198.51.100.3'), env);
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('X-RateLimit-Remaining'), String(AI_DAILY_LIMIT));
});

test('diagnose: streams SSE meta/delta/done events', async () => {
  mockGemini();
  const metric = { throughputTps: 1800, p99LatencyMs: 30, payloadBytes: 256 };
  const res = await worker.fetch(post('/api/ai/diagnose', { kafka: metric, redisStreams: metric, rabbitmq: { ...metric, p99LatencyMs: 513 } }, '198.51.100.4'), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Type') ?? '', /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /event: meta/);
  assert.match(text, /event: delta\ndata: \{"text":"RabbitMQ의 p99가 "\}/);
  assert.match(text, /event: done/);
  globalThis.fetch = realFetch;
});

test(`daily limit: the ${AI_DAILY_LIMIT + 1}th LLM call from one IP gets 429`, async () => {
  mockGemini();
  const ip = '198.51.100.5';
  const metric = { throughputTps: 1, p99LatencyMs: 1, payloadBytes: 1 };
  for (let i = 0; i < AI_DAILY_LIMIT; i += 1) {
    const ok = await worker.fetch(post('/api/ai/diagnose', { kafka: metric, redisStreams: metric, rabbitmq: metric }, ip), env);
    assert.equal(ok.status, 200);
    await ok.text();
  }
  const blocked = await worker.fetch(post('/api/ai/diagnose', { kafka: metric, redisStreams: metric, rabbitmq: metric }, ip), env);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('X-RateLimit-Remaining'), '0');
  globalThis.fetch = realFetch;
});
