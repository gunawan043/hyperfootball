import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTurfTextures, isPitchMarkingAt, turfColourAt } from './turf-materials.js';

const DEFAULT_FIELD = Object.freeze({
  width: 68, length: 105, goalWidth: 7.32, goalHeight: 2.44,
  ballRadius: 0.11, penaltyDepth: 16.5, penaltyWidth: 40.32,
  goalAreaDepth: 5.5, goalAreaWidth: 18.32, centreCircleRadius: 9.15,
  goalDepth: 2.2,
});

export const STADIUM_SURFACE_QUALITY = Object.freeze({
  high: Object.freeze({ pitchBlades: 32000, edgeBlades: 2200, anisotropy: 8 }),
  medium: Object.freeze({ pitchBlades: 8000, edgeBlades: 700, anisotropy: 4 }),
  low: Object.freeze({ pitchBlades: 0, edgeBlades: 0, anisotropy: 1 }),
});

// A field is rebuilt in metres; the surrounding stadium and athletes keep
// their original scale when switching between training and the 5v5 pitch.
export function resolveStadiumField(field = {}) {
  const resolved = { ...DEFAULT_FIELD };
  for (const key of Object.keys(DEFAULT_FIELD)) {
    if (Number.isFinite(field[key]) && field[key] > 0) resolved[key] = field[key];
  }
  resolved.goalZ = -resolved.length / 2;
  resolved.penaltySpotDistance = Number.isFinite(field.penaltySpotDistance)
    ? field.penaltySpotDistance : resolved.penaltyDepth * 2 / 3;
  resolved.penaltyArcRadius = Number.isFinite(field.penaltyArcRadius)
    ? field.penaltyArcRadius : resolved.centreCircleRadius;
  return resolved;
}

