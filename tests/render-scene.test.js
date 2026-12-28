import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { FootballSimulation } from '../src/simulation.js';
import { MatchSimulation, MATCH_FIELD } from '../src/match-simulation.js';
import { createStadium } from '../src/stadium.js';

// These are CPU scene, resource-lifetime and camera-mathematics regressions.
// Only the GPU renderer and the small canvas/label interfaces are replaced.
// No browser, shader compilation, pixel output or FPS is tested here.
const originalGlobals = new Map(['document', 'window', '__sceneTestThree'].map(key =>
  [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let createGameRenderer, lastRenderer;
const context = {
  clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
  closePath() {}, stroke() {}, fillText() {}, putImageData() {},
  getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
  createRadialGradient: () => ({ addColorStop() {} }),
};
function element() {
  return {
    children: [], style: {}, classList: { toggle() {} }, getContext: () => context,
    append(...children) { for (const child of children) { this.children.push(child); child.parent = this; } },
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; },
  };
}
class CpuRenderer {
  constructor() { this.shadowMap = {}; this.disposals = 0; this.info = { render: { calls: 0, triangles: 0, frame: 0 } }; lastRenderer = this; }
  setPixelRatio(value) { this.pixelRatio = value; }
  getPixelRatio() { return this.pixelRatio; }
  setSize(width, height) { this.size = { width, height }; }
  render(scene, camera) { this.scene = scene; this.camera = camera; scene.updateMatrixWorld(true); this.info.render.frame++; this.info.render.calls = 4; this.info.render.triangles = 1200; }
  dispose() { this.disposals++; }
}
before(async () => {
  globalThis.document = { createElement: element };
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 };
  globalThis.__sceneTestThree = { ...THREE, WebGLRenderer: CpuRenderer };
  const url = new URL('../src/renderer.js', import.meta.url);
  // Execute the actual renderer module, resolving its normal local imports.
  // The Three.js namespace differs only in its WebGLRenderer constructor.
  const source = (await readFile(url, 'utf8'))
    .replace("import * as THREE from 'three';", 'const THREE = globalThis.__sceneTestThree;')
    .replace(/from '(\.\/[^']+)';/g, (_match, path) => `from ${JSON.stringify(new URL(path, url).href)};`);
  ({ createGameRenderer } = await import(`data:text/javascript,${encodeURIComponent(`${source}\n//# sourceURL=renderer-cpu-regression.js`)}`));
});
after(() => {
  for (const [key, descriptor] of originalGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

function harness(t, state, preferences = {}) {
  const canvas = { clientWidth: 1280, clientHeight: 720 };
  const labels = element();
  const view = createGameRenderer(canvas, labels, state, { quality: 'medium', camera: 'broadcast', guides: true, ...preferences });
  const gpuStub = lastRenderer;
  let disposed = false;
  const dispose = () => { if (!disposed) { view.dispose(); disposed = true; } };
  t.after(dispose);
  return { view, canvas, labels, gpuStub, dispose };
}
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-5, `${message}: ${actual} vs ${expected}`);
const contactMeshes = scene => scene.children.filter(o => o.isMesh && o.geometry.parameters?.width === 1.8);
const footballers = scene => scene.children.filter(o => o.name.startsWith('footballer-'));
const actorFor = (scene, player) => footballers(scene).find(actor => actor.userData.team === player.team && actor.userData.number === player.number);
function finiteScene(scene) {
  scene.updateMatrixWorld(true);
  scene.traverse(object => {
    assert.ok(object.matrixWorld.elements.every(Number.isFinite), `finite transform: ${object.name}`);
    for (const attribute of Object.values(object.geometry?.attributes || {})) {
      assert.ok(attribute.array.every(Number.isFinite), `finite geometry: ${object.name}`);
    }
    if (object.instanceMatrix) assert.ok(object.instanceMatrix.array.every(Number.isFinite));
  });
}
function inFrame(camera, point, message) {
  const projected = new THREE.Vector3(point.x, point.y ?? 1, point.z).project(camera);
  assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && projected.z > -1 && projected.z < 1, message);
}

test('switching training → match → training replaces actors and labels while retaining shared contact resources', t => {
  const training = new FootballSimulation().state;
  const match = new MatchSimulation().state;
  const { view, labels, gpuStub, dispose } = harness(t, training);
  const sharedContact = contactMeshes(gpuStub.scene)[0];
  let geometryDisposals = 0, materialDisposals = 0;
  sharedContact.geometry.addEventListener('dispose', () => geometryDisposals++);
  sharedContact.material.addEventListener('dispose', () => materialDisposals++);
  for (const [state, actorCount, labelCount] of [[training, 4, 2], [match, 10, 4], [training, 4, 2]]) {
    const previousActors = footballers(gpuStub.scene);
    view.update(state, 1 / 60);
    assert.equal(footballers(gpuStub.scene).length, actorCount);
    assert.equal(contactMeshes(gpuStub.scene).length, actorCount);
    assert.equal(labels.children.length, labelCount);
    assert.deepEqual(labels.children.map(label => label.children[1].textContent).sort(),
      state.players.filter(p => p.team === 'home' && p.role !== 'keeper').map(p => p.name).sort());
    if (previousActors.length !== actorCount) assert.ok(previousActors.every(actor => actor.parent === null));
    assert.ok(contactMeshes(gpuStub.scene).every(mesh => mesh.geometry === sharedContact.geometry && mesh.material === sharedContact.material));
    assert.equal(geometryDisposals, 0);
    assert.equal(materialDisposals, 0);
    assert.equal(gpuStub.scene.children.filter(o => o.userData.field).length, 1);
    finiteScene(gpuStub.scene);
  }
  // A defender and midfielder must receive the same pass-preview support as
  // the two attackers in the original drill.
  match.phase = 'playing';
  match.controlledId = 'h1';
  match.passTargetId = 'h2';
  match.ball.owner = 'h1';
  view.update(match, 1 / 60);
  const target = match.players.find(p => p.id === 'h2');
  const guide = gpuStub.scene.children.find(o => o.isLine && o.material.isLineDashedMaterial);
  assert.equal(guide.visible, true);
  close(guide.geometry.attributes.position.getX(1), target.x, 'pass target x');
  close(guide.geometry.attributes.position.getZ(1), target.z, 'pass target z');
  dispose();
  assert.equal(labels.children.length, 0);
  assert.equal(footballers(gpuStub.scene).length, 0);
  assert.equal(contactMeshes(gpuStub.scene).length, 0);
  assert.equal(geometryDisposals, 1);
  assert.equal(materialDisposals, 1);
});

test('both field sizes keep pitch boundaries, flags and full-size goal openings aligned in metres', t => {
  for (const options of [undefined, MATCH_FIELD]) {
    const scene = new THREE.Scene();
    const stadium = createStadium(scene, { field: options });
    t.after(() => stadium.dispose());
    const field = stadium.group.userData.field;
    assert.equal(field.width, options ? 48 : 68);
    assert.equal(field.length, options ? 72 : 105);
    const pitch = new THREE.Box3();
    for (const index of [0, 1]) {
      const stripe = stadium.group.getObjectByName(`Pitch stripes ${index}`);
      stripe.geometry.computeBoundingBox();
      pitch.union(stripe.geometry.boundingBox);
    }
    close(pitch.min.x, -field.width / 2, 'left touchline');
    close(pitch.max.x, field.width / 2, 'right touchline');
    close(pitch.min.z, -field.length / 2, 'negative goal line');
    close(pitch.max.z, field.length / 2, 'positive goal line');
    const frame = stadium.group.children.find(o => o.isMesh && o.material.color?.getHex() === 0xe8eee7);
    const vertices = frame.geometry.attributes.position;
    for (const sign of [-1, 1]) {
      const goalZ = sign * field.length / 2;
      const net = stadium.group.getObjectByName(`Goal net ${sign}`);
      net.geometry.computeBoundingBox();
      close(net.userData.goalZ, goalZ, 'net front plane');
      close(net.geometry.boundingBox.max.x, 3.72, 'net frame width');
      close(net.geometry.boundingBox.max.y, 2.5, 'net top');
      close(sign < 0 ? net.geometry.boundingBox.min.z : net.geometry.boundingBox.max.z,
        goalZ + sign * 2.2, 'net depth');
      for (const xSign of [-1, 1]) {
        const flag = stadium.group.getObjectByName(`Corner flag ${xSign},${sign}`);
        close(flag.position.x, xSign * field.width / 2, 'flag x');
        close(flag.position.z, goalZ, 'flag z');
      }
      const postBaseX = [], barBottomY = [];
      for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
        if (Math.abs(z - goalZ) > 1e-5) continue;
        if (Math.abs(y) < 1e-5 && x > 3 && x < 4) postBaseX.push(x);
        if (Math.abs(Math.abs(x) - 3.72) < 1e-5 && y > 2.3) barBottomY.push(y);
      }
      close(Math.min(...postBaseX) * 2, 7.32, 'clear goal width');
      close(Math.min(...barBottomY), 2.44, 'clear goal height');
    }
    finiteScene(scene);
  }
});

test('match cameras frame both ends and the tactical view fits the pitch in landscape and portrait', t => {
  const match = new MatchSimulation().state;
  match.phase = 'playing';
  match.controlledId = 'h1';
  const selected = match.players.find(p => p.id === 'h1');
  const { view, canvas, gpuStub } = harness(t, match);
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    canvas.clientWidth = width; canvas.clientHeight = height; view.resize();
    for (const mode of ['broadcast', 'close', 'tactical']) {
      view.setCamera(mode);
      for (const sign of [-1, 1]) {
        selected.x = 3; selected.z = sign * 29;
        Object.assign(match.ball, { x: 1, y: 0.11, z: sign * 34, vx: 0, vy: 0, vz: sign * 3 });
        match.possessionTeam = sign < 0 ? 'home' : 'away';
        view.snapCamera(); view.update(match, 1 / 60);
        inFrame(gpuStub.camera, match.ball, `${mode} ball, end ${sign}, viewport ${width}`);
        inFrame(gpuStub.camera, selected, `${mode} player, end ${sign}, viewport ${width}`);
        if (mode === 'tactical') for (const xSign of [-1, 1]) for (const zSign of [-1, 1]) {
          inFrame(gpuStub.camera, { x: xSign * 24, y: 0, z: zSign * 38.2 }, `tactical pitch including net, viewport ${width}`);
        }
      }
    }
    for (const sign of [-1, 1]) for (const angle of ['goal', 'sideline']) {
      selected.z = sign * 30;
      Object.assign(match.ball, { x: 1, z: sign * 36.4, vx: 0, vz: sign * 8 });
      view.snapCamera(); view.update(match, 1 / 60, { replay: { angle, goalZ: sign * 36 } });
      inFrame(gpuStub.camera, match.ball, `${angle} replay goal ${sign}, viewport ${width}`);
      if (angle === 'goal') assert.ok(gpuStub.camera.position.z * sign > 36, 'goal camera sits behind the scoring goal');
    }
  }
});

test('contact replay camera follows the recorded player from either team and keeps boots in portrait view', t => {
  const state = new MatchSimulation().state;
  state.phase = 'playing';
  const { view, canvas, gpuStub } = harness(t, state);
  for (const [width, height] of [[1280, 720], [390, 844], [390, 640]]) {
    canvas.clientWidth = width; canvas.clientHeight = height; view.resize();
    for (const [subjectId, sign] of [['h4', -1], ['v4', 1]]) {
      const subject = state.players.find(player => player.id === subjectId);
      subject.x = 5; subject.z = sign * 28;
      Object.assign(state.ball, { x: 5.1, y: 0.11, z: subject.z + sign * 0.7 });
      view.snapCamera();
      view.update(state, 1 / 60, { replay: { angle: 'player', subjectId, goalZ: sign * 36 } });
      for (const y of [0, 0.9, 1.82]) inFrame(gpuStub.camera, { x: subject.x, y, z: subject.z }, `player body at y=${y}, ${subjectId}, viewport ${width}x${height}`);
      inFrame(gpuStub.camera, state.ball, `ball contact, ${subjectId}, viewport ${width}x${height}`);
      if (width < height) {
        const feet = new THREE.Vector3(subject.x, 0, subject.z).project(gpuStub.camera);
        assert.ok(feet.y > -0.12, 'portrait framing leaves the lower screen free for replay controls');
      }
    }
  }
});

test('foot contact shadows follow posed soles and shot preparation never mutates recorded players', t => {
  const sim = new MatchSimulation(); sim.start();
  for (let n = 0; n < 30; n++) sim.step(1 / 60, { shootHeld: true });
  const state = sim.state;
  const before = structuredClone(state);
  const { view, gpuStub, dispose } = harness(t, state);
  view.update(state, 1 / 60);
  assert.deepEqual(state, before, 'renderer including preparation is read-only');
  const shadows = gpuStub.scene.getObjectByName('Foot contact shadows');
  const positions = [];
  for (const actor of footballers(gpuStub.scene)) {
    for (const side of ['left', 'right']) {
      const sole = actor.getObjectByName(`${side}-sole`);
      if (!sole) continue;
      const position = sole.getWorldPosition(new THREE.Vector3());
      if (position.y <= 0.22) positions.push(position);
    }
  }
  assert.equal(shadows.count, positions.length);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3();
  for (let i = 0; i < shadows.count; i++) {
    shadows.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix);
    close(position.x, positions[i].x, 'sole shadow x');
    close(position.z, positions[i].z, 'sole shadow z');
  }
  let shadowDisposals = 0;
  shadows.addEventListener('dispose', () => shadowDisposals++);
  dispose();
  assert.equal(shadowDisposals, 1);
  assert.equal(shadows.parent, null);
});

