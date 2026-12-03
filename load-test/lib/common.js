import http from 'k6/http';
import { sleep } from 'k6';
import { Gauge } from 'k6/metrics';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
export const DELAY_MS = parseInt(__ENV.DELAY_MS || '0', 10);
export const TOTAL = parseInt(__ENV.TOTAL || '2000', 10);

const JSON_HEADERS = { headers: { 'Content-Type': 'application/json' } };
const BROKERS = ['KAFKA', 'REDIS_STREAMS', 'RABBITMQ'];

// One gauge per broker and measure, filled in teardown from /api/race/status.
const gauges = {};
for (const b of BROKERS) {
  const k = b.toLowerCase();
  gauges[b] = {
    duration: new Gauge(`${k}_completion_sec`),
    tps: new Gauge(`${k}_avg_tps`),
    p95: new Gauge(`${k}_e2e_p95_ms`),
    p99: new Gauge(`${k}_e2e_p99_ms`),
    processed: new Gauge(`${k}_processed`),
  };
}

export function post(path, body) {
  return http.post(`${BASE_URL}${path}`, JSON.stringify(body || {}), JSON_HEADERS);
}

export function checkHealth() {
  const res = http.get(`${BASE_URL}/api/health`);
  if (res.status !== 200 || res.json('status') !== 'UP') {
    throw new Error(`Backend or brokers not ready: ${res.status} ${res.body}`);
  }
}

export function setDelay(ms) {
  const res = post('/api/control/delay', { delayMs: ms });
  if (res.status !== 200) throw new Error(`delay failed: ${res.status} ${res.body}`);
}

/** Polls /api/race/status until every broker processed every order, then records the gauges. */
export function waitAndRecord(runId, timeoutSec = 180) {
  const deadline = Date.now() + timeoutSec * 1000;
  let status;
  while (Date.now() < deadline) {
    status = http.get(`${BASE_URL}/api/race/status`).json();
    if (status.runId !== runId) throw new Error(`run ${runId} was replaced by ${status.runId}`);
    if (status.state === 'FINISHED') break;
    sleep(0.2);
  }
  if (!status || status.state !== 'FINISHED') {
    throw new Error(`run ${runId} did not finish within ${timeoutSec}s: ${JSON.stringify(status)}`);
  }
  for (const b of status.brokers) {
    gauges[b.broker].duration.add(b.durationSec);
    gauges[b.broker].tps.add(b.avgTps);
    gauges[b.broker].p95.add(b.p95LatencyMs);
    gauges[b.broker].p99.add(b.p99LatencyMs);
    gauges[b.broker].processed.add(b.processedCount);
  }
  console.log(`run ${runId} (delay ${status.consumerDelayMs}ms): ` + status.brokers
    .map((b) => `${b.broker} ${b.durationSec}s ${b.avgTps} TPS p95 ${b.p95LatencyMs}ms`).join(' | '));
  return status;
}

export function summaryOutputs(data, name) {
  const out = { stdout: textSummary(data) };
  if (__ENV.RESULT_DIR) {
    out[`${__ENV.RESULT_DIR}/${name}-delay${DELAY_MS}.json`] = JSON.stringify(data, null, 2);
  }
  return out;
}

function textSummary(data) {
  const lines = [`\n${name()} delay=${DELAY_MS}ms total=${TOTAL}`];
  lines.push('broker          completion_s  avg_tps  e2e_p95_ms  e2e_p99_ms  processed');
  for (const b of BROKERS) {
    const k = b.toLowerCase();
    const v = (m) => (data.metrics[`${k}_${m}`] ? data.metrics[`${k}_${m}`].values.value : NaN);
    lines.push(`${b.padEnd(15)} ${String(v('completion_sec')).padStart(12)}  ${String(v('avg_tps')).padStart(7)}  ` +
      `${String(v('e2e_p95_ms')).padStart(10)}  ${String(v('e2e_p99_ms')).padStart(10)}  ${String(v('processed')).padStart(9)}`);
  }
  const req = data.metrics.http_req_duration;
  if (req) {
    lines.push(`http_req_duration: avg ${req.values.avg.toFixed(2)}ms p95 ${req.values['p(95)'].toFixed(2)}ms`);
  }
  const failed = data.metrics.http_req_failed;
  if (failed) lines.push(`http_req_failed: ${(failed.values.rate * 100).toFixed(2)}%`);
  return lines.join('\n') + '\n';
}

function name() {
  return __ENV.SCRIPT_NAME || 'k6';
}
