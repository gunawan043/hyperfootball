import * as THREE from 'three';

// Original deterministic surface data. Albedo is sRGB; height and roughness
// are scalar data and deliberately use NoColorSpace.
export const TURF_TILE_METRES = 2;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = value => value * value * (3 - 2 * value);
const mix = (a, b, t) => a + (b - a) * t;
const hash = (x, z, seed = 93217) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ seed;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967295;
};
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), tx = smooth(x - ix), tz = smooth(z - iz);
  return mix(mix(hash(ix, iz, seed), hash(ix + 1, iz, seed), tx),
    mix(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), tx), tz);
}

/** Soft usage patterns in metres, mirrored at the two goal ends. */
export function turfWearAt(x, z, field) {
  const endDistance = field.length / 2 - Math.abs(z);
  const mouth = Math.exp(-(x * x / 15.5 + (endDistance - 1.65) ** 2 / 7.8));
  const centre = Math.exp(-(x * x / 17 + z * z / 26));
  const spotDistance = field.length / 2 - (field.penaltySpotDistance ?? field.penaltyDepth * 2 / 3);
  const penalty = Math.exp(-(x * x / 3.6 + (Math.abs(z) - spotDistance) ** 2 / 3.6));
  return clamp(mouth * 0.34 + centre * 0.13 + penalty * 0.08, 0, 0.42);
}

export function turfColourAt(x, z, field) {
  const broad = noise(x * 0.15, z * 0.15, 91283) - 0.5;
  const patches = noise(x * 1.25, z * 1.25, 63317) - 0.5;
  const small = noise(x * 6.1, z * 6.1, 31937) - 0.5;
  const wear = turfWearAt(x, z, field) * (0.83 + noise(x * 2, z * 2, 71233) * 0.34);
  const shade = broad * 13 + patches * 9 + small * 4;
  return [
    clamp(74 + shade + wear * 43, 0, 255),
    clamp(112 + shade - wear * 19, 0, 255),
    clamp(48 + shade * 0.62 - wear * 7, 0, 255),
  ];
}

function texture(data, size, name, colorSpace, repeatX = 1, repeatY = 1) {
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.name = name;
  map.colorSpace = colorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

export function createTurfTextures(field, { atlasSize = 1024, detailSize = 256 } = {}) {
  const atlas = new Uint8Array(atlasSize * atlasSize * 4);
  for (let y = 0; y < atlasSize; y++) {
    const z = (y / (atlasSize - 1) - 0.5) * field.length;
    for (let x = 0; x < atlasSize; x++) {
      const worldX = (x / (atlasSize - 1) - 0.5) * field.width;
      const rgb = turfColourAt(worldX, z, field);
      const i = (y * atlasSize + x) * 4;
      atlas[i] = rgb[0]; atlas[i + 1] = rgb[1]; atlas[i + 2] = rgb[2]; atlas[i + 3] = 255;
    }
  }

  const detail = new Uint8Array(detailSize * detailSize * 4);
  const height = new Uint8Array(detail.length);
  const roughness = new Uint8Array(detail.length);
  // A short directional fibre pattern over granular blades, not flat white
  // noise. Integer frequencies keep opposite tile edges continuous.
  for (let y = 0; y < detailSize; y++) {
    for (let x = 0; x < detailSize; x++) {
      const u = x / detailSize, v = y / detailSize;
      const grain = hash(x, y, 93191);
      const fibres = Math.sin((u * 67 + Math.sin(v * Math.PI * 12) * 0.34) * Math.PI * 2)
        * Math.sin(v * Math.PI * 28 + u * Math.PI * 8);
      const fine = (grain - 0.5) * 28 + fibres * 11;
      const i = (y * detailSize + x) * 4;
      detail[i] = 72 + fine * 0.7;
      detail[i + 1] = 109 + fine;
      detail[i + 2] = 46 + fine * 0.5;
      detail[i + 3] = 255;
      const h = clamp(133 + fibres * 42 + (grain - 0.5) * 50, 0, 255);
      const r = clamp(229 - fibres * 12 + (grain - 0.5) * 17, 190, 250);
      for (let c = 0; c < 3; c++) { height[i + c] = h; roughness[i + c] = r; }
      height[i + 3] = roughness[i + 3] = 255;
    }
  }
  const repeats = [field.width / TURF_TILE_METRES, field.length / TURF_TILE_METRES];
  const albedo = texture(atlas, atlasSize, 'Turf field albedo', THREE.SRGBColorSpace);
  albedo.wrapS = albedo.wrapT = THREE.ClampToEdgeWrapping;
  const detailAlbedo = texture(detail, detailSize, 'Turf detail albedo', THREE.SRGBColorSpace, ...repeats);
  const bump = texture(height, detailSize, 'Turf blade height', THREE.NoColorSpace, ...repeats);
  const roughnessMap = texture(roughness, detailSize, 'Turf blade roughness', THREE.NoColorSpace, ...repeats);
  return { albedo, detailAlbedo, bump, roughness: roughnessMap, tileMetres: TURF_TILE_METRES };
}

/** Excludes fixed grass detail from the actual painted football markings. */
export function isPitchMarkingAt(x, z, field, margin = 0.15) {
  const hw = field.width / 2, hl = field.length / 2;
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax >= hw - margin || az >= hl - margin || az < margin) return true;
  if (Math.abs(Math.hypot(x, z) - field.centreCircleRadius) < margin || Math.hypot(x, z) < 0.16 + margin) return true;
  for (const sign of [-1, 1]) {
    const longitudinal = z * sign;
    for (const [depth, width] of [[field.penaltyDepth, field.penaltyWidth], [field.goalAreaDepth, field.goalAreaWidth]]) {
      const front = hl - depth, half = width / 2;
      if (Math.abs(longitudinal - front) < margin && ax < half + margin) return true;
      if (Math.abs(ax - half) < margin && longitudinal >= front - margin) return true;
    }
    const spot = hl - (field.penaltySpotDistance ?? field.penaltyDepth * 2 / 3);
    const spotDistance = Math.hypot(x, longitudinal - spot);
    if (spotDistance < 0.16 + margin) return true;
    if (longitudinal < hl - field.penaltyDepth + margin
      && Math.abs(spotDistance - (field.penaltyArcRadius ?? field.centreCircleRadius)) < margin) return true;
  }
  if (Math.abs(Math.hypot(hw - ax, hl - az) - 0.9) < margin) return true;
  return false;
}
