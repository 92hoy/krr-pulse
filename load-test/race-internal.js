// Triggers the dashboard's own race (backend bounded worker pool publishes 2,000 orders per broker)
// and records the result. This is the number the "2,000 orders" button produces.
//
//   k6 run -e DELAY_MS=0 -e RUNS=5 load-test/race-internal.js
import { DELAY_MS, TOTAL, checkHealth, post, setDelay, summaryOutputs, waitAndRecord } from './lib/common.js';

export const options = {
  scenarios: {
    race: { executor: 'per-vu-iterations', vus: 1, iterations: parseInt(__ENV.RUNS || '3', 10), maxDuration: '10m' },
  },
  setupTimeout: '30s',
};

export function setup() {
  checkHealth();
  setDelay(DELAY_MS);
}

export default function () {
  const res = post('/api/race/start', { totalCount: TOTAL });
  if (res.status !== 200) throw new Error(`race start failed: ${res.status} ${res.body}`);
  waitAndRecord(res.json('runId'));
}

export function teardown() {
  setDelay(0);
}

export function handleSummary(data) {
  return summaryOutputs(data, 'race-internal');
}
