import * as THREE from 'three';

// The colour names describe presentation presets, not a simulated clock or
// weather system. Values are deliberately bounded for a small browser scene.
export const LIGHTING_PRESETS = Object.freeze({
  daylight: Object.freeze({
    label: 'Siang', skyTop: '#5c91bb', skyHorizon: '#dae3dc', ground: '#334a34',
    fog: '#b6c9c4', fogNear: 115, fogFar: 345,
    keyColor: '#fff0d7', keyIntensity: 2.8, keyPosition: Object.freeze([-36, 58, -12]),
    hemisphereSky: '#d2e3f3', hemisphereGround: '#385233', hemisphereIntensity: 1.22,
    fillColor: '#c7dcf4', fills: Object.freeze([0.38, 0, 0]),
    exposure: 1.02, environmentIntensity: 0.38, horizonPower: 0.5,
    emitterStrength: 4.2, emitterSize: 0.028,
  }),
  sunset: Object.freeze({
    label: 'Senja', skyTop: '#526f9a', skyHorizon: '#efbb91', ground: '#263c2d',
    fog: '#b9a99b', fogNear: 105, fogFar: 310,
    keyColor: '#ffd0a0', keyIntensity: 2.7, keyPosition: Object.freeze([-72, 27, -45]),
    hemisphereSky: '#b7c7e3', hemisphereGround: '#384a31', hemisphereIntensity: 1.0,
    fillColor: '#bad0f2', fills: Object.freeze([0.46, 0, 0]),
    exposure: 1.06, environmentIntensity: 0.34, horizonPower: 0.45,
    emitterStrength: 4.6, emitterSize: 0.034,
  }),
  night: Object.freeze({
    label: 'Malam', skyTop: '#091222', skyHorizon: '#27384b', ground: '#13231c',
    fog: '#172a36', fogNear: 95, fogFar: 285,
    keyColor: '#e1ecff', keyIntensity: 2.7, keyPosition: Object.freeze([-53, 21, -58]),
    hemisphereSky: '#8da7c6', hemisphereGround: '#263c31', hemisphereIntensity: 0.82,
    fillColor: '#d2e3ff', fills: Object.freeze([1.25, 1.05, 0.85]),
    exposure: 1.12, environmentIntensity: 0.28, horizonPower: 0.65,
    emitterStrength: 5.2, emitterSize: 0.075,
  }),
});

export function resolveLightingPreset(value) {
  return Object.hasOwn(LIGHTING_PRESETS, value) ? value : 'daylight';
}

/**
 * Original low-resolution HDR environment. RGB values are linear light and
 * stored as half floats. This is generated light data, not a downloaded sky.
 * Three.js derives its standard roughness-prefiltered environment on the GPU.
 */
export function createLightingEnvironment(value, options = {}) {
  return createLightingTexture(value, { width: 256, height: 128, ...options }, true);
}

// The visible backdrop is only the atmospheric gradient. Floodlight radiance
// belongs in reflections and material lighting, not as extra moons in the sky.
export function createLightingSky(value) {
  return createLightingTexture(value, { width: 128, height: 64 }, false);
}

function createLightingTexture(value, { width, height }, environment) {
  const key = resolveLightingPreset(value);
  const preset = LIGHTING_PRESETS[key];
  width = Math.max(16, Math.min(512, Math.round(Number.isFinite(width) ? width : 256)));
  height = Math.max(8, Math.min(256, Math.round(Number.isFinite(height) ? height : 128)));
  const top = new THREE.Color(preset.skyTop);
  const horizon = new THREE.Color(preset.skyHorizon);
  const ground = new THREE.Color(preset.ground);
  const emitterColor = new THREE.Color(preset.keyColor);
  const emitters = !environment ? [] : key === 'night'
    ? [[-53, 21, -58], [53, 21, -58], [-53, 21, 58], [53, 21, 58]]
    : [preset.keyPosition];
  const directions = emitters.map(position => new THREE.Vector3(...position).normalize());
  const data = new Uint16Array(width * height * 4);
  const colour = new THREE.Color();
  const direction = new THREE.Vector3();
  const sigma = preset.emitterSize;
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const vertical = Math.sin(latitude);
    const horizontal = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      direction.set(horizontal * Math.cos(longitude), vertical, horizontal * Math.sin(longitude));
      if (vertical >= 0) colour.copy(horizon).lerp(top, Math.pow(vertical, preset.horizonPower));
      else colour.copy(horizon).lerp(ground, Math.min(1, -vertical * 4.5)).multiplyScalar(0.62);
      let radiance = 0;
      for (const emitter of directions) {
        const separation = Math.max(0, 1 - direction.dot(emitter));
        radiance += Math.exp(-separation / (sigma * sigma)) * preset.emitterStrength;
      }
      colour.r += emitterColor.r * radiance;
      colour.g += emitterColor.g * radiance;
      colour.b += emitterColor.b * radiance;
      const index = (y * width + x) * 4;
      data[index] = THREE.DataUtils.toHalfFloat(colour.r);
      data[index + 1] = THREE.DataUtils.toHalfFloat(colour.g);
      data[index + 2] = THREE.DataUtils.toHalfFloat(colour.b);
      data[index + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.name = `Original ${key} ${environment ? 'light environment' : 'sky gradient'}`;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  texture.userData.lighting = key;
  texture.userData.kind = environment ? 'environment' : 'sky';
  return texture;
}
