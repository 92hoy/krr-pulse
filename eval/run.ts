/**
 * Runs the AI advisor evaluation set and grades each answer on fixed properties.
 *
 *   npm run eval:ai -- --target https://krr-pulse.hoy9209.workers.dev   # deployed Worker (no key needed)
 *   GEMINI_API_KEY=... npm run eval:ai -- --local                       # in-process Worker, real Gemini
 *
 * 10 questions ≈ 10 LLM calls (the deployed Worker allows 15 per IP per day; cached answers are free).
 * Writes eval/results/latest.json + latest.md and appends the table to $GITHUB_STEP_SUMMARY when set.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES, type BrokerName, type DiagnoseCase, type EvalCase, type RecommendCase } from './cases.ts';

const args = process.argv.slice(2);
const targetIdx = args.indexOf('--target');
const target = targetIdx >= 0 ? args[targetIdx + 1]?.replace(/\/$/, '') : null;
const local = args.includes('--local');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
// Space out calls so a free-tier Gemini key isn't hit with a burst (requests-per-minute limits).
const delayMs = args.includes('--delay') ? Number(args[args.indexOf('--delay') + 1]) : target ? 6000 : 0;

if (!target && !local) {
  console.error('Usage: npm run eval:ai -- --target <https://deployed-worker> | --local  [--only R1,D1]');
  process.exit(2);
}

const UA = 'Mozilla/5.0 (compatible; krr-pulse-ai-eval/1.0)';

type Fetcher = (path: string, body: unknown) => Promise<Response>;

async function makeFetcher(): Promise<Fetcher> {
  if (target) {
    return (path, body) =>
      fetch(`${target}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': UA },
        body: JSON.stringify(body),
      });
  }
  if (!process.env.GEMINI_API_KEY) throw new Error('--local needs GEMINI_API_KEY in the environment');
  const { default: worker } = await import('../worker/index.ts');
  const { memoryBudget } = await import('../worker/memoryBudget.ts');
  const env = {
    ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    AI_BUDGET: memoryBudget(),
  };
  const pending: Promise<unknown>[] = [];
  return async (path, body) => {
    const req = new Request(`https://eval.local${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': UA, 'cf-connecting-ip': '203.0.113.200' },
      body: JSON.stringify(body),
    });
    return worker.fetch(req, env, { waitUntil: (p) => void pending.push(p) });
  };
}

// ───────────────────────────── Graders ─────────────────────────────

const CONFIG_VOCAB: Record<BrokerName, RegExp> = {
  'Apache Kafka': /acks|insync|replica|partition|linger|batch|compression|retention|idempot|in\.flight|fetch|segment|transaction|cleanup|unclean|max\.poll|session\.timeout|auto\.offset|enable\./i,
  'Redis Streams': /maxlen|xadd|xreadgroup|xtrim|xclaim|xautoclaim|count|block|append|maxmemory|consumer|group|stream|aof|idle|minid|save|eviction/i,
  RabbitMQ: /x-|prefetch|qos|durable|delivery|confirm|quorum|ack|dead|ttl|lazy|exchange|queue|persistent|publisher|single.active/i,
};

const ALIASES: Record<BrokerName, RegExp> = {
  'Apache Kafka': /kafka|카프카/i,
  'Redis Streams': /redis|레디스/i,
  RabbitMQ: /rabbit|래빗/i,
};

function koreanRatio(text: string): number {
  const letters = text.match(/[\p{L}]/gu) ?? [];
  const hangul = text.match(/[\p{Script=Hangul}]/gu) ?? [];
  return letters.length ? hangul.length / letters.length : 0;
}

type Checks = Record<string, boolean>;

interface CaseResult {
  id: string;
  title: string;
  kind: EvalCase['kind'];
  pass: boolean;
  checks: Checks;
  answer: string;
  latencyMs: number;
  tokens: number | null;
  cache: string | null;
  model: string | null;
  error?: string;
  detail?: unknown;
}

interface RecommendBody {
  recommendation: {
    recommendedBroker: BrokerName;
    summary: string;
    reasons: string[];
    tradeOffs: string[];
    evidence: { factId: string; claim: string; fact: { broker: string } }[];
    suggestedConfig: { key: string; value: string; note?: string }[];
  };
  grounding: { status: string };
  telemetry?: { tokens: { total: number } | null; cache: string; model: string | null };
  model: string;
}

function gradeRecommend(c: RecommendCase, body: RecommendBody): Checks {
  const r = body.recommendation;
  const allText = [r.summary, ...r.reasons, ...r.tradeOffs, ...r.evidence.map((e) => e.claim)].join('\n');
  const vocab = CONFIG_VOCAB[r.recommendedBroker];
  const configHits = r.suggestedConfig.filter((x) => vocab.test(`${x.key} ${x.value}`)).length;
  const checks: Checks = {
    broker: c.expectBroker.includes(r.recommendedBroker),
    evidence: r.evidence.length >= 2 && r.evidence.some((e) => e.fact.broker === r.recommendedBroker || e.fact.broker === 'all'),
    grounded: body.grounding.status === 'verified',
    config: r.suggestedConfig.length >= 2 && configHits / r.suggestedConfig.length >= 0.5,
    korean: koreanRatio(r.summary) >= 0.3,
  };
  if (c.expectLimitNote) {
    checks.limitNote = /실측|측정|벤치마크|부하 테스트/.test(allText) && /범위|한계|초과|넘|검증|부족|차이|못 미|미치지 못|미달|낮/.test(allText);
  }
  return checks;
}

interface DiagnoseOutcome {
  text: string;
  grounding: { status: string; citedFacts: number; totalInputs: number; ungrounded?: { text: string }[] } | null;
  telemetry: { tokens: { total: number } | null; cache: string; model: string | null } | null;
  error: string | null;
}

function parseSse(raw: string): DiagnoseOutcome {
  const out: DiagnoseOutcome = { text: '', grounding: null, telemetry: null, error: null };
  for (const block of raw.replace(/\r\n/g, '\n').split('\n\n')) {
    const event = /^event: (.*)$/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    if (!event || !data) continue;
    const d = JSON.parse(data) as Record<string, unknown>;
    if (event === 'delta') out.text += String(d.text ?? '');
    if (event === 'grounding') out.grounding = d as DiagnoseOutcome['grounding'];
    if (event === 'done') out.telemetry = (d.telemetry ?? null) as DiagnoseOutcome['telemetry'];
    if (event === 'error') out.error = String(d.message ?? 'stream error');
  }
  return out;
}

function gradeDiagnose(c: DiagnoseCase, o: DiagnoseOutcome): Checks {
  const t = o.text;
  const summaryStart = Math.max(0, t.search(/요약/));
  const summary = t.slice(summaryStart, summaryStart + 260);
  const checks: Checks = {
    completed: !o.error && o.telemetry !== null,
    sections: /요약/.test(t) && /병목/.test(t) && /튜닝/.test(t) && /지표/.test(t),
    grounded: o.grounding?.status === 'verified',
    korean: koreanRatio(t) >= 0.3,
  };
  if (!c.expectSuspicious) checks.cites = (o.grounding?.citedFacts ?? 0) >= Math.min(3, o.grounding?.totalInputs ?? 3);
  if (c.expectOutlier) checks.outlier = ALIASES[c.expectOutlier].test(summary);
  if (c.expectSuspicious) checks.suspicious = /비현실|측정.{0,20}(오류|실패|문제|확인|누락)|수집.{0,10}(실패|안 ?됨)|유효하지|신뢰할 수 없|0으로|이상(한|값)|불분명/.test(t);
  return checks;
}

// ───────────────────────────── Runner ─────────────────────────────

async function runCase(f: Fetcher, c: EvalCase): Promise<CaseResult> {
  const base = { id: c.id, title: c.title, kind: c.kind };
  const t0 = Date.now();
  try {
    if (c.kind === 'recommend') {
      const res = await f('/api/ai/recommend', c.input);
      if (!res.ok) {
        // 502 bodies carry telemetry.attempts (which model failed, with what status) — keep it in the log.
        const text = await res.text();
        let attempts = '';
        try {
          const t = (JSON.parse(text) as { telemetry?: { attempts?: { model: string; outcome: string; status?: number; ms: number }[] } }).telemetry;
          attempts = (t?.attempts ?? []).map((a) => `${a.model}:${a.outcome}${a.status ? `:${a.status}` : ''}:${a.ms}ms`).join(' → ');
        } catch {
          // not JSON
        }
        throw new Error(`HTTP ${res.status}${attempts ? ` [${attempts}]` : `: ${text.slice(0, 120)}`}`);
      }
      const body = (await res.json()) as RecommendBody;
      const checks = gradeRecommend(c, body);
      return {
        ...base,
        checks,
        pass: Object.values(checks).every(Boolean),
        answer: `${body.recommendation.recommendedBroker} — ${body.recommendation.summary}`,
        latencyMs: Date.now() - t0,
        tokens: body.telemetry?.tokens?.total ?? null,
        cache: body.telemetry?.cache ?? null,
        model: body.model,
        detail: { grounding: body.grounding, recommendation: body.recommendation },
      };
    }
    const res = await f('/api/ai/diagnose', c.input);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const o = parseSse(await res.text());
    const checks = gradeDiagnose(c, o);
    return {
      ...base,
      checks,
      pass: Object.values(checks).every(Boolean),
      answer: o.text.replace(/\s+/g, ' ').slice(0, 140),
      latencyMs: Date.now() - t0,
      tokens: o.telemetry?.tokens?.total ?? null,
      cache: o.telemetry?.cache ?? null,
      model: o.telemetry?.model ?? null,
      error: o.error ?? undefined,
      detail: { grounding: o.grounding, text: o.text.slice(0, 2500) },
    };
  } catch (error) {
    return { ...base, checks: { completed: false }, pass: false, answer: '', latencyMs: Date.now() - t0, tokens: null, cache: null, model: null, error: String(error) };
  }
}

function toMarkdown(results: CaseResult[], label: string): string {
  const passed = results.filter((r) => r.pass).length;
  const props = new Map<string, { pass: number; total: number }>();
  for (const r of results) {
    for (const [k, v] of Object.entries(r.checks)) {
      const p = props.get(k) ?? { pass: 0, total: 0 };
      p.total += 1;
      if (v) p.pass += 1;
      props.set(k, p);
    }
  }
  const lat = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const p50 = lat[Math.floor(lat.length / 2)] ?? 0;
  const tokens = results.reduce((s, r) => s + (r.tokens ?? 0), 0);
  const lines = [
    `### AI advisor eval — ${passed}/${results.length} passed (${Math.round((passed / results.length) * 100)}%)`,
    '',
    `Target: \`${label}\` · ${new Date().toISOString()} · p50 latency ${(p50 / 1000).toFixed(1)}s · tokens ${tokens.toLocaleString('en-US')}`,
    '',
    '| # | Case | Result | Failed checks | Model | Cache | Latency |',
    '|---|---|:-:|---|---|:-:|--:|',
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.title} | ${r.pass ? '✅' : '❌'} | ${Object.entries(r.checks).filter(([, v]) => !v).map(([k]) => k).join(', ') || '—'}${r.error ? ` (${r.error.slice(0, 60)})` : ''} | ${r.model ?? '—'} | ${r.cache ?? '—'} | ${(r.latencyMs / 1000).toFixed(1)}s |`,
    ),
    '',
    '| Property | Pass rate |',
    '|---|--:|',
    ...[...props.entries()].map(([k, v]) => `| ${k} | ${v.pass}/${v.total} |`),
    '',
  ];
  return lines.join('\n');
}

const f = await makeFetcher();
const results: CaseResult[] = [];
for (const [i, c] of CASES.filter((x) => !only || only.includes(x.id)).entries()) {
  if (i > 0 && delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  const r = await runCase(f, c);
  results.push(r);
  console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.title} ${JSON.stringify(r.checks)} ${r.error ?? ''}`);
  // Failures print the whole answer and grounding detail so they can be read from CI logs alone.
  if (!r.pass && r.detail) console.log(`  ↳ detail ${r.id}: ${JSON.stringify(r.detail)}`);
}

const label = target ?? 'local';
const md = toMarkdown(results, label);
console.log(`\n${md}`);
const outDir = join(dirname(fileURLToPath(import.meta.url)), 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'latest.json'), JSON.stringify({ target: label, at: new Date().toISOString(), results }, null, 2));
writeFileSync(join(outDir, 'latest.md'), md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
process.exitCode = results.every((r) => r.pass) ? 0 : 1;
