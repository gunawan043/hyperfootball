import * as THREE from 'three';

// Original procedural surface maps. These small tiles are shared by every
// athlete; the last actor releases them when a roster/scene is discarded.
let shared = null;
let references = 0;

const clampByte = value => Math.max(0, Math.min(255, Math.round(value)));
const noise = (x, y, salt = 0) => {
  let value = Math.imul(x + 17, 374761393) ^ Math.imul(y + 29, 668265263) ^ salt;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
};

function tile(name, size, sample, { repeat = 1, color = false } = {}) {
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const value = clampByte(sample(x, y, size));
    const offset = (y * size + x) * 4;
    bytes[offset] = bytes[offset + 1] = bytes[offset + 2] = value;
    bytes[offset + 3] = 255;
  }
  const texture = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = name;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function makeMaps() {
  const fabricBump = tile('Athlete woven height', 128, (x, y) => {
    const threadX = Math.sin(x * Math.PI / 2), threadY = Math.sin(y * Math.PI / 2);
    const alternating = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2) ? threadX : threadY;
    return 128 + alternating * 33 + (noise(x, y, 31) - 0.5) * 13;
  }, { repeat: 5 });
  const fabricRoughness = tile('Athlete woven roughness', 128, (x, y) =>
    224 + Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2) * 12 + noise(x, y, 51) * 12,
  { repeat: 5 });
  const skinBump = tile('Athlete skin pores', 128, (x, y) => {
    const n = noise(x, y, 991);
    return 137 + (n - 0.5) * 22 - (n > 0.91 ? 35 : 0);
  }, { repeat: 2 });
  const skinRoughness = tile('Athlete skin roughness', 128, (x, y) => 209 + noise(x, y, 117) * 34, { repeat: 2 });
  const bootBump = tile('Athlete boot grain', 64, (x, y) => 128 + (noise(x, y, 416) - 0.5) * 42, { repeat: 3 });
  const bootRoughness = tile('Athlete boot roughness', 64, (x, y) => 212 + noise(x, y, 421) * 34, { repeat: 3 });

  // Albedo patterns remain present at distant LODs, so team identity does not
  // disappear when the fine geometry and micro-surface maps are disabled.
  const homePattern = tile('Nusa original woven panels', 128, (x, y, size) => {
    const u = x / size, v = y / size;
    const panel = Math.abs(u - 0.25) < 0.10 || Math.abs(u - 0.75) < 0.10;
    const stripe = ((x + Math.floor(y / 2)) % 17) < 2;
    return (panel ? 232 : 250) - (stripe ? 8 : 0) - Math.sin(v * Math.PI) * 3;
  }, { color: true });
  const awayPattern = tile('Samudra original diagonal panels', 128, (x, y) =>
    ((x + y * 2) % 48) < 15 ? 231 : 249, { color: true });
  const homeKeeperPattern = tile('Nusa keeper original bands', 128, (_x, y) => (Math.floor(y / 16) % 2) ? 235 : 252, { color: true });
  const awayKeeperPattern = tile('Samudra keeper original bands', 128, (x, y) => ((x - y + 128) % 32) < 5 ? 225 : 249, { color: true });
  return Object.freeze({ fabricBump, fabricRoughness, skinBump, skinRoughness, bootBump, bootRoughness,
    homePattern, awayPattern, homeKeeperPattern, awayKeeperPattern });
}

export function acquirePlayerSurfaceMaps() {
  if (!shared) shared = makeMaps();
  references += 1;
  const maps = shared;
  let released = false;
  return {
    maps,
    release() {
      if (released) return;
      released = true;
      references -= 1;
      if (references === 0) {
        for (const texture of Object.values(maps)) texture.dispose();
        if (shared === maps) shared = null;
      }
    },
  };
}