test('lighting switches preserve the roster and field while sharing cached maps and one shadow caster', t => {
  const training = new FootballSimulation().state, match = new MatchSimulation().state;
  const snapshots = [structuredClone(training), structuredClone(match)];
  const { view, gpuStub, dispose } = harness(t, training, { quality: 'high' });
  const scene = gpuStub.scene, sky = scene.getObjectByName('Original procedural sky');
  const originalActors = footballers(scene);
  const resources = new Map(), environments = new Map();
  let disposedMaps = 0;
  for (const key of ['daylight', 'sunset', 'night', 'daylight', 'night']) {
    assert.equal(view.setLighting(key), true);
    const environment = scene.environment;
    if (environments.has(key)) assert.equal(environment, environments.get(key), 'preset changes reuse the original texture');
    environments.set(key, environment);
    for (const texture of [environment, sky.material.map]) if (!resources.has(texture)) {
      resources.set(texture, key);
      texture.addEventListener('dispose', () => disposedMaps++);
    }
    assert.equal(environment.userData.lighting, key);
    assert.notEqual(environment, sky.material.map, 'emitter radiance is separate from the visible atmosphere');
    assert.equal(scene.userData.lighting, key);
    assert.equal(scene.children.find(object => object.userData.field).userData.lighting, key);
    assert.deepEqual(footballers(scene), originalActors, 'lighting does not rebuild players');
    const lights = scene.children.filter(object => object.isDirectionalLight);
    assert.equal(lights.filter(light => light.visible && light.castShadow).length, 1);
    assert.equal(lights.filter(light => light.visible).length, key === 'night' ? 4 : 2);
    assert.ok(Number.isFinite(gpuStub.toneMappingExposure) && gpuStub.toneMappingExposure > 0);
  }
  const nightEnvironment = scene.environment;
  assert.equal(view.setLighting('missing-preset'), false);
  assert.equal(scene.environment, nightEnvironment, 'invalid changes preserve the current light');
  view.update(match, 0, { menu: true });
  assert.equal(scene.children.find(object => object.userData.field).userData.lighting, 'night');
  assert.equal(footballers(scene).length, 10);
  view.update(training, 0, { menu: true });
  assert.equal(scene.environment, nightEnvironment);
  assert.equal(scene.children.find(object => object.userData.field).userData.lighting, 'night');
  assert.equal(disposedMaps, 0, 'field and roster rebuilds retain the shared lighting maps');
  assert.deepEqual([training, match], snapshots, 'lighting and scene rebuilds do not write simulation data');
  dispose(); view.dispose();
  assert.equal(disposedMaps, 6, 'each of the three skies and environments is released once');
  assert.equal(scene.environment, null);
  assert.equal(gpuStub.disposals, 1);
});

