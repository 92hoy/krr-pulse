import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_DAILY_CALL_CAP, AI_DAILY_LIMIT, visitorNetwork } from './aiBudget.ts';
import { memoryBudget } from './memoryBudget.ts';

test('per-visitor limit: refuses the next analysis and leaves other visitors alone', async () => {
  const b = memoryBudget().getByName('site');
  for (let i = 0; i < AI_DAILY_LIMIT; i += 1) assert.equal((await b.reserve('a')).ok, true);
  const refused = await b.reserve('a');
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.reason, 'visitor');
  assert.equal((await b.reserve('b')).ok, true);
});

test('parallel reservations never exceed the per-visitor limit', async () => {
  const b = memoryBudget().getByName('site');
  const results = await Promise.all(Array.from({ length: 40 }, () => b.reserve('a')));
  assert.equal(results.filter((r) => r.ok).length, AI_DAILY_LIMIT);
});

test('site cap: many visitors together stop at the cap, and refused requests are not counted', async () => {
  const ns = memoryBudget(() => '2026-01-01');
  const b = ns.getByName('site');
  const results = await Promise.all(Array.from({ length: AI_DAILY_CALL_CAP + 30 }, (_, i) => b.reserve(`v${i}`)));
  assert.equal(results.filter((r) => r.ok).length, AI_DAILY_CALL_CAP);
  const last = results.at(-1)!;
  assert.equal(!last.ok && last.reason, 'site');
  assert.equal(await b.takeCall(), false);
  assert.equal(ns.counters.get('2026-01-01/site'), AI_DAILY_CALL_CAP);
  assert.deepEqual(await b.peek('someone-new'), { remaining: 0, siteRemaining: 0 });
});

test('fallback calls use up the site cap', async () => {
  const b = memoryBudget().getByName('site');
  await b.reserve('a');
  assert.equal(await b.takeCall(), true);
  assert.deepEqual(await b.peek('a'), { remaining: AI_DAILY_LIMIT - 1, siteRemaining: AI_DAILY_CALL_CAP - 2 });
});

test('a new UTC day resets the limits and drops the old counters', async () => {
  let day = '2026-01-01';
  const ns = memoryBudget(() => day);
  const b = ns.getByName('site');
  for (let i = 0; i < AI_DAILY_LIMIT; i += 1) await b.reserve('a');
  day = '2026-01-02';
  assert.equal((await b.reserve('a')).ok, true);
  assert.deepEqual([...ns.counters.keys()], ['2026-01-02/site', '2026-01-02/visitor/a']);
});

test('visitorNetwork: IPv6 is grouped by /64, IPv4 is kept', () => {
  assert.equal(visitorNetwork('203.0.113.9'), '203.0.113.9');
  assert.equal(visitorNetwork('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(visitorNetwork('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(visitorNetwork('2001:0DB8:0001:0002:ffff:1:2:3'), '2001:db8:1:2::/64');
  assert.equal(visitorNetwork('2001:db8::1'), '2001:db8:0:0::/64');
  assert.notEqual(visitorNetwork('2001:db8:1:3::1'), visitorNetwork('2001:db8:1:2::1'));
});
