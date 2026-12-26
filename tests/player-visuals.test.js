import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFootballer } from '../src/footballer.js';
import { acquirePlayerSurfaceMaps } from '../src/player-materials.js';
import { resetPlayerMotion } from '../src/player-motion.js';

// Surface bytes, object lifetime, and rig invariance are CPU checks. They do
// not compile materials on a GPU or make claims about rendered appearance.
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
before(() => {
  globalThis.document = { createElement: () => ({ width: 0, height: 0,
    getContext: () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fillText() {} }),
  }) };
});
after(() => {
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete globalThis.document;
});

function actor(t, options = {}) {
  const result = createFootballer(options);
  t.after(() => result.dispose());
  return result;
}
function material(actor, name) {
  let result;
  actor.group.traverse(object => { if (object.material?.name === name) result = object.material; });
  assert.ok(result, `${name} exists`);
  return result;
}
function rigPose(actor) {
  actor.group.updateMatrixWorld(true);
  return ['athlete-rig', 'athlete-hips', 'athlete-torso', 'left-hip', 'left-knee', 'left-ankle', 'left-sole', 'left-toe',
    'right-hip', 'right-knee', 'right-ankle', 'right-sole', 'right-toe']
    .flatMap(name => actor.group.getObjectByName(name).matrixWorld.elements);
}

test('original surface maps are bounded, deterministic, color-correct, and released by the final lease only', () => {
  const first = acquirePlayerSurfaceMaps(), second = acquirePlayerSurfaceMaps();
  const names = Object.keys(first.maps);
  assert.equal(names.length, 10);
  const bytes = new Map();
  let totalBytes = 0, disposals = 0;
  for (const name of names) {
    const texture = first.maps[name];
    assert.equal(texture, second.maps[name], 'every athlete shares the same tile');
    texture.addEventListener('dispose', () => disposals++);
    const pixels = texture.image.data;
    totalBytes += pixels.byteLength;
    bytes.set(name, new Uint8Array(pixels));
    assert.ok(pixels.every(Number.isFinite));
    const luminance = [];
    for (let i = 0; i < pixels.length; i += 4) { luminance.push(pixels[i]); assert.equal(pixels[i + 3], 255); }
    assert.ok(new Set(luminance).size > 1, `${name} is an actual patterned surface`);
    assert.equal(texture.colorSpace, name.endsWith('Pattern') ? THREE.SRGBColorSpace : THREE.NoColorSpace);
    assert.equal(texture.wrapS, THREE.RepeatWrapping);
    assert.equal(texture.generateMipmaps, true);
  }
  assert.ok(totalBytes <= 1024 * 1024, 'all shared map bytes stay below one MiB');
  first.release(); first.release();
  assert.equal(disposals, 0, 'releasing one actor does not invalidate another');
  second.release();
  assert.equal(disposals, names.length);
  const regenerated = acquirePlayerSurfaceMaps();
  for (const name of names) {
    assert.notEqual(regenerated.maps[name], first.maps[name]);
    assert.deepEqual(regenerated.maps[name].image.data, bytes.get(name), `deterministic ${name}`);
  }
  regenerated.release();
});

test('the two original teams and both keepers remain visually distinct at every detail tier', t => {
  const players = [
    actor(t, { team: 'home', number: 10 }), actor(t, { team: 'away', number: 9 }),
    actor(t, { team: 'home', isKeeper: true, number: 1 }), actor(t, { team: 'away', isKeeper: true, number: 1 }),
  ];
  const originalColors = players.map(player => material(player, 'Jersey fabric').color.getHex());
  assert.equal(new Set(originalColors).size, 4);
  const maps = players.map(player => material(player, 'Jersey fabric').map);
  assert.equal(new Set(maps).size, 4);
  for (const tier of ['high', 'medium', 'low']) for (let i = 0; i < players.length; i++) {
    const player = players[i];
    player.setDetail(tier, 4);
    assert.equal(material(player, 'Jersey fabric').color.getHex(), originalColors[i]);
    assert.equal(material(player, 'Jersey fabric').map, maps[i], 'kit pattern remains visible in low quality');
    player.group.traverse(object => {
      for (const attribute of Object.values(object.geometry?.attributes || {})) assert.ok(attribute.array.every(Number.isFinite));
    });
  }
});

test('detail tiers use hysteresis without changing recorded bone and foot transforms or recompiling within a tier', t => {
  const player = actor(t);
  const state = { x: 2, z: -14, vx: 1, vz: -1.5, heading: 2.9, action: 'run', actionTimer: 0,
    role: 'attacker', animationPhase: 12, animationSpeed: 1.8, closeControl: false };
  resetPlayerMotion(state);
  const frozen = structuredClone(state);
  player.update(state, 0, 10);
  const pose = rigPose(player);
  const jersey = material(player, 'Jersey fabric');
  assert.equal(player.setDetail('high', 5), 'high');
  assert.ok(jersey.bumpMap && jersey.roughnessMap);
  const version = jersey.version;
  for (const distance of [15.8, 16.1, 17.8, 16.2]) assert.equal(player.setDetail('high', distance), 'high');
  assert.equal(jersey.version, version, 'hysteresis avoids map/program changes around the near boundary');
  assert.equal(player.setDetail('high', 20), 'medium');
  assert.equal(jersey.bumpMap, null);
  assert.ok(jersey.roughnessMap);
  assert.equal(player.group.getObjectByName('Face details').visible, true);
  assert.equal(player.group.getObjectByName('Jersey seams').visible, false);
  assert.equal(player.setDetail('high', 43), 'low');
  assert.equal(jersey.bumpMap, null);
  assert.equal(jersey.roughnessMap, null);
  assert.equal(player.group.getObjectByName('Face details').visible, false);
  assert.equal(player.setDetail('high', 39), 'low', 'distant tier does not chatter at the far boundary');
  assert.equal(player.setDetail('high', 37), 'medium');
  assert.equal(player.setDetail('medium', 3), 'medium', 'medium quality caps near detail');
  assert.equal(player.setDetail('low', 1), 'low', 'low quality caps near detail');
  assert.equal(player.setDetail('high', 3), 'high');
  assert.deepEqual(rigPose(player), pose);
  assert.deepEqual(state, frozen);
});

test('removing an athlete disposes its geometry and labels while another retains the shared surface maps', t => {
  const home = actor(t, { team: 'home' }), away = actor(t, { team: 'away' });
  const common = material(home, 'Jersey fabric').bumpMap;
  assert.equal(common, material(away, 'Jersey fabric').bumpMap);
  let sharedDisposals = 0, privateGeometryDisposals = 0, privateTextureDisposals = 0;
  common.addEventListener('dispose', () => sharedDisposals++);
  const geometries = new Set(), privateTextures = new Set();
  home.group.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material?.map?.isCanvasTexture) privateTextures.add(object.material.map);
  });
  for (const geometry of geometries) geometry.addEventListener('dispose', () => privateGeometryDisposals++);
  for (const texture of privateTextures) texture.addEventListener('dispose', () => privateTextureDisposals++);
  home.dispose(); home.dispose();
  assert.equal(sharedDisposals, 0);
  assert.equal(privateGeometryDisposals, geometries.size);
  assert.equal(privateTextureDisposals, 2);
  away.setDetail('low', 1); away.setDetail('high', 3);
  assert.equal(material(away, 'Jersey fabric').bumpMap, common);
  away.dispose();
  assert.equal(sharedDisposals, 1);
});