test('graphics quality reduces real shadow, surface and athlete detail without changing inspection pose', t => {
  const previousDpr = window.devicePixelRatio;
  window.devicePixelRatio = 3;
  t.after(() => { window.devicePixelRatio = previousDpr; });
  const state = new MatchSimulation().state;
  const frozen = structuredClone(state);
  const { view, gpuStub } = harness(t, state, { quality: 'high', lighting: 'night' });
  const subject = state.players.find(player => player.id === 'h4');
  const inspection = { playerId: subject.id, orbit: 0, distance: 3.8 };
  view.snapCamera(); view.update(state, 0, { menu: true, inspection });
  const scene = gpuStub.scene, actor = actorFor(scene, subject);
  const shadowLight = scene.getObjectByName('Primary field light');
  const pitch = scene.getObjectByName('Pitch grass detail');
  const stripe = scene.getObjectByName('Pitch stripes 0');
  const footPose = () => ['left-sole', 'right-sole'].flatMap(name => actor.getObjectByName(name).matrixWorld.elements);
  const initialPose = footPose(), counts = [];
  let shadowTargetDisposals = 0;
  for (const [quality, ratio, tier, shadowSize] of [['high', 1.5, 'high', 2048], ['medium', 1.25, 'medium', 1024], ['low', 1, 'low', 1024]]) {
    if (quality === 'low') shadowLight.shadow.map = { dispose() { shadowTargetDisposals++; } };
    view.setQuality(quality);
    view.update(state, 0, { menu: true, inspection });
    close(gpuStub.pixelRatio, ratio, `${quality} pixel ratio cap`);
    assert.equal(gpuStub.shadowMap.enabled, quality !== 'low');
    assert.equal(shadowLight.castShadow, quality !== 'low');
    assert.equal(shadowLight.shadow.mapSize.width, shadowSize);
    assert.equal(Boolean(scene.environment), quality !== 'low');
    assert.equal(actor.userData.detailTier, tier, 'near player follows the selected maximum detail');
    assert.equal(actor.getObjectByName('Jersey seams').visible, quality === 'high');
    assert.equal(actor.getObjectByName('Face details').visible, quality !== 'low');
    assert.equal(Boolean(stripe.material.bumpMap), quality !== 'low');
    counts.push(pitch.count);
    assert.deepEqual(footPose(), initialPose, 'quality never changes the recorded IK support pose');
  }
  assert.ok(counts[0] > counts[1] && counts[1] > counts[2]);
  assert.equal(counts[2], 0, 'low removes on-pitch microgeometry');
  assert.equal(shadowTargetDisposals, 1, 'low releases the previous shadow render target');
  view.setQuality('high');
  assert.equal(scene.environment.userData.lighting, 'night');
  assert.equal(shadowLight.castShadow, true);
  view.setCamera('tactical'); view.snapCamera(); view.update(state, 0);
  assert.ok(footballers(scene).every(player => player.userData.detailTier === 'low'), 'distant broadcast athletes shed fine detail even on high quality');
  assert.deepEqual(state, frozen);
});

