// Local-only performance evidence: no secrets, player identities, account data,
// external networking, user agent, or hardware fingerprinting.
export function createPerformanceEvidence({ maxSamples = 120 } = {}) {
  if (!Number.isInteger(maxSamples) || maxSamples < 1 || maxSamples > 10000)
    throw new RangeError('Invalid performance evidence capacity');

  const samples = [];
  const nonNegative = value => Number.isFinite(value) && value >= 0 ? value : null;
  return {
    add(sample) {
      if (!sample || nonNegative(sample.fps) === null) return false;
      const entry = Object.freeze({
        fps: nonNegative(sample.fps),
        frameP95Ms: nonNegative(sample.frameP95Ms),
        drawCalls: nonNegative(sample.drawCalls),
        triangles: nonNegative(sample.triangles),
        athletes: nonNegative(sample.athletes),
      });
      if (samples.length === maxSamples) samples.shift();
      samples.push(entry);
      return true;
    },
    get size() { return samples.length; },
    report({ quality, viewport, devicePixelRatio } = {}) {
      const safeSize = value => Number.isFinite(value) && value > 0
        ? Math.floor(value) : null;
      const fps = samples.map(item => item.fps).filter(Number.isFinite);
      const averageFPS = fps.length
        ? Number((fps.reduce((a, b) => a + b, 0) / fps.length).toFixed(1)) : null;
      return {
        schemaVersion: 1,
        source: 'local-browser-webgl',
        gpuTimingMeasured: false,
        quality: ['high', 'medium', 'low'].includes(quality) ? quality : null,
        viewport: {
          width: safeSize(viewport?.width),
          height: safeSize(viewport?.height),
        },
        devicePixelRatio: Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
          ? Number(devicePixelRatio.toFixed(2)) : null,
        sampleCount: samples.length,
        meanFPS: averageFPS,
        samples: samples.map(item => ({ ...item })),
      };
    },
    clear() { samples.length = 0; },
  };
}
