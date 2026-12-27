import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameMetrics } from '../src/frame-metrics.js';

test('measures browser frame cadence and preserves real WebGL counters', () => {
  const meter = createFrameMetrics({ windowMs: 100 });
  assert.equal(meter.sample(0, 0, {}), null);
  for (let i = 1; i < 5; i++) meter.sample(i * 20, 20, {});
  const s = meter.sample(100, 20, { drawCalls: 42, triangles: 12345, visibleAthletes: 10 });
  assert.equal(s.fps, 50);
  assert.equal(s.frameP95Ms, 20);
  assert.equal(s.drawCalls, 42);
  assert.equal(s.triangles, 12345);
  assert.equal(s.athletes, 10);
  assert.ok(Object.isFrozen(s));
});

test('reports bounded 95th percentile and restarts cleanly', () => {
  const meter = createFrameMetrics({ windowMs: 100, maxSamples: 4 });
  meter.sample(0, 0, {});
  for (const [now, gap] of [[10, 10], [30, 20], [60, 30], [100, 40]]) {
    const result = meter.sample(now, gap);
    if (now === 100) {
      assert.equal(result.frameP95Ms, 40);
      assert.equal(result.fps, 40);
      assert.equal(result.drawCalls, null);
    }
  }
  meter.reset();
  assert.equal(meter.sample(1000000, 500000, {}), null);
  assert.equal(meter.sample(1000100, 100, {}).fps, 10);
});

test('ignores invalid gaps and validates settings', () => {
  assert.throws(() => createFrameMetrics({ maxSamples: 1 }), RangeError);
  const meter = createFrameMetrics({ windowMs: 10 });
  assert.equal(meter.sample(NaN, 10), null);
  assert.equal(meter.sample(0, -1), null);
  assert.equal(meter.sample(0, 0), null);
  assert.equal(meter.sample(10, 2000).fps, 0);
});
