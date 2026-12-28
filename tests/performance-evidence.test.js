import test from 'node:test';
import assert from 'node:assert/strict';
import { createPerformanceEvidence } from '../src/performance-evidence.js';

test('local WebGL evidence keeps bounded non-identifying frame snapshots', () => {
  const evidence = createPerformanceEvidence({ maxSamples: 2 });
  assert.equal(evidence.add(null), false);
  assert.equal(evidence.add({ fps: -1 }), false);
  assert.equal(evidence.add({ fps: 55.5, frameP95Ms: 21, drawCalls: 10, triangles: 100, athletes: 10, apiKey: 'secret' }), true);
  evidence.add({ fps: 40, frameP95Ms: 28, drawCalls: 12, triangles: 120, athletes: 22 });
  evidence.add({ fps: 50, frameP95Ms: 24, drawCalls: 11, triangles: 110, athletes: 4 });
  const report = evidence.report({ quality: 'high', viewport: { width: 1366.8, height: 768 }, devicePixelRatio: 1.5 });
  assert.equal(report.sampleCount, 2);
  assert.equal(report.meanFPS, 45);
  assert.deepEqual(report.viewport, { width: 1366, height: 768 });
  assert.equal(report.devicePixelRatio, 1.5);
  assert.equal(report.gpuTimingMeasured, false);
  assert.deepEqual(report.samples.map(s => s.athletes), [22, 4]);
  assert.ok(!JSON.stringify(report).includes('secret'));
  assert.ok(!JSON.stringify(report).includes('apiKey'));
  report.samples[0].fps = 1000;
  assert.equal(evidence.report().samples[0].fps, 40, 'exported data cannot mutate retained history');
});

test('missing browser dimensions and invalid values are reported as unknown', () => {
  assert.throws(() => createPerformanceEvidence({ maxSamples: 0 }), RangeError);
  const evidence = createPerformanceEvidence();
  evidence.add({ fps: 30, frameP95Ms: NaN, drawCalls: -4, triangles: undefined });
  const report = evidence.report({ quality: 'ultra', viewport: { width: -1, height: Infinity }, devicePixelRatio: NaN });
  assert.equal(report.quality, null);
  assert.deepEqual(report.viewport, { width: null, height: null });
  assert.equal(report.devicePixelRatio, null);
  assert.equal(report.samples[0].drawCalls, null);
  evidence.clear();
  assert.equal(evidence.size, 0);
  assert.equal(evidence.report().meanFPS, null);
});
