import test from 'node:test';
import assert from 'node:assert/strict';
import { createFootballer } from '../src/footballer.js';
import { auditAthleteRig } from '../src/athlete-rig-audit.js';

test('high-resolution face head maintains continuous normals across the UV seam', t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
        closePath() {}, stroke() {}, fillText() {},
      }),
    }),
  };
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else delete globalThis.document;
  });
  const player = createFootballer({
    name: 'Kylian Mbappé', number: 10, clubId: 'api-football:team:541', quality: 'high',
  });
  try {
    assert.equal(auditAthleteRig(player.group).ok, true);
    const headMeshes = [];
    player.group.traverse(mesh => {
      if (mesh.isMesh && mesh.material?.name === 'Athlete skin'
        && mesh.geometry?.getAttribute('position')?.count > 300) {
        headMeshes.push(mesh);
      }
    });
    assert.equal(headMeshes.length, 1, 'exactly one high-density face surface');
    const normal = headMeshes[0].geometry.getAttribute('normal');
    const position = headMeshes[0].geometry.getAttribute('position');
    const segments = 32, stride = segments + 1;
    assert.equal(position.count % stride, 0);
    for (let row = 0; row < position.count / stride; row++) {
      const left = row * stride, right = left + segments;
      for (const attr of [position, normal]) {
        for (const read of ['getX', 'getY', 'getZ']) {
          assert.ok(Math.abs(attr[read](left) - attr[read](right)) < 0.0001,
            `row ${row} UV-seam continuity: ${read}`);
        }
      }
    }
  } finally {
    player.dispose();
  }
});