test('the single shadow projection covers both field sizes for all three light directions', t => {
  const training = new FootballSimulation().state, match = new MatchSimulation().state;
  const { view, gpuStub } = harness(t, training, { quality: 'high' });
  for (const state of [training, match]) {
    view.update(state, 0, { menu: true });
    const field = gpuStub.scene.children.find(object => object.userData.field).userData.field;
    for (const lighting of ['daylight', 'sunset', 'night']) {
      view.setLighting(lighting);
      const camera = gpuStub.scene.getObjectByName('Primary field light').shadow.camera;
      for (const x of [-field.width / 2, field.width / 2]) for (const z of [-field.length / 2, field.length / 2]) for (const y of [0, 2.5]) {
        inFrame(camera, { x, y, z }, `${lighting} shadow reaches field corner ${x},${y},${z}`);
      }
    }
  }
});

test('inspection orbits the named athlete, frames boots and head above controls, and keeps menu breathing read-only', t => {
  const state = new MatchSimulation().state;
  const frozen = structuredClone(state);
  const { view, canvas, labels, gpuStub } = harness(t, state, { quality: 'high' });
  for (const [width, height] of [[1280, 720], [390, 844], [390, 640]]) {
    canvas.clientWidth = width; canvas.clientHeight = height; view.resize();
    for (const id of ['h4', 'v4', 'hg', 'vg']) {
      const subject = state.players.find(player => player.id === id);
      for (const orbit of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) for (const distance of [2.4, 3.8, 7]) {
        view.snapCamera(); view.update(state, 0, { menu: true, inspection: { playerId: id, orbit, distance } });
        const camera = gpuStub.camera;
        close(camera.position.x, subject.x + Math.sin(subject.heading + orbit) * distance, 'named subject orbit x');
        close(camera.position.z, subject.z + Math.cos(subject.heading + orbit) * distance, 'named subject orbit z');
        for (const y of [0, 0.95, 1.88]) {
          const projected = new THREE.Vector3(subject.x, y, subject.z).project(camera);
          assert.ok(Math.abs(projected.x) < 0.9 && projected.y > -0.48 && projected.y < 0.70 && projected.z > -1 && projected.z < 1,
            `whole athlete above bottom controls: ${id}, orbit ${orbit}, range ${distance}, viewport ${width}x${height}, y=${y}`);
        }
        const actor = actorFor(gpuStub.scene, subject);
        for (const side of ['left', 'right']) {
          const foot = actor.getObjectByName(`${side}-sole`).getWorldPosition(new THREE.Vector3()).project(camera);
          assert.ok(Math.abs(foot.x) < 0.95 && foot.y > -0.5 && foot.y < 1, `actual ${side} boot remains above the controls`);
        }
        assert.equal(footballers(gpuStub.scene).length, 10);
        assert.ok(labels.children.every(label => label.hidden));
        assert.ok(gpuStub.scene.children.filter(object => object.geometry?.type === 'RingGeometry').every(ring => !ring.visible));
      }
    }
  }
  const subject = state.players.find(player => player.id === 'h4');
  const torso = actorFor(gpuStub.scene, subject).getObjectByName('athlete-torso');
  const beforeBreath = torso.scale.y;
  view.update(state, 0.2, { menu: true, inspection: { playerId: subject.id, orbit: 0, distance: 3.8 } });
  assert.notEqual(torso.scale.y, beforeBreath, 'menu visual time continues subtle idle breathing');
  assert.deepEqual(state, frozen, 'inspecting never advances match time or rewrites players');
  view.setCamera('tactical'); view.snapCamera(); view.update(state, 0, { inspection: { playerId: subject.id, orbit: 0, distance: 2.4 } });
  assert.ok(gpuStub.camera.position.y > 60, 'inspection options are only active while the menu is open');
});