// Original environment, measured in metres. The playing surface is y = 0.
export function createStadium(scene, { quality = 'high', field: fieldOptions, lighting = 'daylight' } = {}) {
  const field = resolveStadiumField(fieldOptions);
  const halfWidth = field.width / 2;
  const halfLength = field.length / 2;
  const halfGoalFrame = field.goalWidth / 2 + 0.06;
  const root = new THREE.Group();
  root.name = 'Hyperfootball Training Ground';
  root.userData.field = { ...field };
  scene.add(root);
  const textures = new Set();
  const flags = [];
  const nets = [];
  const highDetail = new THREE.Group();
  highDetail.name = 'Stadium surface detail';
  root.add(highDetail);
  let disposed = false;
  const temporaryGeometries = [];
  const dummy = new THREE.Object3D();
  let seed = 943847;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  function canvasTexture(width, height, draw, repeatX = 1, repeatY = 1) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    draw(context, width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.anisotropy = 4;
    textures.add(texture);
    return texture;
  }

  const turf = createTurfTextures(field);
  for (const value of Object.values(turf)) if (value?.isTexture) textures.add(value);
  const grassMat = new THREE.MeshStandardMaterial({
    map: turf.albedo, color: 0xe8f0df, roughness: 0.97, metalness: 0,
    bumpMap: turf.bump, bumpScale: 0.012, roughnessMap: turf.roughness,
  });
  grassMat.name = 'Turf dark mowing band';
  const lightGrassMat = grassMat.clone();
  lightGrassMat.name = 'Turf light mowing band';
  lightGrassMat.color.setHex(0xf9fbf2);
  lightGrassMat.roughness = 0.94;
  const outfieldWidth = Math.max(80, field.width + 12);
  const outfieldLength = Math.max(117, field.length + 12);
  turf.detailAlbedo.repeat.set(outfieldWidth / turf.tileMetres, outfieldLength / turf.tileMetres);
  const outfieldBump = turf.bump.clone(), outfieldRoughness = turf.roughness.clone();
  for (const map of [outfieldBump, outfieldRoughness]) {
    map.repeat.set(outfieldWidth / turf.tileMetres, outfieldLength / turf.tileMetres);
    map.needsUpdate = true;
    textures.add(map);
  }
  const outfieldMat = grassMat.clone();
  outfieldMat.name = 'Outfield turf';
  outfieldMat.map = turf.detailAlbedo;
  outfieldMat.bumpMap = outfieldBump;
  outfieldMat.roughnessMap = outfieldRoughness;
  outfieldMat.color.setHex(0xc4d0b7);
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(outfieldWidth, outfieldLength), outfieldMat);
  surface.name = 'Outfield';
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.012;
  surface.receiveShadow = true;
  root.add(surface);

  const bands = [[], []];
  for (let i = 0; i < 20; i++) {
    const g = new THREE.PlaneGeometry(field.width, field.length / 20);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -halfLength + (i + 0.5) * field.length / 20);
    // Derive UVs from the final world-space plane, including its -90° rotation.
    // Both the field atlas and two-metre fibre tiles continue across every band.
    const uv = g.getAttribute('uv');
    const position = g.getAttribute('position');
    for (let n = 0; n < uv.count; n++) uv.setXY(n,
      (position.getX(n) + halfWidth) / field.width,
      (position.getZ(n) + halfLength) / field.length);
    bands[i % 2].push(g);
  }
  for (let b = 0; b < 2; b++) {
    const geometry = mergeGeometries(bands[b]);
    bands[b].forEach(g => g.dispose());
    const mesh = new THREE.Mesh(geometry, b ? lightGrassMat : grassMat);
    mesh.name = `Pitch stripes ${b}`;
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  const linePieces = [];
  const lineWidth = 0.115;
  function fieldLine(x1, z1, x2, z2, width = lineWidth) {
    const length = Math.hypot(x2 - x1, z2 - z1);
    const g = new THREE.PlaneGeometry(width, length + width * 0.35);
    g.rotateX(-Math.PI / 2);
    g.rotateY(Math.atan2(x2 - x1, z2 - z1));
    g.translate((x1 + x2) / 2, 0.017, (z1 + z2) / 2);
    linePieces.push(g);
  }
  function fieldArc(x, z, radius, from = 0, to = Math.PI * 2) {
    const segments = Math.max(16, Math.ceil((to - from) * radius * 3));
    for (let i = 0; i < segments; i++) {
      const a = from + (to - from) * i / segments;
      const b = from + (to - from) * (i + 1) / segments;
      fieldLine(x + Math.cos(a) * radius, z + Math.sin(a) * radius,
        x + Math.cos(b) * radius, z + Math.sin(b) * radius, 0.105);
    }
  }
  function fieldDot(x, z, radius = 0.16) {
    const g = new THREE.CircleGeometry(radius, 16);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.018, z);
    linePieces.push(g);
  }
  fieldLine(-halfWidth, -halfLength, halfWidth, -halfLength);
  fieldLine(-halfWidth, halfLength, halfWidth, halfLength);
  fieldLine(-halfWidth, -halfLength, -halfWidth, halfLength);
  fieldLine(halfWidth, -halfLength, halfWidth, halfLength);
  fieldLine(-halfWidth, 0, halfWidth, 0);
  fieldArc(0, 0, field.centreCircleRadius);
  fieldDot(0, 0);
  const penaltyAngle = Math.asin(THREE.MathUtils.clamp(
    (field.penaltyDepth - field.penaltySpotDistance) / field.penaltyArcRadius, 0, 1));
  for (const sign of [-1, 1]) {
    const goalZ = sign * halfLength;
    const penaltyZ = sign * (halfLength - field.penaltyDepth);
    const sixZ = sign * (halfLength - field.goalAreaDepth);
    const penaltyHalfWidth = field.penaltyWidth / 2;
    const goalAreaHalfWidth = field.goalAreaWidth / 2;
    const spotZ = sign * (halfLength - field.penaltySpotDistance);
    fieldLine(-penaltyHalfWidth, goalZ, -penaltyHalfWidth, penaltyZ);
    fieldLine(penaltyHalfWidth, goalZ, penaltyHalfWidth, penaltyZ);
    fieldLine(-penaltyHalfWidth, penaltyZ, penaltyHalfWidth, penaltyZ);
    fieldLine(-goalAreaHalfWidth, goalZ, -goalAreaHalfWidth, sixZ);
    fieldLine(goalAreaHalfWidth, goalZ, goalAreaHalfWidth, sixZ);
    fieldLine(-goalAreaHalfWidth, sixZ, goalAreaHalfWidth, sixZ);
    fieldDot(0, spotZ);
    fieldArc(0, spotZ, field.penaltyArcRadius,
      sign < 0 ? penaltyAngle : Math.PI + penaltyAngle,
      sign < 0 ? Math.PI - penaltyAngle : Math.PI * 2 - penaltyAngle);
  }
  fieldArc(-halfWidth, -halfLength, 0.9, 0, Math.PI / 2);
  fieldArc(halfWidth, -halfLength, 0.9, Math.PI / 2, Math.PI);
  fieldArc(halfWidth, halfLength, 0.9, Math.PI, Math.PI * 1.5);
  fieldArc(-halfWidth, halfLength, 0.9, Math.PI * 1.5, Math.PI * 2);
  const lineGeometry = mergeGeometries(linePieces);
  linePieces.forEach(g => g.dispose());
  const whiteLines = new THREE.Mesh(lineGeometry,
    new THREE.MeshStandardMaterial({ color: 0xe6eddf, roughness: 0.96 }));
  whiteLines.name = 'Pitch markings';
  whiteLines.receiveShadow = true;
  root.add(whiteLines);

  // A fixed, short-cut layer is distributed over the real pitch, not attached
  // to the camera or ball. Two tiny crossed triangles share one draw call.
  // Painted lines receive a clear margin so the blades never hide the rules.
  const pitchBladeGeometry = new THREE.BufferGeometry();
  pitchBladeGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.004, 0, 0, 0.004, 0, 0, 0.001, 0.037, 0.005,
    0, 0, -0.004, 0, 0, 0.004, 0.005, 0.033, 0.001,
  ], 3));
  pitchBladeGeometry.computeVertexNormals();
  const pitchBlades = new THREE.InstancedMesh(pitchBladeGeometry,
    new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.96 }),
    STADIUM_SURFACE_QUALITY.high.pitchBlades);
  pitchBlades.name = 'Pitch grass detail';
  pitchBlades.userData.bladeHeightMetres = 0.041;
  pitchBlades.receiveShadow = true;
  const bladeColour = new THREE.Color();
  let grassSeed = 514183;
  const grassRandom = () => {
    grassSeed = (Math.imul(grassSeed, 1664525) + 1013904223) >>> 0;
    return grassSeed / 4294967296;
  };
  let placedPitchBlades = 0;
  for (let attempt = 0; placedPitchBlades < STADIUM_SURFACE_QUALITY.high.pitchBlades
    && attempt < STADIUM_SURFACE_QUALITY.high.pitchBlades * 12; attempt++) {
    const x = (grassRandom() - 0.5) * field.width;
    const z = (grassRandom() - 0.5) * field.length;
    if (isPitchMarkingAt(x, z, field, 0.15)) continue;
    const i = placedPitchBlades++;
    dummy.position.set(x, 0.002, z);
    dummy.rotation.set(0, grassRandom() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.65 + grassRandom() * 0.45);
    dummy.updateMatrix();
    pitchBlades.setMatrixAt(i, dummy.matrix);
    const rgb = turfColourAt(x, z, field);
    bladeColour.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
    bladeColour.multiplyScalar(0.86 + grassRandom() * 0.24);
    pitchBlades.setColorAt(i, bladeColour);
  }
  pitchBlades.count = placedPitchBlades;
  pitchBlades.computeBoundingSphere();
  highDetail.add(pitchBlades);

  const groups = new Map();
  function addGeometry(material, geometry, cast = false, receive = true) {
    if (!groups.has(material)) groups.set(material, { geometries: [], cast, receive });
    groups.get(material).geometries.push(geometry);
  }
  function box(mat, x, y, z, width, height, depth, cast = false) {
    const g = new THREE.BoxGeometry(width, height, depth);
    g.translate(x, y, z);
    addGeometry(mat, g, cast);
  }
  function cylinderBetween(mat, from, to, radius = 0.06, segments = 8, cast = false) {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(radius, radius, direction.length(), segments);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    const mid = a.add(b).multiplyScalar(0.5);
    g.translate(mid.x, mid.y, mid.z);
    addGeometry(mat, g, cast);
  }

  const postMat = new THREE.MeshStandardMaterial({ color: 0xe8eee7, roughness: 0.37, metalness: 0.24 });
  const netMat = new THREE.LineBasicMaterial({ color: 0xe8f1e8, transparent: true, opacity: 0.55 });
  for (const sign of [-1, 1]) {
    const z0 = sign * halfLength;
    const z1 = z0 + sign * field.goalDepth;
    // Frame centres sit outside the 7.32 x 2.44 m clear goal opening.
    const top = field.goalHeight + 0.06;
    const rearTop = top - 0.56;
    for (const x of [-halfGoalFrame, halfGoalFrame]) {
      cylinderBetween(postMat, [x, 0, z0], [x, top, z0], 0.06, 12, true);
      cylinderBetween(postMat, [x, 0.03, z1], [x, rearTop, z1], 0.026, 6, true);
      cylinderBetween(postMat, [x, rearTop, z1], [x, top, z0], 0.026, 6, true);
      cylinderBetween(postMat, [x, 0.03, z0], [x, 0.03, z1], 0.026, 6, true);
    }
    cylinderBetween(postMat, [-halfGoalFrame, top, z0], [halfGoalFrame, top, z0], 0.06, 12, true);
    cylinderBetween(postMat, [-halfGoalFrame, rearTop, z1], [halfGoalFrame, rearTop, z1], 0.026, 6, true);
    cylinderBetween(postMat, [-halfGoalFrame, 0.03, z1], [halfGoalFrame, 0.03, z1], 0.026, 6, true);
    const positions = [];
    const segment = (a, b) => positions.push(...a, ...b);
    // Rear net and roof: a fine square mesh in a supported, sloping frame.
    for (let i = 0; i <= 48; i++) {
      const x = -halfGoalFrame + halfGoalFrame * 2 * i / 48;
      segment([x, 0.04, z1], [x, rearTop, z1]);
      segment([x, rearTop, z1], [x, top, z0]);
    }
    for (let i = 0; i <= 13; i++) {
      const y = 0.04 + (rearTop - 0.04) * i / 13;
      segment([-halfGoalFrame, y, z1], [halfGoalFrame, y, z1]);
    }
    for (let i = 0; i <= 15; i++) {
      const t = i / 15;
      const z = THREE.MathUtils.lerp(z0, z1, t);
      const y = THREE.MathUtils.lerp(top, rearTop, t);
      segment([-halfGoalFrame, y, z], [halfGoalFrame, y, z]);
      for (const x of [-halfGoalFrame, halfGoalFrame]) segment([x, 0.04, z], [x, y, z]);
    }
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      for (const x of [-halfGoalFrame, halfGoalFrame]) {
        segment([x, Math.max(0.04, top * t), z0], [x, Math.max(0.04, rearTop * t), z1]);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mesh = new THREE.LineSegments(geometry, netMat);
    mesh.name = `Goal net ${sign}`;
    mesh.userData.goalZ = z0;
    mesh.frustumCulled = false;
    root.add(mesh);
    nets.push({ mesh, sign, base: new Float32Array(positions), ripple: 0, lastInNet: false, hitX: 0, hitY: 0 });
  }

  const pavingMat = new THREE.MeshStandardMaterial({ color: 0x455454, roughness: 1 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x778887, roughness: 0.92 });
  const facadeMat = new THREE.MeshStandardMaterial({ color: 0x183c43, roughness: 0.84 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3c5559, roughness: 0.55, metalness: 0.58 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x29464d, roughness: 0.62, metalness: 0.35, side: THREE.DoubleSide });
  const paleMetalMat = new THREE.MeshStandardMaterial({ color: 0x9aafaf, roughness: 0.45, metalness: 0.6 });
  box(pavingMat, 0, -0.18, 0, 160, 0.22, 190);
  for (const sign of [-1, 1]) {
    // Sideline stand: eight concrete terraces with open aisles.
    for (let row = 0; row < 8; row++) {
      box(concreteMat, sign * (41.4 + row), 0.22 + row * 0.49, 0, 1.1, 0.38, 109);
    }
    box(facadeMat, sign * 49.6, 2.35, 0, 1.0, 4.7, 111);
    box(roofMat, sign * 45.3, 8.8, 0, 11.5, 0.24, 113);
    box(paleMetalMat, sign * 39.55, 8.78, 0, 0.12, 0.32, 113);
    for (let z = -52; z <= 52; z += 13) {
      cylinderBetween(metalMat, [sign * 49, 1.8, z], [sign * 49, 8.65, z], 0.11, 8);
      cylinderBetween(metalMat, [sign * 49, 6.2, z], [sign * 40, 8.6, z], 0.07, 6);
      cylinderBetween(paleMetalMat, [sign * 40.65, 0.28, z], [sign * 48.4, 4.3, z], 0.04, 6);
    }
    for (let row = 0; row < 6; row++) {
      box(concreteMat, 0, 0.22 + row * 0.49, sign * (60.3 + row), 80, 0.38, 1.1);
    }
    box(facadeMat, 0, 1.9, sign * 66.5, 83, 3.8, 0.8);
    cylinderBetween(paleMetalMat, [-40, 1.22, sign * 59.7], [40, 1.22, sign * 59.7], 0.035, 6);
    for (let x = -40; x <= 40; x += 5) {
      cylinderBetween(paleMetalMat, [x, 0.2, sign * 59.7], [x, 1.22, sign * 59.7], 0.035, 6);
    }
  }

  const seatParts = [new THREE.BoxGeometry(0.45, 0.075, 0.4), new THREE.BoxGeometry(0.45, 0.36, 0.075)];
  seatParts[0].translate(0, 0.11, 0);
  seatParts[1].translate(0, 0.3, -0.18);
  const seatGeometry = mergeGeometries(seatParts);
  seatParts.forEach(g => g.dispose());
  const seatTransforms = [];
  for (const sign of [-1, 1]) {
    for (let row = 0; row < 8; row++) {
      for (let n = 0; n < 174; n++) {
        if (n % 26 >= 23) continue;
        seatTransforms.push([sign * (41.2 + row), 0.43 + row * 0.49, -51.9 + n * 0.6, -sign * Math.PI / 2, n, row]);
      }
    }
    for (let row = 0; row < 6; row++) {
      for (let n = 0; n < 126; n++) {
        if (n % 26 >= 23) continue;
        seatTransforms.push([-37.5 + n * 0.6, 0.43 + row * 0.49, sign * (60.1 + row), sign > 0 ? Math.PI : 0, n, row]);
      }
    }
  }
  const seats = new THREE.InstancedMesh(seatGeometry,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.1 }), seatTransforms.length);
  const seatColor = new THREE.Color();
  seatTransforms.forEach(([x, y, z, heading, col, row], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, heading, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    seats.setMatrixAt(i, dummy.matrix);
    const lightPattern = ((Math.floor(col / 6) + row) % 13 === 0) || (row === 3 && col % 26 < 12);
    seatColor.setHex(lightPattern ? 0xb2c8c4 : random() < 0.38 ? 0x205365 : 0x2c6873);
    seatColor.multiplyScalar(0.88 + random() * 0.22);
    seats.setColorAt(i, seatColor);
  });
  seats.receiveShadow = true;
  root.add(seats);

  const advertising = canvasTexture(3072, 256, (ctx, w, h) => {
    ctx.fillStyle = '#122d35';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d3f37c';
    ctx.fillRect(0, 0, w / 3, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 84px Arial, sans-serif';
    ctx.fillStyle = '#142c32';
    ctx.fillText('HYPERFOOTBALL', w / 6, h / 2);
    ctx.fillStyle = '#eaf3ef';
    ctx.font = '700 70px Arial, sans-serif';
    ctx.fillText('PLAY WITH PURPOSE', w / 2, h / 2);
    ctx.fillStyle = '#b9d9cd';
    ctx.fillText('TRAINING GROUND', w * 5 / 6, h / 2);
  });
  const adBackMat = new THREE.MeshStandardMaterial({ color: 0x18333b, roughness: 0.75 });
  const sideTexture = advertising.clone();
  sideTexture.repeat.set(3, 1);
  sideTexture.needsUpdate = true;
  textures.add(sideTexture);
  const endTexture = advertising.clone();
  endTexture.repeat.set(2, 1);
  endTexture.needsUpdate = true;
  textures.add(endTexture);
  const sideAdMat = new THREE.MeshBasicMaterial({ map: sideTexture, toneMapped: false });
  const endAdMat = new THREE.MeshBasicMaterial({ map: endTexture, toneMapped: false });
  sideAdMat.name = endAdMat.name = 'Stadium perimeter display';
  for (const sign of [-1, 1]) {
    box(adBackMat, sign * 38.1, 0.5, 0, 0.16, 0.95, 109);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(109, 0.88), sideAdMat);
    side.position.set(sign * 38, 0.5, 0);
    side.rotation.y = -sign * Math.PI / 2;
    root.add(side);
    box(adBackMat, 0, 0.5, sign * 57.8, 76, 0.95, 0.16);
    const end = new THREE.Mesh(new THREE.PlaneGeometry(76, 0.88), endAdMat);
    end.position.set(0, 0.5, sign * 57.7);
    end.rotation.y = sign > 0 ? Math.PI : 0;
    root.add(end);
  }

  const boardTexture = canvasTexture(1536, 512, (ctx, w, h) => {
    ctx.fillStyle = '#0b2027';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cdeb88';
    ctx.fillRect(0, 0, w, 9);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e8f1eb';
    ctx.font = '800 118px Arial, sans-serif';
    ctx.fillText('HYPERFOOTBALL', w / 2, 205);
    ctx.fillStyle = '#9ebcb7';
    ctx.font = '500 48px Arial, sans-serif';
    ctx.fillText('TRAINING GROUND', w / 2, 343);
  });
  box(facadeMat, 0, 8.2, -67.2, 15.6, 5.4, 0.5);
  for (const x of [-6, 6]) box(metalMat, x, 4.4, -67.3, 0.35, 8.8, 0.35);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(15, 5),
    new THREE.MeshBasicMaterial({ map: boardTexture, toneMapped: false }));
  board.material.name = 'Stadium scoreboard display';
  board.position.set(0, 8.2, -66.92);
  root.add(board);

  const lampMat = new THREE.MeshStandardMaterial({ color: 0xe9e5c8, emissive: 0xaaa788, emissiveIntensity: 0.24, roughness: 0.4 });
  lampMat.name = 'Stadium floodlight lamps';
  for (const xSign of [-1, 1]) for (const zSign of [-1, 1]) {
    const x = xSign * 53;
    const z = zSign * 58;
    cylinderBetween(metalMat, [x, 0, z], [x, 21, z], 0.2, 8);
    const rig = new THREE.Group();
    rig.position.set(x, 20.1, z);
    rig.rotation.y = Math.atan2(-x, -z);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.1, 0.2), metalMat);
    rig.add(frame);
    for (let row = 0; row < 2; row++) for (let col = 0; col < 5; col++) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.57), lampMat);
      lamp.position.set((col - 2) * 0.96, (row - 0.5) * 0.87, 0.11);
      rig.add(lamp);
    }
    // Bake each floodlight rig into two shared material batches.
    rig.updateMatrixWorld(true);
    rig.traverse(child => {
      if (!child.isMesh) return;
      const g = child.geometry.clone();
      g.applyMatrix4(child.matrixWorld);
      addGeometry(child.material, g);
      child.geometry.dispose();
    });
  }

  for (const xSign of [-1, 1]) for (const zSign of [-1, 1]) {
    const x = xSign * halfWidth;
    const z = zSign * halfLength;
    cylinderBetween(postMat, [x, 0, z], [x, 1.48, z], 0.018, 6);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.43, 0.29, 6, 3),
      new THREE.MeshStandardMaterial({ color: 0xd9f38a, roughness: 0.9, side: THREE.DoubleSide }));
    cloth.geometry.translate(0.215, -0.145, 0);
    cloth.position.set(x, 1.48, z);
    cloth.name = `Corner flag ${xSign},${zSign}`;
    cloth.rotation.y = 0.35 + zSign * 0.6;
    cloth.userData.base = new Float32Array(cloth.geometry.attributes.position.array);
    root.add(cloth);
    flags.push(cloth);
  }

  // Soft silhouettes outside the ground keep the horizon grounded without a sky image.
  const treeTrunk = new THREE.CylinderGeometry(0.2, 0.38, 7, 6);
  const foliagePieces = [];
  for (const [x, y, z, scale] of [[0, 7.2, 0, 3.7], [-1.6, 5.7, 0.8, 2.7], [1.8, 5.9, -0.6, 2.5]]) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(scale, scale * 1.25, scale);
    g.translate(x, y, z);
    foliagePieces.push(g);
  }
  const foliageGeometry = mergeGeometries(foliagePieces);
  foliagePieces.forEach(g => g.dispose());
  const treeCount = 70;
  const trunks = new THREE.InstancedMesh(treeTrunk,
    new THREE.MeshStandardMaterial({ color: 0x5e6250, roughness: 1 }), treeCount);
  const canopies = new THREE.InstancedMesh(foliageGeometry,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), treeCount);
  for (let i = 0; i < treeCount; i++) {
    const a = i / treeCount * Math.PI * 2;
    const x = Math.cos(a) * (80 + random() * 24);
    const z = Math.sin(a) * (99 + random() * 29);
    const s = 0.72 + random() * 0.7;
    dummy.position.set(x, 3.5 * s, z);
    dummy.rotation.set(0, random() * Math.PI, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 0;
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);
    seatColor.setHSL(0.27 + random() * 0.06, 0.19 + random() * 0.16, 0.19 + random() * 0.10);
    canopies.setColorAt(i, seatColor);
  }
  root.add(trunks, canopies);

  const distantMat = new THREE.MeshStandardMaterial({ color: 0x819293, roughness: 0.95 });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x425f66, roughness: 0.65, metalness: 0.2 });
  for (let i = 0; i < 14; i++) {
    const x = -110 + i * 17 + random() * 8;
    const z = -133 - random() * 23;
    const height = 8 + random() * 15;
    const width = 9 + random() * 13;
    box(distantMat, x, height / 2 - 1, z, width, height, 12 + random() * 8);
    for (let y = 4; y < height - 2; y += 3.1) box(windowMat, x, y, z + 10.1, width * 0.82, 0.85, 0.05);
  }

  const bladeGeometry = new THREE.BufferGeometry();
  bladeGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.014, 0, 0, 0.014, 0, 0, 0.007, 0.11, 0.012], 3));
  bladeGeometry.computeVertexNormals();
  const blades = new THREE.InstancedMesh(bladeGeometry,
    new THREE.MeshStandardMaterial({ color: 0x57874d, side: THREE.DoubleSide, roughness: 1 }), 2200);
  blades.name = 'Pitch edge grass';
  for (let i = 0; i < 2200; i++) {
    const side = i % 4;
    let x, z;
    if (side < 2) {
      x = (side ? 1 : -1) * (halfWidth + 0.2 + random() * 2.9);
      z = (random() - 0.5) * (field.length + 6);
    } else {
      x = (random() - 0.5) * (field.width + 7);
      z = (side === 2 ? -1 : 1) * (halfLength + 0.2 + random() * 3.0);
    }
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.5 + random() * 0.8);
    dummy.updateMatrix();
    blades.setMatrixAt(i, dummy.matrix);
  }
  highDetail.add(blades);

  for (const [material, batch] of groups) {
    // Every generated primitive is non-indexed before merging so plane lamps and
    // structural boxes can share a batch even when their attributes differ.
    const geometries = batch.geometries.map(g => {
      const out = g.index ? g.toNonIndexed() : g.clone();
      g.dispose();
      if (out.getAttribute('uv')) out.deleteAttribute('uv');
      return out;
    });
    const geometry = mergeGeometries(geometries);
    geometries.forEach(g => g.dispose());
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = batch.cast;
    mesh.receiveShadow = batch.receive;
    root.add(mesh);
  }

  function setQuality(value) {
    if (disposed) return;
    quality = STADIUM_SURFACE_QUALITY[value] ? value : 'medium';
    const settings = STADIUM_SURFACE_QUALITY[quality];
    highDetail.visible = quality !== 'low';
    pitchBlades.count = Math.min(placedPitchBlades, settings.pitchBlades);
    blades.count = settings.edgeBlades;
    const detail = quality !== 'low';
    for (const [material, bump, roughness] of [
      [grassMat, turf.bump, turf.roughness],
      [lightGrassMat, turf.bump, turf.roughness],
      [outfieldMat, outfieldBump, outfieldRoughness],
    ]) {
      const nextBump = detail ? bump : null, nextRoughness = detail ? roughness : null;
      if (material.bumpMap !== nextBump || material.roughnessMap !== nextRoughness) {
        material.bumpMap = nextBump; material.roughnessMap = nextRoughness;
        material.needsUpdate = true;
      }
    }
    for (const texture of textures) if (texture.anisotropy !== settings.anisotropy) {
      texture.anisotropy = settings.anisotropy;
      texture.needsUpdate = true;
    }
    for (const net of nets) net.mesh.visible = true;
    root.userData.surfaceQuality = { quality, pitchBlades: pitchBlades.count, edgeBlades: blades.count, tileMetres: turf.tileMetres };
  }

  function setLighting(value) {
    if (disposed) return;
    lighting = ['daylight', 'sunset', 'night'].includes(value) ? value : 'daylight';
    lampMat.emissiveIntensity = lighting === 'night' ? 4.4 : lighting === 'sunset' ? 0.42 : 0.04;
    lampMat.emissive.setHex(lighting === 'daylight' ? 0xeee8cd : 0xd7e8ff);
    const boardLevel = lighting === 'night' ? 0.58 : lighting === 'sunset' ? 0.86 : 1;
    sideAdMat.color.setScalar(boardLevel);
    endAdMat.color.setScalar(boardLevel);
    board.material.color.setScalar(lighting === 'night' ? 0.68 : lighting === 'sunset' ? 0.91 : 1);
    root.userData.lighting = lighting;
  }
  setQuality(quality);
  setLighting(lighting);

  return {
    group: root,
    nets: nets.map(n => n.mesh),
    setQuality,
    setLighting,
    update(time, dt = 1 / 60, ball) {
      for (let i = 0; i < flags.length; i++) {
        const flag = flags[i];
        const positions = flag.geometry.attributes.position;
        const base = flag.userData.base;
        for (let n = 0; n < positions.count; n++) {
          const x = base[n * 3];
          positions.setZ(n, Math.sin(time * 3.2 + x * 12 + i) * 0.035 * x / 0.43);
        }
        positions.needsUpdate = true;
      }
      if (!ball) return;
      for (const net of nets) {
        const inside = Math.abs(ball.x) < halfGoalFrame + 0.08 && ball.y < field.goalHeight + 0.16
          && ball.z * net.sign > halfLength && ball.z * net.sign < halfLength + field.goalDepth + 0.6;
        if (inside && !net.lastInNet && Math.hypot(ball.vx || 0, ball.vy || 0, ball.vz || 0) > 2) {
          net.ripple = 1;
          net.hitX = ball.x;
          net.hitY = ball.y;
        }
        net.lastInNet = inside;
        if (net.ripple <= 0) continue;
        net.ripple = Math.max(0, net.ripple - dt * 0.8);
        const positions = net.mesh.geometry.attributes.position;
        const base = net.base;
        for (let n = 0; n < positions.count; n++) {
          const x = base[n * 3];
          const y = base[n * 3 + 1];
          const z = base[n * 3 + 2];
          const distance = Math.hypot(x - net.hitX, y - net.hitY);
          const border = Math.min(1, Math.max(0, (Math.abs(z) - halfLength) * 2), Math.max(0, (halfGoalFrame - Math.abs(x)) * 2), Math.max(0, y * 2));
          const ripple = Math.sin((1 - net.ripple) * 24 - distance * 2.5)
            * 0.12 * net.ripple * Math.exp(-distance * 0.45) * border;
          positions.setZ(n, z + ripple * net.sign);
        }
        positions.needsUpdate = true;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      const materials = new Set();
      const geometries = new Set();
      root.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) {
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
        }
      });
      geometries.forEach(g => g.dispose());
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
      temporaryGeometries.forEach(g => g.dispose());
    },
  };
}
