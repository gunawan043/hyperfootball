import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRenderScene, shouldAdvanceSimulation } from '../src/render-lifecycle.js';

test('scene renders while active or under non-opaque menu overlays', () => {
  assert.equal(shouldRenderScene(), true);
  assert.equal(shouldRenderScene({ modal: 'pause' }), true);
  assert.equal(shouldRenderScene({ modal: 'settings' }), true);
});

test('scene suspends while tab is hidden, GPU context is lost, or full-screen squad editor is open', () => {
  for (const flags of [
    { hidden: true }, { contextLost: true }, { modal: 'squad' },
    { hidden: true, contextLost: true, modal: 'squad' },
  ]) assert.equal(shouldRenderScene(flags), false);
  assert.equal(shouldRenderScene({ hidden: false, contextLost: false, modal: null }), true);
});

test('lost WebGL context blocks simulation even when kickoff has started', () => {
  assert.equal(shouldAdvanceSimulation({ started: true }), true);
  for (const state of [
    { started: false },
    { started: true, modal: 'pause' },
    { started: true, playback: true },
    { started: true, hidden: true },
    { started: true, contextLost: true },
  ]) assert.equal(shouldAdvanceSimulation(state), false);
});