test('viewport resize is safe for hidden zero-sized and fractional canvas dimensions', t => {
  const state = new FootballSimulation().state;
  const { canvas, view, gpuStub, dispose } = harness(t, state);
  canvas.clientWidth = 0;
  canvas.clientHeight = 0;
  globalThis.window.innerWidth = 0;
  globalThis.window.innerHeight = 0;
  try {
    view.resize();
    assert.deepEqual(gpuStub.size, { width: 1, height: 1 });
    assert.equal(gpuStub.camera.aspect, 1);
    canvas.clientWidth = 390.6;
    canvas.clientHeight = 844.9;
    view.resize();
    assert.deepEqual(gpuStub.size, { width: 390, height: 844 });
    assert.ok(Number.isFinite(gpuStub.camera.aspect));
    dispose();
    view.resize();
    assert.deepEqual(gpuStub.size, { width: 390, height: 844 }, 'disposed view must not resize GPU canvas');
  } finally {
    globalThis.window.innerWidth = 1280;
    globalThis.window.innerHeight = 720;
  }
});

test('renderer diagnostics reflect the latest real draw and are immutable', t => {
  const state = new FootballSimulation().state;
  const { view, canvas, gpuStub, dispose } = harness(t, state, { quality: 'medium' });
  const initial = view.diagnostics();
  assert.equal(initial.disposed, false);
  assert.equal(initial.quality, 'medium');
  assert.deepEqual(initial.viewport, { width: 1280, height: 720 });
  assert.equal(initial.visibleAthletes, state.players.length);
  assert.equal(initial.drawCalls, 4);
  assert.equal(initial.triangles, 1200);
  assert.equal(initial.devicePixelRatio, 1);
  assert.ok(initial.frame >= 1);
  assert.equal(Object.isFrozen(initial), true);
  assert.equal(Object.isFrozen(initial.viewport), true);
  canvas.clientWidth = 390;
  canvas.clientHeight = 844;
  view.resize();
  view.setQuality('low');
  view.update(state, 0.016, { menu: true });
  const current = view.diagnostics();
  assert.equal(current.quality, 'low');
  assert.deepEqual(current.viewport, { width: 390, height: 844 });
  assert.equal(current.visibleAthletes, state.players.length);
  assert.ok(current.frame > initial.frame);
  assert.equal(initial.quality, 'medium', 'the previous snapshot cannot be mutated by later frames');
  dispose();
  assert.equal(view.diagnostics().disposed, true);
  assert.equal(gpuStub.disposals, 1);
});


