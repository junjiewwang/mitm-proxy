import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrafficTrend,
  countMatchOutcomes,
  countRuleTypes,
  rankScripts,
} from '../static/insights.js';

const now = Date.parse('2026-12-02T10:30:30Z');

function evt(type, time, overrides = {}) {
  return { type, time, ...overrides };
}

test('buildTrafficTrend groups known and unknown types into fixed minute buckets', () => {
  const trend = buildTrafficTrend([
    evt('match', '2026-12-02T10:29:01Z'),
    evt('match', '2026-12-02T10:29:59Z'),
    evt('forward', '2026-12-02T10:30:00Z'),
    evt('custom', '2026-12-02T10:30:02Z'),
    evt('match', '2026-12-02T09:00:00Z'),
    evt('match', 'invalid'),
  ], { minutes: 2, now });

  assert.equal(trend.buckets.length, 2);
  assert.deepEqual(trend.buckets[0].counts.match, 2);
  assert.deepEqual(trend.buckets[1].counts.forward, 1);
  assert.deepEqual(trend.buckets[1].counts.other, 1);
  assert.equal(trend.buckets[0].total, 2);
  assert.equal(trend.buckets[1].total, 2);
  assert.equal(trend.buckets[1].end, Date.parse('2026-12-02T10:31:00Z'));
});

test('buildTrafficTrend excludes future events beyond the current bucket', () => {
  const trend = buildTrafficTrend([
    evt('match', '2026-12-02T10:30:59Z'),
    evt('match', '2026-12-02T10:31:00Z'),
  ], { minutes: 1, now });
  assert.equal(trend.buckets[0].total, 1);
});

test('countRuleTypes includes match and replay only, never hosts forwarding', () => {
  const result = countRuleTypes([
    evt('match', '', { rule_type: 'proxy' }),
    evt('replay', '', { rule_type: 'script' }),
    evt('forward', '', { rule_type: 'hosts' }),
    evt('match', '', { rule_type: 'proxy' }),
    evt('match', '', { rule_type: '' }),
  ]);
  assert.deepEqual(result.map((item) => [item.id, item.value]), [
    ['proxy', 2],
    ['script', 1],
  ]);
});

test('countMatchOutcomes uses status buckets and retains no-status matches', () => {
  const result = countMatchOutcomes([
    evt('match', '', { status: 200 }),
    evt('replay', '', { status: 204 }),
    evt('match', '', { status: 302 }),
    evt('match', '', { status: 404 }),
    evt('match', '', { status: 500 }),
    evt('match', '', { status: 0, error: 'failed' }),
    evt('forward', '', { status: 200 }),
  ]);
  assert.deepEqual(result.map((item) => [item.id, item.value]), [
    ['2xx', 2],
    ['3xx', 1],
    ['4xx', 1],
    ['5xx', 1],
    ['0', 1],
  ]);
});

test('rankScripts sorts cumulative hits without mutating API data', () => {
  const scripts = [
    { id: 'a', name: 'Alpha', hits: 2, enabled: true },
    { id: 'b', name: '', hits: 8, enabled: false },
  ];
  const result = rankScripts(scripts);
  assert.deepEqual(result.map((item) => [item.name, item.hits, item.enabled]), [
    ['b', 8, false],
    ['Alpha', 2, true],
  ]);
  assert.equal(scripts[0].hits, 2);
  assert.equal(scripts[1].name, '');
});
