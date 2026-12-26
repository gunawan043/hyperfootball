import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createStadium, resolveStadiumField } from '../src/stadium.js';
import { createTurfTextures, turfWearAt, isPitchMarkingAt, TURF_TILE_METRES } from '../src/turf-materials.js';
import { MATCH_FIELD } from '../src/match-simulation.js';

// CPU material/geometry/resource tests. No pixel rendering, GPU timing or
// browser visual-quality claim follows from these checks.
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
before(() => {
  globalThis.document = { createElement: () => ({ width: 0, height: 0,
    getContext: () => ({ fillRect() {}, fillText() {} }) }) };
});
after(() => {
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete globalThis.document;
});

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-5, `${message}: ${actual} / ${expected}`);
const make = (t, options) => {
  const scene = new THREE.Scene();
  const stadium = createStadium(scene, options);
  t.after(() => stadium.dispose());
  return { scene, stadium };
};

test('original turf data is deterministic, separates colour from scalar maps and locates wear at both goalmouths', () => {
  const field = resolveStadiumField(MATCH_FIELD);
  const a = createTurfTextures(field, { atlasSize: 64, detailSize: 32 });
  const b = createTurfTextures(field, { atlasSize: 64, detailSize: 32 });
  try {
    for (const key of ['albedo', 'detailAlbedo', 'bump', 'roughness']) {
      assert.deepEqual(a[key].image.data, b[key].image.data);
      assert.notEqual(a[key].image.data, b[key].image.data, 'separate stadiums own their CPU source data');
      assert.ok(a[key].image.data.every(Number.isFinite));
      assert.ok(new Set(a[key].image.data).size > 12, `${key} contains surface variation`);
    }
    assert.equal(a.albedo.colorSpace, THREE.SRGBColorSpace);
    assert.equal(a.detailAlbedo.colorSpace, THREE.SRGBColorSpace);
    assert.equal(a.bump.colorSpace, THREE.NoColorSpace);
    assert.equal(a.roughness.colorSpace, THREE.NoColorSpace);
    assert.notDeepEqual(a.bump.image.data, a.roughness.image.data);
    assert.notDeepEqual(a.detailAlbedo.image.data, a.bump.image.data);
    assert.ok(turfWearAt(0, -34.35, field) > turfWearAt(18, -10, field) + 0.25);
    near(turfWearAt(0.5, -34, field), turfWearAt(0.5, 34, field), 'both ends have equivalent usage');
    assert.ok(turfWearAt(0, 0, field) > turfWearAt(18, 0, field));
    assert.equal(a.bump.repeat.x, field.width / TURF_TILE_METRES);
    assert.equal(a.bump.repeat.y, field.length / TURF_TILE_METRES);
  } finally {
    for (const maps of [a, b]) for (const value of Object.values(maps)) if (value?.isTexture) value.dispose();
  }
});

test('pitch atlas and fibre UVs stay continuous in metres across mowing bands at both field sizes', t => {
  for (const options of [undefined, MATCH_FIELD]) {
    const { stadium } = make(t, { field: options });
    const field = stadium.group.userData.field;
    const stripes = [0, 1].map(index => stadium.group.getObjectByName(`Pitch stripes ${index}`));
    assert.equal(stripes[0].material.map, stripes[1].material.map);
    for (const stripe of stripes) {
      const { position, uv } = stripe.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        near(uv.getX(i) * field.width - field.width / 2, position.getX(i), 'field atlas x');
        near(uv.getY(i) * field.length - field.length / 2, position.getZ(i), 'field atlas z');
      }
      assert.equal(stripe.material.bumpMap.repeat.x, field.width / 2);
      assert.equal(stripe.material.bumpMap.repeat.y, field.length / 2);
      assert.notEqual(stripe.material.map, stripe.material.bumpMap);
      assert.equal(stripe.material.bumpMap.colorSpace, THREE.NoColorSpace);
      assert.equal(stripe.material.roughnessMap.colorSpace, THREE.NoColorSpace);
    }
    const outfield = stadium.group.getObjectByName('Outfield');
    assert.equal(outfield.material.bumpMap.repeat.x, outfield.geometry.parameters.width / 2);
    assert.equal(outfield.material.bumpMap.repeat.y, outfield.geometry.parameters.height / 2);
  }
});