test('browser zoom or monitor DPR changes update the framebuffer without redundant viewport reallocations', t => {
  const previousDpr = window.devicePixelRatio;
  t.after(() => { window.devicePixelRatio = previousDpr; });
  window.devicePixelRatio = 1;
  const { canvas, view, gpuStub } = harness(t, new FootballSimulation().state, { quality: 'medium' });
  let sizeCalls = 0;
  const originalSetSize = gpuStub.setSize.bind(gpuStub);
  gpuStub.setSize = (...args) => { sizeCalls++; originalSetSize(...args); };

  view.resize();
  view.resize();
  assert.equal(sizeCalls, 0, 'unchanged canvas dimensions must not reallocate WebGL drawing buffer');

  window.devicePixelRatio = 2;
  view.resize();
  assert.equal(gpuStub.pixelRatio, 1.25, 'medium quality caps display DPR after monitor move');
  assert.equal(sizeCalls, 0, 'DPR-only changes do not require a redundant CSS viewport resize');
  view.resize();
  assert.equal(sizeCalls, 0);

  canvas.clientWidth = 390.9;
  canvas.clientHeight = 844.7;
  view.resize();
  assert.deepEqual(gpuStub.size, { width: 390, height: 844 });
  assert.equal(sizeCalls, 1);
  view.resize();
  assert.equal(sizeCalls, 1);

  view.setQuality('high');
  assert.equal(gpuStub.pixelRatio, 1.5);
  window.devicePixelRatio = -2;
  view.resize();
  assert.equal(gpuStub.pixelRatio, 1, 'invalid DPR must fall back to safe pixel ratio');
  window.devicePixelRatio = Number.POSITIVE_INFINITY;
  view.resize();
  assert.equal(gpuStub.pixelRatio, 1, 'nonfinite DPR must fall back to safe pixel ratio');
  view.setQuality('low');
  assert.equal(gpuStub.pixelRatio, 1);
});

