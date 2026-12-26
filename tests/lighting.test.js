import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LIGHTING_PRESETS, resolveLightingPreset, createLightingEnvironment, createLightingSky } from '../src/lighting.js';

// These checks cover generated light data and color-space contracts. The
// renderer's GPU prefiltering, final pixels and frame rate are not exercised.
test('three original HDR environments are deterministic, linear and bounded in memory and radiance', t => {
  const snapshots = [];
  let totalBytes = 0;
  for (const key of ['daylight', 'sunset', 'night']) {
    const texture = createLightingEnvironment(key);
    const duplicate = createLightingEnvironment(key);
    t.after(() => { texture.dispose(); duplicate.dispose(); });
    assert.equal(texture.colorSpace, THREE.LinearSRGBColorSpace);
    assert.equal(texture.type, THREE.HalfFloatType);
    assert.equal(texture.mapping, THREE.EquirectangularReflectionMapping);
    assert.equal(texture.wrapS, THREE.RepeatWrapping);
    assert.equal(texture.generateMipmaps, false);
    assert.equal(texture.image.width, 256);
    assert.equal(texture.image.height, 128);
    assert.deepEqual(texture.image.data, duplicate.image.data, `${key} has no random light changes`);
    let peak = 0;
    for (let i = 0; i < texture.image.data.length; i++) {
      const value = THREE.DataUtils.fromHalfFloat(texture.image.data[i]);
      assert.ok(Number.isFinite(value) && value >= 0 && value < 8, `${key} has bounded linear radiance`);
      if (i % 4 === 3) assert.equal(value, 1);
      else peak = Math.max(peak, value);
    }
    assert.ok(peak > 1, 'source highlights retain HDR energy before tone mapping');
    totalBytes += texture.image.data.byteLength;
    snapshots.push(texture.image.data);
  }
  assert.ok(totalBytes <= 768 * 1024, 'all three source environments fit within 768 KiB');
  assert.notDeepEqual(snapshots[0], snapshots[1]);
  assert.notDeepEqual(snapshots[1], snapshots[2]);
});

test('visible skies remain smooth gradients while environment emitters align with the light directions', t => {
  const sample = (texture, vector) => {
    const direction = vector.clone().normalize();
    const u = Math.atan2(direction.z, direction.x) / (Math.PI * 2) + 0.5;
    const v = Math.asin(direction.y) / Math.PI + 0.5;
    const x = Math.min(texture.image.width - 1, Math.floor(u * texture.image.width));
    const y = Math.min(texture.image.height - 1, Math.floor(v * texture.image.height));
    const offset = (y * texture.image.width + x) * 4;
    return THREE.DataUtils.fromHalfFloat(texture.image.data[offset]);
  };
  for (const key of ['daylight', 'sunset', 'night']) {
    const sky = createLightingSky(key), environment = createLightingEnvironment(key);
    t.after(() => { sky.dispose(); environment.dispose(); });
    assert.equal(sky.colorSpace, THREE.LinearSRGBColorSpace);
    assert.equal(sky.image.data.byteLength, 64 * 1024);
    for (let y = 0; y < sky.image.height; y++) for (let x = 1; x < sky.image.width; x++) {
      const first = y * sky.image.width * 4, offset = first + x * 4;
      assert.deepEqual(sky.image.data.subarray(offset, offset + 4), sky.image.data.subarray(first, first + 4), 'background has no visible fake light orbs');
    }
    const positions = key === 'night'
      ? [[-53, 21, -58], [53, 21, -58], [-53, 21, 58], [53, 21, 58]]
      : [LIGHTING_PRESETS[key].keyPosition];
    for (const position of positions) {
      const direction = new THREE.Vector3(...position);
      assert.ok(sample(environment, direction) > sample(sky, direction) + 1, `${key} light source keeps its physical direction`);
    }
  }
});

test('missing lighting choices fall back safely and requested source dimensions remain capped', t => {
  for (const value of [undefined, null, 'unknown', 'toString']) assert.equal(resolveLightingPreset(value), 'daylight');
  assert.equal(resolveLightingPreset('night'), 'night');
  const tiny = createLightingEnvironment('unknown', { width: -4, height: 1 });
  const large = createLightingEnvironment('daylight', { width: 4000, height: 4000 });
  t.after(() => { tiny.dispose(); large.dispose(); });
  assert.equal(tiny.userData.lighting, 'daylight');
  assert.equal(tiny.image.width, 16); assert.equal(tiny.image.height, 8);
  assert.equal(large.image.width, 512); assert.equal(large.image.height, 256);
});