test('fixed short grass respects pitch markings and quality changes reduce actual drawn instances', t => {
  const { stadium } = make(t, { field: MATCH_FIELD, quality: 'high' });
  const field = stadium.group.userData.field;
  const grass = stadium.group.getObjectByName('Pitch grass detail');
  const edge = stadium.group.getObjectByName('Pitch edge grass');
  assert.equal(grass.count, 32000);
  assert.equal(edge.count, 2200);
  const values = grass.instanceMatrix.array;
  for (let i = 0; i < grass.count; i++) {
    const x = values[i * 16 + 12], z = values[i * 16 + 14];
    assert.ok(Math.abs(x) < 23.86 && Math.abs(z) < 35.86);
    assert.ok(Math.abs(z) > 0.14, 'halfway line clear');
    assert.ok(Math.abs(Math.hypot(x, z) - 6) > 0.14, 'centre circle clear');
    assert.equal(isPitchMarkingAt(x, z, field, 0.14), false, 'painted area stays unobscured');
    assert.ok(Math.hypot(values[i * 16 + 4], values[i * 16 + 5], values[i * 16 + 6]) * 0.037 < 0.041);
  }
  for (const [x, z] of [[0, 0], [6, 0], [0, -24], [14, -30], [6, -33], [0, -28], [-24, -36]]) {
    assert.equal(isPitchMarkingAt(x, z, field), true, `known field marking ${x},${z}`);
  }
  const fixed = new Float32Array(values);
  const painted = stadium.group.getObjectByName('Pitch markings');
  const lines = new Float32Array(painted.geometry.attributes.position.array);
  const material = stadium.group.getObjectByName('Pitch stripes 0').material;
  const bump = material.bumpMap;
  for (const [quality, count, edgeCount] of [['medium', 8000, 700], ['low', 0, 0], ['high', 32000, 2200]]) {
    stadium.setQuality(quality);
    assert.equal(grass.count, count);
    assert.equal(edge.count, edgeCount);
    assert.equal(grass.parent.visible, quality !== 'low');
    assert.equal(material.bumpMap, quality === 'low' ? null : bump);
    assert.equal(Boolean(material.roughnessMap), quality !== 'low');
    assert.equal(painted.visible, true);
    assert.ok(stadium.nets.every(net => net.visible));
    stadium.update(9, 1 / 60, { x: 12, y: 0.11, z: -21, vx: 2, vy: 0, vz: -3 });
  }
  assert.deepEqual(grass.instanceMatrix.array, fixed, 'ball and quality changes never slide the grass patch');
  assert.deepEqual(painted.geometry.attributes.position.array, lines, 'markings never move or change scale');
});

test('daylight, sunset and night adjust existing lamps and display luminance without rebuilding the field', t => {
  const { stadium } = make(t, { lighting: 'daylight' });
  const lamps = [];
  const displays = [];
  stadium.group.traverse(object => {
    if (object.material?.name === 'Stadium floodlight lamps') lamps.push(object.material);
    if (object.material?.name === 'Stadium perimeter display') displays.push(object.material);
  });
  assert.ok(lamps.length > 0 && displays.length > 0);
  const instance = stadium.group.getObjectByName('Pitch grass detail');
  const originalField = structuredClone(stadium.group.userData.field);
  const daylight = lamps[0].emissiveIntensity;
  stadium.setLighting('sunset');
  const sunset = lamps[0].emissiveIntensity;
  stadium.setLighting('night');
  assert.ok(lamps[0].emissiveIntensity > sunset && sunset > daylight);
  assert.ok(displays.every(material => material.color.r < 0.7));
  assert.equal(stadium.group.userData.lighting, 'night');
  stadium.setQuality('low');
  assert.equal(stadium.group.userData.lighting, 'night');
  stadium.setLighting('daylight');
  assert.equal(lamps[0].emissiveIntensity, daylight);
  assert.ok(displays.every(material => material.color.r === 1));
  assert.equal(stadium.group.getObjectByName('Pitch grass detail'), instance);
  assert.deepEqual(stadium.group.userData.field, originalField);
});

test('disposing a field releases instanced data and all surface maps once without invalidating another field', t => {
  const a = make(t, { field: MATCH_FIELD });
  const b = make(t, { field: MATCH_FIELD });
  const collect = stadium => {
    const resources = new Set();
    stadium.group.traverse(object => {
      if (object.isInstancedMesh) resources.add(object);
      if (object.geometry) resources.add(object.geometry);
      if (object.material) {
        resources.add(object.material);
        for (const value of Object.values(object.material)) if (value?.isTexture) resources.add(value);
      }
    });
    return resources;
  };
  const aResources = collect(a.stadium), bResources = collect(b.stadium);
  assert.ok([...aResources].filter(resource => resource.isTexture).length >= 9);
  assert.ok([...aResources].every(resource => !bResources.has(resource)));
  const disposedA = new Map([...aResources].map(resource => [resource, 0]));
  let disposedB = 0;
  for (const resource of aResources) resource.addEventListener('dispose', () => disposedA.set(resource, disposedA.get(resource) + 1));
  for (const resource of bResources) resource.addEventListener('dispose', () => disposedB++);
  a.stadium.setQuality('low'); // Detached micro maps still require disposal.
  a.stadium.dispose();
  a.stadium.dispose();
  assert.equal(a.stadium.group.parent, null);
  assert.ok([...disposedA.values()].every(count => count === 1));
  assert.equal(disposedB, 0);
  assert.equal(b.stadium.group.parent, b.scene);
  b.stadium.setLighting('night');
  b.stadium.dispose();
  assert.equal(disposedB, bResources.size);
});
