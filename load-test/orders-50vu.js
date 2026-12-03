// 50 virtual users send 2,000 orders over HTTP, one order per request. The backend publishes each
// order to Kafka, Redis Streams and RabbitMQ; teardown waits until every broker has processed all
// of them and records completion time, average TPS and end-to-end latency per broker.
//
//   k6 run -e DELAY_MS=0 load-test/orders-50vu.js
//   k6 run -e DELAY_MS=50 load-test/orders-50vu.js
import exec from 'k6/execution';
import { check } from 'k6';
import { DELAY_MS, TOTAL, checkHealth, post, setDelay, summaryOutputs, waitAndRecord } from './lib/common.js';

export const options = {
  scenarios: {
    orders: {
      executor: 'shared-iterations',
      vus: parseInt(__ENV.VUS || '50', 10),
      iterations: TOTAL,
      maxDuration: '2m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
  setupTimeout: '30s',
  teardownTimeout: '4m',
  summaryTrendStats: ['avg', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  checkHealth();
  setDelay(DELAY_MS);
  const res = post('/api/bench/start', { totalCount: TOTAL });
  if (res.status !== 200) throw new Error(`bench start failed: ${res.status} ${res.body}`);
  return { runId: res.json('runId') };
}

export default function (data) {
  const seq = exec.scenario.iterationInTest + 1;
  const res = post('/api/bench/orders', { runId: data.runId, seq });
  check(res, { 'order accepted (202)': (r) => r.status === 202 });
}

export function teardown(data) {
  waitAndRecord(data.runId);
  setDelay(0);
}

export function handleSummary(data) {
  return summaryOutputs(data, 'orders-50vu');
}
