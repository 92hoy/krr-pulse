import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { type Env } from './index.ts';
import { evaluateWaf } from './security.ts';

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function makeRequest(
  path: string,
  init: RequestInit & { headers?: Record<string, string>; httpProtocol?: string } = {},
): Request {
  const headers = new Headers({
    'user-agent': BROWSER_UA,
    'cf-connecting-ip': '203.0.113.10',
    ...init.headers,
  });
  const req = new Request(`https://krr-pulse.hoy9209.workers.dev${path}`, {
    method: init.method ?? 'GET',
    headers,
  });
  if (init.httpProtocol) {
    Object.defineProperty(req, 'cf', {
      value: { httpProtocol: init.httpProtocol },
      configurable: true,
    });
  }
  return req;
}

function makeEnv(rateLimitAllowed = true): Env {
  return {
    ASSETS: {
      async fetch() {
        return new Response('<html><body>ok</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
    RATE_LIMITER: {
      async limit() {
        return { success: rateLimitAllowed };
      },
    },
    GEMINI_API_KEY: '',
  };
}

test('WAF-01: blocks disallowed HTTP methods', () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const decision = evaluateWaf(makeRequest('/', { method }));
    assert.equal(decision.blocked, true);
    assert.equal(decision.ruleId, 'WAF-01-METHOD');
    assert.equal(decision.status, 405);
  }
});

test('WAF-01: allows POST only on the AI advisor endpoints', () => {
  for (const path of ['/api/ai/recommend', '/api/ai/consult', '/api/ai/diagnose']) {
    assert.equal(evaluateWaf(makeRequest(path, { method: 'POST' })).blocked, false, `expected POST ${path} to pass`);
  }
  for (const path of ['/api/ai/quota', '/api/ai/recommend/x', '/api/ai/consult/x', '/api/health']) {
    const decision = evaluateWaf(makeRequest(path, { method: 'POST' }));
    assert.equal(decision.blocked, true, `expected POST ${path} to be blocked`);
    assert.equal(decision.ruleId, 'WAF-01-METHOD');
  }
});

test('WAF-02: blocks sensitive files and vulnerability scanner paths', () => {
  const paths = ['/.env', '/.git/config', '/wp-admin/index.php', '/phpmyadmin/', '/backup.sql', '/config.php'];
  for (const path of paths) {
    const decision = evaluateWaf(makeRequest(path));
    assert.equal(decision.blocked, true, `expected ${path} to be blocked`);
    assert.equal(decision.ruleId, 'WAF-02-SENSITIVE-PATH');
    assert.equal(decision.status, 403);
  }
});

test('WAF-03: blocks empty User-Agent and offensive scanner User-Agents', () => {
  const emptyUa = evaluateWaf(makeRequest('/', { headers: { 'user-agent': '' } }));
  assert.equal(emptyUa.blocked, true);
  assert.equal(emptyUa.ruleId, 'WAF-03-SCANNER-UA');

  const sqlmap = evaluateWaf(makeRequest('/', { headers: { 'user-agent': 'sqlmap/1.8.4' } }));
  assert.equal(sqlmap.blocked, true);
  assert.equal(sqlmap.ruleId, 'WAF-03-SCANNER-UA');
});

test('WAF-04: blocks path traversal, XSS, SQLi, and command injection probes', () => {
  const probes = [
    '/assets/../../etc/passwd',
    '/%252e%252e/%252e%252e/secret',
    '/?file=../../etc/passwd',
    '/?q=%3Cscript%3Ealert(1)%3C/script%3E',
    '/?id=1%20UNION%20SELECT%201,2,3',
    "/?user=' OR '1'='1",
    '/?cmd=;cat%20/etc/passwd',
  ];
  for (const probe of probes) {
    const decision = evaluateWaf(makeRequest(probe));
    assert.equal(decision.blocked, true, `expected ${probe} to be blocked`);
    assert.equal(decision.ruleId, 'WAF-04-INJECTION');
    assert.equal(decision.status, 403);
  }
});

test('WAF-05: blocks overly long URLs, HTTP/1.0, and malformed X-Forwarded-Host', () => {
  const longUrl = evaluateWaf(makeRequest(`/?q=${'a'.repeat(2100)}`));
  assert.equal(longUrl.blocked, true);
  assert.equal(longUrl.ruleId, 'WAF-05-ANOMALOUS-REQUEST');
  assert.equal(longUrl.status, 414);

  const legacyHttp = evaluateWaf(makeRequest('/', { httpProtocol: 'HTTP/1.0' }));
  assert.equal(legacyHttp.blocked, true);
  assert.equal(legacyHttp.ruleId, 'WAF-05-ANOMALOUS-REQUEST');
  assert.equal(legacyHttp.status, 403);

  const badHost = evaluateWaf(
    makeRequest('/', { headers: { 'x-forwarded-host': 'evil.com/path' } }),
  );
  assert.equal(badHost.blocked, true);
  assert.equal(badHost.ruleId, 'WAF-05-ANOMALOUS-REQUEST');
});

test('Allows valid portfolio traffic and attaches security headers', async () => {
  const validPaths = [
    '/',
    '/favicon.svg',
    '/assets/index-abc123.js',
    '/?mode=demo',
    '/?api=http://localhost:8080',
    '/api/health',
  ];

  for (const path of validPaths) {
    const res = await worker.fetch(makeRequest(path), makeEnv(true));
    assert.equal(res.status, 200, `expected ${path} to return 200`);
    assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.ok(res.headers.get('Content-Security-Policy')?.includes("default-src 'self'"));
  }
});

test('RATE-01: returns 429 Too Many Requests with Retry-After when rate limit is exceeded', async () => {
  const res = await worker.fetch(makeRequest('/'), makeEnv(false));
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('Retry-After'), '60');
  assert.equal(res.headers.get('X-RateLimit-Limit'), '120');
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, 'RATE-01-IP-LIMIT');
});
