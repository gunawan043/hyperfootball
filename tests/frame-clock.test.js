import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameClock } from '../src/frame-clock.js';

test('fixed step advances by elapsed wall clock without changing the tick size', () => {
  const clock = createFrameClock();
  const steps = [];
  clock.advance(1000, true, dt => steps.push(dt));
  clock.advance(1017, true, dt => steps.push(dt));
  clock.advance(1034, true, dt => steps.push(dt));
  assert.deepEqual(steps, [1 / 60, 1 / 60]);
});

test('pause clears partial accumulator instead of replaying input when resumed', () => {
  const clock = createFrameClock();
  let calls = 0;
  clock.advance(0, true, () => calls++);
  clock.advance(10, true, () => calls++);
  clock.advance(20, false);
  clock.advance(30, true, () => calls++);
  assert.equal(calls, 0);
  clock.advance(47, true, () => calls++);
  assert.equal(calls, 1);
});

test('background and frozen frame gaps cannot trigger a runaway simulation', () => {
  const clock = createFrameClock();
  let calls = 0;
  clock.advance(0, true, () => calls++);
  const frame = clock.advance(120000, true, () => calls++);
  assert.equal(frame.delta, 0.075);
  assert.ok(calls <= 5);
  clock.advance(120017, true, () => calls++);
  assert.ok(calls <= 7);
});

test('clock reset and reversed time never inject negative or stale elapsed time', () => {
  const clock = createFrameClock();
  let calls = 0;
  clock.advance(0, true, () => calls++);
  assert.equal(clock.advance(-100, true, () => calls++).delta, 0);
  clock.reset();
  assert.equal(clock.advance(900000, true, () => calls++).steps, 0);
  assert.equal(calls, 0);
});

test('invalid clock settings and timestamps fail explicitly', () => {
  assert.throws(() => createFrameClock({ step: 0 }), RangeError);
  assert.throws(() => createFrameClock({ maxSteps: 0 }), RangeError);
  const clock = createFrameClock();
  assert.throws(() => clock.advance(NaN, true, () => {}), TypeError);
  assert.throws(() => clock.advance(0, true), TypeError);
});

test('regressed wall clock cannot inject artificial accumulated time', () => {
  const clock = createFrameClock();
  let count = 0;
  const tick = () => count++;
  clock.advance(1000, true, tick);
  clock.advance(900, true, tick);
  assert.equal(clock.advance(1000, true, tick).steps, 0);
  assert.equal(clock.advance(1017, true, tick).steps, 1);
  assert.equal(count, 1);
});
