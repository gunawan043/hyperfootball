// Browser-local diagnostics. Wall-clock p95 is a presentation frame interval,
// never a GPU timer query. Sampling is bounded to avoid unbounded allocations.
export function createFrameMetrics({ windowMs = 1000, maxSamples = 240 } = {}) {
  if (!(Number.isFinite(windowMs) && windowMs > 0) ||
      !Number.isInteger(maxSamples) || maxSamples < 2) throw new RangeError('Invalid frame metrics settings');
  let start = null;
  let last = null;
  let intervals = [];
  return {
    sample(now, frameGap, diagnostics) {
      if (!Number.isFinite(now) || !Number.isFinite(frameGap) || frameGap < 0) return null;
      if (start === null || now < start) {
        start = now;
        last = now;
        intervals = [];
        return null;
      }
      if (frameGap > 0 && frameGap <= 1000 && intervals.length < maxSamples) intervals.push(frameGap);
      last = now;
      const elapsed = now - start;
      if (elapsed < windowMs) return null;
      const sorted = intervals.slice().sort((a, b) => a - b);
      const percentile = sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null;
      const result = Object.freeze({
        fps: Number((intervals.length * 1000 / elapsed).toFixed(1)),
        frameP95Ms: percentile === null ? null : Number(percentile.toFixed(1)),
        drawCalls: diagnostics?.drawCalls ?? null,
        triangles: diagnostics?.triangles ?? null,
        athletes: diagnostics?.visibleAthletes ?? null,
      });
      start = now;
      intervals = [];
      return result;
    },
    reset() { start = null; last = null; intervals = []; },
  };
}
