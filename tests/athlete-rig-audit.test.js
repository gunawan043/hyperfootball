import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFootballer } from '../src/footballer.js';
import { auditAthleteRig } from '../src/athlete-rig-audit.js';

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
before(() => { globalThis.document = { createElement: () => ({ width: 0, height: 0,
  getContext: () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fillText() {} }),
}) }; });
after(() => { if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete globalThis.document; });

test('original procedural athletes have intact bilateral rig, finite geometry, and contact landmarks at all tiers', t => {
  for (const quality of ['low', 'medium', 'high']) for (const keeper of [false, true]) {
    const actor = createFootballer({ team: keeper ? 'away' : 'home', isKeeper: keeper, quality });
    t.after(() => actor.dispose());
    const check = auditAthleteRig(actor.group);
    assert.equal(check.ok, true, quality + ': ' + check.issues.join(', '));
    assert.equal(check.checkedLandmarks, 13);
    assert.ok(check.meshCount > 20);
    assert.ok(check.vertexCount > 500);
    assert.equal(check.referenceLikenessMeasured, false);
    actor.setDetail('high', 3);
    actor.update({ x: 1, z: 2, heading: 0.8, vx: 4, vz: 1, action: 'run', animationSpeed: 4 }, 1/60, 1);
    assert.equal(auditAthleteRig(actor.group).ok, true, 'moving model keeps valid hierarchy and geometry');
  }
});

test('audit fails closed for absent bilateral structure and invalid anatomy metadata', () => {
  const group = new THREE.Group();
  let result = auditAthleteRig(group);
  assert.equal(result.ok, false);
  assert.ok(result.issues.includes('missing-node:left-sole'));
  assert.ok(result.issues.includes('empty-athlete-mesh'));
  assert.ok(result.issues.includes('invalid-height-metadata'));
  assert.throws(() => auditAthleteRig(null), TypeError);
  assert.throws(() => auditAthleteRig(group, { vertexLimit: 0 }), RangeError);
});

test('audit catches asymmetric skeleton and inverted toe contact without altering the rig', t => {
  const actor = createFootballer();
  t.after(() => actor.dispose());
  const hip = actor.group.getObjectByName('right-hip');
  const toe = actor.group.getObjectByName('left-toe');
  const priorHip = hip.position.x, priorToe = toe.position.z;
  hip.position.x = -0.5;
  toe.position.z = -0.5;
  const result = auditAthleteRig(actor.group);
  assert.equal(result.ok, false);
  assert.ok(result.issues.includes('asymmetric-hip-pivots'));
  assert.ok(result.issues.includes('toe-behind-sole:left'));
  hip.position.x = priorHip;
  toe.position.z = priorToe;
  assert.equal(auditAthleteRig(actor.group).ok, true);
});
