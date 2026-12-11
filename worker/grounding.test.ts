import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAllowed, checkGrounding, countCitations, extractClaims, factNumbers, isGrounded } from './grounding.ts';

test('extractClaims: reads number + unit claims and ignores ids, percentiles and code', () => {
  const claims = extractClaims('RabbitMQ p99는 513.2ms, Kafka는 1,788 TPS. 5만 TPS 목표. `linger.ms=20ms` 와 x-max-length 1000은 무시. 3.46초, 12%');
  assert.deepEqual(
    claims.map((c) => [c.value, c.unit]),
    [[513.2, 'ms'], [1788, 'TPS'], [50000, 'TPS'], [3.46, '초'], [12, '%']],
  );
});

test('isGrounded: tolerates rounding and converts seconds ↔ ms', () => {
  const allowed = factNumbers();
  assert.ok(isGrounded({ text: '41ms', value: 41, unit: 'ms' }, allowed)); // 40.9
  assert.ok(isGrounded({ text: '0.51초', value: 0.513, unit: '초' }, allowed)); // 513.2ms
  assert.ok(!isGrounded({ text: '0.8ms', value: 0.8, unit: 'ms' }, allowed));
});

test('checkGrounding: differences between allowed numbers count as grounded', () => {
  const allowed = buildAllowed([{ value: 513.2, unit: 'ms' }, { value: 40.9, unit: 'ms' }]);
  const report = checkGrounding([{ field: 'x', text: 'RabbitMQ가 472.3ms 더 느리고, 999ms는 근거 없음' }], allowed, 0);
  assert.equal(report.status, 'flagged');
  assert.deepEqual(report.ungrounded.map((u) => u.text), ['999ms']);
});

test('countCitations: counts distinct input numbers mentioned', () => {
  const n = countCitations('Kafka 1,788 TPS, RabbitMQ 513.2ms', [
    { value: 1788, unit: 'TPS' },
    { value: 513.2, unit: 'ms' },
    { value: 29.4, unit: 'ms' },
  ]);
  assert.equal(n, 2);
});

test('extractClaims: a number wrapped in backticks is still checked', () => {
  const claims = extractClaims('RabbitMQ P99 `513.2` ms, Redis `1,800` TPS, 설정 `batch.size=65536`');
  assert.deepEqual(claims.map((c) => [c.value, c.unit]), [[513.2, 'ms'], [1800, 'TPS']]);
});
