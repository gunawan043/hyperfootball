import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRenderScene } from '../src/render-lifecycle.js';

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
