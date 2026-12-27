// Browser-local diagnostics. Wall-clock p95 is a presentation frame interval,
// never a GPU timer query. Sampling is bounded to avoid unbounded allocations.
export function createFrameMetrics({ windowMs = 1000, maxSamples = 240 } = {}) {
  if (!(Number.isFinite(windowMs) && windowMs > 0) ||
      !Number.isInteger(maxSamples) || maxSamples < 2) throw new RangeError('Invalid frame metrics settings');
  let start = null;
  let frameCount = 0;
  let intervals = [];
  return {
    sample(now, frameGap, diagnostics) {
      if (!Number.isFinite(now) || !Number.isFinite(frameGap) || frameGap < 0) return null;
      if (start === null || now < start) {
        start = now;
        frameCount = 0;
        intervals = [];
        return null;
      }
      if (frameGap > 0 && frameGap <= 1000) {
        // Every rendered callback counts toward FPS. Only percentile storage
        // is capped; high-refresh monitors must not be reported as 240 FPS.
        frameCount++;
        if (intervals.length < maxSamples) intervals.push(frameGap);
      }
      const elapsed = now - start;
      if (elapsed < windowMs) return null;
      const sorted = intervals.slice().sort((a, b) => a - b);
      const percentile = sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null;
      const result = Object.freeze({
        fps: Number((frameCount * 1000 / elapsed).toFixed(1)),
        frameP95Ms: percentile === null ? null : Number(percentile.toFixed(1)),
        drawCalls: diagnostics?.drawCalls ?? null,
        triangles: diagnostics?.triangles ?? null,
        athletes: diagnostics?.visibleAthletes ?? null,
      });
      start = now;
      frameCount = 0;
      intervals = [];
      return result;
    },
    reset() { start = null; frameCount = 0; intervals = []; },
  };
}
