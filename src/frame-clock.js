// Core frame pacing for the 3D match and training scene.
// Wall-clock gaps are capped to prevent a background tab from forcing catch-up.
export function createFrameClock({ step = 1 / 60, maxDelta = 0.075, maxSteps = 5 } = {}) {
  if (![step, maxDelta].every(value => Number.isFinite(value) && value > 0) ||
      !Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new RangeError('Invalid frame clock settings');
  }
  let previous = null;
  let accumulator = 0;
  return {
    advance(now, running, tick) {
      if (!Number.isFinite(now)) throw new TypeError('Frame timestamp must be finite');
      const gapMs = previous === null ? 0 : Math.max(0, now - previous);
      // A regressing clock must not move the reference backward: doing so
      // would produce a fictitious oversized catch-up step on the next frame.
      previous = previous === null ? now : Math.max(previous, now);
      const delta = Math.min(gapMs / 1000, maxDelta);
      if (!running) {
        accumulator = 0;
        return { delta, gapMs, steps: 0 };
      }
      if (typeof tick !== 'function') throw new TypeError('Running frame needs a tick');
      accumulator += delta;
      let steps = 0;
      while (accumulator + 1e-10 >= step && steps < maxSteps) {
        tick(step);
        accumulator -= step;
        steps++;
      }
      // Never carry a runaway backlog over to the next rendered frame.
      if (steps === maxSteps) accumulator = Math.min(accumulator, step);
      accumulator = Math.max(0, accumulator);
      return { delta, gapMs, steps };
    },
    reset() {
      previous = null;
      accumulator = 0;
    },
  };
}