test('reselecting current graphics quality does not invalidate WebGL shadow and stadium resources', t => {
  const state = new FootballSimulation().state;
  const { view, gpuStub } = harness(t, state, { quality: 'high' });
  const scene = gpuStub.scene;
  const keyLight = scene.getObjectByName('Primary field light');
  const originalShadow = keyLight.shadow.map;
  let pixelRatioCalls = 0;
  const originalPixelRatio = gpuStub.setPixelRatio.bind(gpuStub);
  gpuStub.setPixelRatio = (...args) => { pixelRatioCalls++; originalPixelRatio(...args); };
  const originalActors = footballers(scene);
  const originalEnvironment = scene.environment;
  const originalField = scene.children.find(object => object.userData.field);
  let shadowDisposals = 0;
  keyLight.shadow.map = { dispose() { shadowDisposals++; } };

  view.setQuality('high');
  view.setQuality('high');
  assert.equal(pixelRatioCalls, 0, 'same graphics tier must avoid framebuffer pixel-ratio reconfiguration');
  assert.equal(shadowDisposals, 0, 'same graphics tier must preserve live shadow atlas');
  assert.deepEqual(footballers(scene), originalActors, 'quality selection does not rebuild athletes');
  assert.equal(scene.environment, originalEnvironment);
  assert.equal(scene.children.find(object => object.userData.field), originalField);

  view.setQuality('medium');
  assert.equal(shadowDisposals, 1, 'a real quality change releases the previous shadow atlas once');
  const ratioAfterMedium = pixelRatioCalls;
  view.setQuality('medium');
  assert.equal(pixelRatioCalls, ratioAfterMedium, 'repeated medium tier is a no-op');
  assert.equal(shadowDisposals, 1);
  keyLight.shadow.map = originalShadow;
});

test('same quality selection still syncs display DPR after monitor migration', t => {
  const previousDpr = window.devicePixelRatio;
  t.after(() => { window.devicePixelRatio = previousDpr; });
  window.devicePixelRatio = 1;
  const { view, gpuStub } = harness(t, new FootballSimulation().state, { quality: 'high' });
  window.devicePixelRatio = 2;
  view.setQuality('high');
  assert.equal(gpuStub.pixelRatio, 1.5, 'DPR changes must not be missed by quality no-op');
});
