import * as THREE from 'three';
import { acquirePlayerSurfaceMaps } from './player-materials.js';
import { resolveRealMadridAppearance, resolveRealMadridKit } from './real-madrid-appearance.js';

/**
 * Original, procedurally modelled athlete with a small articulated rig.
 * All dimensions are in metres. Local +Z is forward and the soles rest at Y=0.
 * This is an animated prototype model, not a photogrammetry or mocap asset.
 */
export function createFootballer({ number = 10, name = 'ARDI', team = 'home', isKeeper = false, quality = 'high', clubId = null, playerId = null } = {}) {
  const group = new THREE.Group();
  group.name = `footballer-${name.toLowerCase().replace(/\s+/g, '-')}`;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const surfaceLease = acquirePlayerSurfaceMaps();
  const surface = surfaceLease.maps;
  const detailGroups = [];
  let detailTier = null;
  let disposed = false;
  const isHome = team === 'home';
  const realMadrid = resolveRealMadridAppearance({ clubId, playerId, name, isKeeper });
  const realMadridKit = resolveRealMadridKit({ clubId, isKeeper });
  const kit = isKeeper
    ? isHome
      ? { shirt: '#dba329', trim: '#292d2c', shorts: '#1b2429', socks: '#dba329', ink: '#182329' }
      : { shirt: '#7853a5', trim: '#c9e4d8', shorts: '#262733', socks: '#7853a5', ink: '#f2f4ed' }
    : isHome
      ? { shirt: '#1763b5', trim: '#bde9e6', shorts: '#eef3ef', socks: '#133f7b', ink: '#f4fbf5' }
      : { shirt: '#c54e45', trim: '#f4b8a2', shorts: '#18212b', socks: '#b7433e', ink: '#fff5e8' };
  if (realMadridKit) Object.assign(kit, realMadridKit);
  const skinColor = realMadrid?.skin ?? (isKeeper ? '#bd8663' : number === 7 ? '#744a34' : isHome ? '#a67551' : '#c28b66');
  const makeMaterial = (options, physical = false) => {
    const material = physical ? new THREE.MeshPhysicalMaterial(options) : new THREE.MeshStandardMaterial(options);
    materials.add(material);
    return material;
  };
  const kitPattern = isKeeper ? isHome ? surface.homeKeeperPattern : surface.awayKeeperPattern : isHome ? surface.homePattern : surface.awayPattern;
  const cloth = makeMaterial({ name: 'Jersey fabric', color: kit.shirt, map: kitPattern, roughness: 0.86, metalness: 0,
    sheen: 0.18, sheenColor: kit.trim, sheenRoughness: 0.92, envMapIntensity: 0.35 }, true);
  const shorts = makeMaterial({ name: 'Shorts fabric', color: kit.shorts, roughness: 0.92, envMapIntensity: 0.25 });
  const socks = makeMaterial({ name: 'Socks fabric', color: kit.socks, roughness: 0.96, envMapIntensity: 0.2 });
  const trim = makeMaterial({ name: 'Kit trim', color: kit.trim, roughness: 0.86, envMapIntensity: 0.3 });
  const skin = makeMaterial({ name: 'Athlete skin', color: skinColor, roughness: 0.76, metalness: 0, envMapIntensity: 0.28 });
  const hair = makeMaterial({ color: realMadrid?.hair ?? (number === 4 ? '#352820' : '#201b17'), roughness: 1 });
  const boots = makeMaterial({ name: 'Boot upper', color: realMadrid?.boots ?? (isKeeper ? '#e8ece1' : number === 7 ? '#dae56d' : '#e9f2ee'), roughness: 0.56, envMapIntensity: 0.6 });
  const sole = makeMaterial({ color: '#192125', roughness: 0.9 });
  const eye = makeMaterial({ color: '#211e1a', roughness: 0.4 });
  const glove = makeMaterial({ color: '#e1e5d8', roughness: 0.8 });
  const seam = makeMaterial({ name: 'Kit stitching', color: new THREE.Color(kit.shirt).lerp(new THREE.Color(kit.trim), 0.35), roughness: 0.94 });
  const lace = makeMaterial({ name: 'Boot laces', color: '#68746a', roughness: 0.93 });
  const sclera = makeMaterial({ color: '#c4c2ad', roughness: 0.52 });
  const iris = makeMaterial({ color: '#3e2c21', roughness: 0.36 });
  const lip = makeMaterial({ color: new THREE.Color(skinColor).multiplyScalar(0.57), roughness: 0.74 });

  const sphere = new THREE.SphereGeometry(1, 14, 12);
  geometries.add(sphere);
  const shape = (parent, geometry, material, position = [0, 0, 0], scale = null) => {
    geometries.add(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const ellipsoid = (parent, material, position, scale) => shape(parent, sphere, material, position, scale);
  const detailGroup = (parent, name, tier = 'high') => {
    const node = new THREE.Group();
    node.name = name;
    node.userData.detailLevel = tier;
    detailGroups.push({ node, tier });
    parent.add(node);
    return node;
  };
  const seamBetween = (parent, material, from, to, radius = 0.0022) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    const mesh = shape(parent, new THREE.CylinderGeometry(radius, radius, direction.length(), 5), material);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    mesh.position.copy(a.add(b).multiplyScalar(0.5));
    return mesh;
  };

  // Elliptical cross sections produce shoulders, hips and limbs rather than
  // cylinders. Each row is [height, half-width, half-depth, optional depth shift].
  const profile = (rows, segments = 16) => {
    const positions = [], uvs = [], indices = [];
    for (let r = 0; r < rows.length; r++) {
      const [height, width, depth, depthShift = 0] = rows[r];
      for (let j = 0; j <= segments; j++) {
        const angle = (j / segments) * Math.PI * 2;
        positions.push(Math.sin(angle) * width, height, Math.cos(angle) * depth + depthShift);
        uvs.push(j / segments, r / (rows.length - 1));
      }
    }
    for (let r = 0; r < rows.length - 1; r++) {
      for (let j = 0; j < segments; j++) {
        const a = r * (segments + 1) + j;
        const b = a + segments + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    // Each elliptical ring duplicates its first vertex at the UV seam.
    // Weld the *normals* across that seam (without removing UV vertices).
    // Otherwise a conspicuous hard vertical stripe runs down the forehead,
    // nose, jersey, and every curved limb under studio lighting.
    const normals = geometry.getAttribute('normal');
    for (let r = 0; r < rows.length; r++) {
      const first = r * (segments + 1);
      const last = first + segments;
      const nx = normals.getX(first) + normals.getX(last);
      const ny = normals.getY(first) + normals.getY(last);
      const nz = normals.getZ(first) + normals.getZ(last);
      const length = Math.hypot(nx, ny, nz) || 1;
      normals.setXYZ(first, nx / length, ny / length, nz / length);
      normals.setXYZ(last, nx / length, ny / length, nz / length);
    }
    normals.needsUpdate = true;
    geometries.add(geometry);
    return geometry;
  };

  const rig = new THREE.Group();
  rig.name = 'athlete-rig';
  group.add(rig);
  const hips = new THREE.Group();
  hips.name = 'athlete-hips';
  hips.position.y = 0.96;
  rig.add(hips);
  const torso = new THREE.Group();
  torso.name = 'athlete-torso';
  hips.add(torso);
  shape(torso, profile([
    [-0.005, 0.16, 0.108], [0.035, 0.174, 0.119], [0.12, 0.158, 0.105],
    [0.23, 0.179, 0.112], [0.34, 0.219, 0.127, 0.008],
    [0.43, 0.233, 0.126], [0.49, 0.195, 0.103], [0.53, 0.11, 0.074],
  ]), cloth);
  shape(torso, profile([
    [-0.06, 0.167, 0.118], [-0.035, 0.176, 0.124], [0.025, 0.173, 0.12],
  ]), shorts);
  shape(torso, profile([
    [0.506, 0.118, 0.081], [0.526, 0.11, 0.076], [0.535, 0.092, 0.068],
  ]), trim);
  const shirtDetails = detailGroup(torso, 'Jersey seams');
  for (const sign of [-1, 1]) {
    seamBetween(shirtDetails, seam, [sign * 0.167, 0.055, 0.041], [sign * 0.192, 0.39, 0.07]);
    seamBetween(shirtDetails, seam, [sign * 0.105, 0.505, 0.058], [sign * 0.213, 0.424, 0.065]);
  }
  seamBetween(shirtDetails, seam, [-0.13, 0.039, 0.087], [0.13, 0.039, 0.087], 0.0018);
  ellipsoid(torso, skin, [0, 0.566, 0], [0.056, 0.083, 0.058]);

  const head = new THREE.Group();
  head.position.set(0, 0.6, 0.003);
  torso.add(head);
  // A denser anthropometric head silhouette replaces the original coarse
  // seven-ring / helmet-cap prototype. This remains authored topology, not a scan.
  shape(head, profile([
    [0.003, 0.024, 0.031, 0.018],
    [0.019, 0.052, 0.052, 0.013],
    [0.046, 0.072, 0.069, 0.010],
    [0.073, 0.084, 0.078, 0.007],
    [0.101, 0.090, 0.083, 0.003],
    [0.132, 0.091, 0.089, 0],
    [0.163, 0.091, 0.091, -0.003],
    [0.191, 0.088, 0.086, -0.004],
    [0.219, 0.073, 0.075, -0.005],
    [0.245, 0.037, 0.044, -0.006],
    [0.258, 0.002, 0.003, -0.006],
  ], 32), skin);
  // Low fade / crop follows the skull's curved sections. Avoid a floating
  // spherical helmet or exaggerated clumps covering the forehead.
  const fadeHair = makeMaterial({
    name: 'Short hair fade', color: new THREE.Color(skinColor).lerp(new THREE.Color(hair.color), 0.62),
    roughness: 0.94,
  });
  shape(head, profile([
    [0.185, 0.090, 0.087, -0.003],
    [0.195, 0.090, 0.087, -0.003],
    [0.203, 0.087, 0.084, -0.004],
  ], 32), fadeHair);
  const hairCap = shape(head, profile([
    [0.199, 0.089, 0.085, -0.004],
    [0.215, 0.078, 0.079, -0.005],
    [0.237, 0.057, 0.062, -0.006],
    [0.252, 0.030, 0.039, -0.006],
    [0.264, 0.002, 0.003, -0.006],
  ], 32), hair);
  if (realMadrid?.face) {
    // Morphology is an authored *stylization*, not a measured scan or likeness.
    // Scale the entire head detail hierarchy without disturbing rig contacts.
    const { width, depth, crown, style } = realMadrid.face;
    head.scale.set(width, 1, depth);
    hairCap.position.y = (crown - 1) * 0.012;
    const hairDetail = detailGroup(head, 'Real Madrid hair silhouette', 'medium');
    hairDetail.userData.style = style;
    // Compact low-profile texture, never seven oversized floating tufts.
    if (style === 'textured' || style === 'side-part') {
      for (let i = -4; i <= 4; i++) {
        const offset = style === 'side-part' ? 0.008 : 0;
        const curl = ellipsoid(hairDetail, hair,
          [i * 0.017 + offset, 0.255 + (4 - Math.abs(i)) * 0.0015, -0.009],
          [0.010, 0.005 * crown, 0.015]);
        curl.rotation.z = style === 'side-part' ? -0.20 : (i % 2) * 0.08;
      }
    }
  }
  // Smaller ears and a bridge/tip nose rather than a single cartoon oval.
  ellipsoid(head, skin, [-0.088, 0.112, -0.010], [0.012, 0.025, 0.017]);
  ellipsoid(head, skin, [0.088, 0.112, -0.010], [0.012, 0.025, 0.017]);
  ellipsoid(head, skin, [0, 0.121, 0.083], [0.010, 0.030, 0.011]);
  ellipsoid(head, skin, [0, 0.089, 0.094], [0.017, 0.011, 0.014]);
  const simpleEyes = [
    ellipsoid(head, eye, [-0.034, 0.139, 0.082], [0.016, 0.006, 0.007]),
    ellipsoid(head, eye, [0.034, 0.139, 0.082], [0.016, 0.006, 0.007]),
  ];
  ellipsoid(head, lip, [0, 0.05, 0.073], [0.025, 0.0035, 0.003]);
  const faceDetails = detailGroup(head, 'Face details', 'medium');
  for (const sign of [-1, 1]) {
    ellipsoid(faceDetails, sclera, [sign * 0.034, 0.140, 0.088], [0.013, 0.0045, 0.003]);
    ellipsoid(faceDetails, iris, [sign * 0.034, 0.140, 0.091], [0.0044, 0.0041, 0.0016]);
    ellipsoid(faceDetails, eye, [sign * 0.034, 0.140, 0.092], [0.002, 0.0024, 0.001]);
    const lid = ellipsoid(faceDetails, skin, [sign * 0.034, 0.148, 0.088], [0.015, 0.0027, 0.004]);
    lid.rotation.z = -sign * 0.06;
    const brow = ellipsoid(faceDetails, hair, [sign * 0.034, 0.160, 0.082], [0.018, 0.0022, 0.003]);
    brow.rotation.z = sign * (number % 2 ? 0.04 : 0.08);
    ellipsoid(faceDetails, lip, [sign * 0.090, 0.112, -0.004], [0.0035, 0.013, 0.004]);
  }
  const fineFaceDetails = detailGroup(head, 'Fine face details');
  for (const sign of [-1, 1]) ellipsoid(fineFaceDetails, lip, [sign * 0.009, 0.088, 0.108], [0.004, 0.003, 0.004]);
  ellipsoid(fineFaceDetails, lip, [0, 0.045, 0.074], [0.020, 0.0025, 0.0035]);
  // Under-eye transition, subtle nostrils and upper lip read at closeup.
  // They are tiered away at stadium distances to keep 22-player FPS stable.
  for (const sign of [-1, 1]) {
    ellipsoid(fineFaceDetails, skin, [sign * 0.034, 0.129, 0.083], [0.020, 0.003, 0.004]);
    ellipsoid(fineFaceDetails, lip, [sign * 0.013, 0.083, 0.106], [0.004, 0.0025, 0.003]);
  }
  ellipsoid(fineFaceDetails, lip, [0, 0.055, 0.073], [0.019, 0.002, 0.003]);

  const jerseyLabel = (back) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 512, 512);
    ctx.fillStyle = kit.ink;
    ctx.textAlign = 'center';
    if (back) {
      ctx.font = '700 48px Arial, sans-serif';
      ctx.fillText(String(name).toUpperCase().slice(0, 12), 256, 90, 440);
      ctx.font = '700 310px Arial, sans-serif';
      ctx.fillText(String(number), 256, 380, 420);
      ctx.globalAlpha = 0.7;
      ctx.font = '700 25px Arial, sans-serif';
      ctx.fillText('HYPERFOOTBALL', 256, 445);
    } else {
      ctx.beginPath();
      ctx.moveTo(75, 80); ctx.lineTo(142, 80); ctx.lineTo(138, 137);
      ctx.lineTo(108, 161); ctx.lineTo(79, 137); ctx.closePath();
      ctx.lineWidth = 6;
      ctx.strokeStyle = kit.ink;
      ctx.stroke();
      ctx.font = '700 42px Arial, sans-serif';
      ctx.fillText('H', 108, 131);
      ctx.font = '700 66px Arial, sans-serif';
      ctx.fillText(String(number), 396, 141);
      ctx.font = '700 47px Arial, sans-serif';
      ctx.fillText('HYPER', 256, 280);
      ctx.globalAlpha = 0.8;
      ctx.font = '700 20px Arial, sans-serif';
      ctx.fillText('FOOTBALL COLLECTIVE', 256, 322);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.add(texture);
    const mat = makeMaterial({ map: texture, transparent: true, roughness: 1,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    const decal = shape(torso, new THREE.PlaneGeometry(0.32, 0.32), mat,
      [0, 0.316, back ? -0.128 : 0.139]);
    decal.castShadow = false;
    decal.receiveShadow = false;
    if (back) decal.rotation.y = Math.PI;
    return decal;
  };
  jerseyLabel(false);
  jerseyLabel(true);

  const arms = {};
  const legs = {};
  for (const [side, sign] of [['left', -1], ['right', 1]]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sign * 0.225, 0.438, 0);
    torso.add(shoulder);
    shape(shoulder, profile([
      [-0.155, 0.068, 0.064], [-0.12, 0.076, 0.073], [-0.03, 0.085, 0.081],
      [0.025, 0.071, 0.074], [0.043, 0.017, 0.023],
    ], 12), cloth);
    shape(shoulder, profile([
      [-0.159, 0.0685, 0.0645], [-0.142, 0.073, 0.069],
    ], 12), trim);
    shape(shoulder, profile([
      [-0.3, 0.044, 0.046], [-0.26, 0.052, 0.054],
      [-0.2, 0.064, 0.063], [-0.145, 0.061, 0.062],
    ], 12), skin);
    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    shoulder.add(elbow);
    shape(elbow, profile([
      [-0.255, 0.031, 0.033], [-0.2, 0.034, 0.036],
      [-0.11, 0.047, 0.05], [-0.045, 0.049, 0.051], [0.016, 0.042, 0.045],
    ], 12), skin);
    const hand = ellipsoid(elbow, isKeeper ? glove : skin,
      [0, -0.28, 0.005], isKeeper ? [0.045, 0.078, 0.032] : [0.032, 0.059, 0.024]);
    hand.rotation.z = sign * -0.07;
    if (isKeeper) {
      shape(elbow, profile([
        [-0.248, 0.035, 0.036], [-0.222, 0.036, 0.038],
      ], 12), sole);
      const gloveDetails = detailGroup(elbow, `${side} glove seams`);
      for (let i = -1; i <= 1; i++) seamBetween(gloveDetails, sole,
        [i * 0.017, -0.26, 0.034], [i * 0.017, -0.33, 0.03], 0.0015);
    }
    arms[side] = { shoulder, elbow };

    const hip = new THREE.Group();
    hip.name = `${side}-hip`;
    hip.position.set(sign * 0.106, 0, 0);
    hips.add(hip);
    shape(hip, profile([
      [-0.214, 0.091, 0.092], [-0.18, 0.103, 0.11], [-0.06, 0.111, 0.119],
      [0.019, 0.097, 0.104],
    ], 14), shorts);
    shape(hip, profile([
      [-0.218, 0.092, 0.093], [-0.202, 0.095, 0.097],
    ], 14), trim);
    shape(hip, profile([
      [-0.443, 0.06, 0.062, 0.006], [-0.39, 0.065, 0.072],
      [-0.3, 0.077, 0.087], [-0.2, 0.084, 0.09],
    ], 14), skin);
    const knee = new THREE.Group();
    knee.name = `${side}-knee`;
    knee.position.y = -0.43;
    hip.add(knee);
    shape(knee, profile([
      [-0.44, 0.035, 0.044], [-0.33, 0.041, 0.049],
      [-0.19, 0.059, 0.065, -0.013], [-0.1, 0.057, 0.063, -0.005],
      [0.018, 0.059, 0.062, 0.005],
    ], 14), skin);
    shape(knee, profile([
      [-0.442, 0.037, 0.047], [-0.32, 0.043, 0.052],
      [-0.19, 0.061, 0.068, -0.013], [-0.105, 0.059, 0.065, -0.005],
    ], 14), socks);
    shape(knee, profile([
      [-0.121, 0.0595, 0.0655, -0.006], [-0.106, 0.0595, 0.0655, -0.005],
    ], 14), trim);
    const ankle = new THREE.Group();
    ankle.name = `${side}-ankle`;
    ankle.position.y = -0.43;
    knee.add(ankle);
    ellipsoid(ankle, boots, [0, -0.039, 0.064], [0.052, 0.057, 0.127]);
    ellipsoid(ankle, sole, [0, -0.078, 0.064], [0.054, 0.016, 0.128]);
    const bootDetails = detailGroup(ankle, `${side} boot details`);
    for (let i = 0; i < 4; i++) {
      const z = 0.016 + i * 0.023;
      seamBetween(bootDetails, lace, [-0.023, 0.014, z], [0.023, 0.014, z + 0.009], 0.0023);
    }
    ellipsoid(bootDetails, trim, [sign * 0.047, -0.039, 0.047], [0.006, 0.012, 0.061]);
    for (const x of [-0.031, 0.031]) for (const z of [-0.008, 0.086]) {
      shape(bootDetails, new THREE.CylinderGeometry(0.008, 0.006, 0.009, 6), sole, [x, -0.096, z]);
    }
    // These non-rendering landmarks make the contact convention explicit:
    // recorded feet use the sole centre, while a strike meets the toe surface.
    const soleMarker = new THREE.Object3D();
    soleMarker.name = `${side}-sole`;
    soleMarker.position.set(0, -0.094, 0.064);
    ankle.add(soleMarker);
    const toeMarker = new THREE.Object3D();
    toeMarker.name = `${side}-toe`;
    toeMarker.position.set(0, -0.039, 0.191);
    ankle.add(toeMarker);
    legs[side] = { hip, knee, ankle };
  }

  let gait = number * 0.25;
  let displayedSpeed = 0;
  let lastTime = 0;
  const clamp = THREE.MathUtils.clamp;
  const lerp = THREE.MathUtils.lerp;
  const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
  const ease = (value, from, to) => {
    const t = clamp((value - from) / (to - from), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const difference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const sides = ['left', 'right'];
  const footTargets = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  const footAngles = { left: 0, right: 0 };
  const footPitches = { left: 0, right: 0 };
  const soleOffset = new THREE.Vector3(0, -0.094, 0.064);
  const down = new THREE.Vector3(0, -1, 0);
  const ik = {
    ankle: new THREE.Vector3(), delta: new THREE.Vector3(), along: new THREE.Vector3(),
    bend: new THREE.Vector3(), knee: new THREE.Vector3(), upper: new THREE.Vector3(), lower: new THREE.Vector3(),
    offset: new THREE.Vector3(), local: new THREE.Vector3(), foot: new THREE.Quaternion(),
    upperQ: new THREE.Quaternion(), lowerQ: new THREE.Quaternion(), hipsQ: new THREE.Quaternion(),
    parentQ: new THREE.Quaternion(), inverseHips: new THREE.Matrix4(), inverseGroup: new THREE.Matrix4(),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'),
  };
  const UPPER_LEG = 0.43;
  const LOWER_LEG = 0.43;
  const MAX_REACH = UPPER_LEG + LOWER_LEG - 0.003;
  const validFoot = foot => foot && Number.isFinite(foot.x) && Number.isFinite(foot.z);

  // Two-bone geometry is solved from saved world targets rather than from
  // previous rendered frames. A planted sole stays at its recorded position
  // through camera cuts, variable render rates, and backward replay seeks.
  function solveLeg(side) {
    const leg = legs[side];
    ik.foot.setFromEuler(ik.euler.set(footPitches[side], footAngles[side], 0, 'YXZ'));
    ik.offset.copy(soleOffset).applyQuaternion(ik.foot);
    ik.ankle.copy(footTargets[side]).sub(ik.offset).applyMatrix4(ik.inverseHips);
    ik.delta.copy(ik.ankle).sub(leg.hip.position);
    const rawDistance = ik.delta.length();
    const distance = clamp(rawDistance, 0.06, MAX_REACH);
    if (rawDistance < 1e-8) ik.delta.set(0, -distance, 0);
    else ik.delta.multiplyScalar(distance / rawDistance);
    ik.along.copy(ik.delta).normalize();
    const kneeAlong = (UPPER_LEG * UPPER_LEG - LOWER_LEG * LOWER_LEG + distance * distance) / (2 * distance);
    const kneeHeight = Math.sqrt(Math.max(0, UPPER_LEG * UPPER_LEG - kneeAlong * kneeAlong));
    // Bend toward the athlete's forward plane, not sideways into the other leg.
    ik.bend.set(0, 0, 1).addScaledVector(ik.along, -ik.along.z);
    if (ik.bend.lengthSq() < 1e-8) ik.bend.set(0, 1, 0).addScaledVector(ik.along, -ik.along.y);
    ik.bend.normalize();
    ik.knee.copy(ik.along).multiplyScalar(kneeAlong).addScaledVector(ik.bend, kneeHeight);
    ik.upper.copy(ik.knee).normalize();
    ik.lower.copy(ik.delta).sub(ik.knee).normalize();
    ik.upperQ.setFromUnitVectors(down, ik.upper);
    ik.lowerQ.setFromUnitVectors(down, ik.lower);
    leg.hip.quaternion.copy(ik.upperQ);
    leg.knee.quaternion.copy(ik.upperQ).invert().multiply(ik.lowerQ);
    ik.parentQ.copy(ik.hipsQ).multiply(ik.lowerQ).invert();
    leg.ankle.quaternion.copy(ik.parentQ).multiply(ik.foot);
  }

  function poseRecordedMotion(player, running, activity, closeControl) {
    const motion = player.motion;
    const leanForward = clamp(finite(motion.leanForward), -0.28, 0.3);
    const leanSide = clamp(finite(motion.leanSide), -0.28, 0.28);
    const braking = clamp(finite(motion.brake), 0, 1);
    const recovery = clamp(finite(motion.recovery) / 0.42, 0, 1);
    const turning = clamp(finite(motion.turnRate) / 5, -1, 1);
    const stagger = player.action === 'stumble' ? Math.max(recovery, clamp(finite(player.actionTimer) / 0.42, 0, 1)) : recovery;
    const preparation = isKeeper || stagger > 0.05 ? 0 : clamp(finite(player.shotPreparation), 0, 1);

    hips.position.set(-leanSide * 0.11, 0.9 - (closeControl ? 0.035 : 0) - braking * 0.025, leanForward * 0.09);
    hips.rotation.set(0, Math.sin(gait) * 0.018 * activity + turning * 0.025, leanSide * 0.18);
    torso.rotation.set(0.03 + running * 0.075 + leanForward * 0.78 + (closeControl ? 0.035 : 0), -Math.sin(gait) * 0.035 * activity - turning * 0.08, leanSide * 0.7);
    head.rotation.x = (closeControl ? 0.08 : -0.02) - leanForward * 0.25 - running * 0.045;
    for (const side of sides) {
      const foot = motion.feet[side];
      footTargets[side].set(foot.x, Math.max(0, finite(foot.y)), foot.z);
      footAngles[side] = finite(foot.heading, group.rotation.y);
      footPitches[side] = 0;
    }

    if (preparation > 0.01) {
      const side = player.shotPreparationFoot === -1 ? 'left' : 'right';
      const support = side === 'left' ? 'right' : 'left';
      const sign = side === 'left' ? -1 : 1;
      const amount = ease(preparation, 0, 0.65);
      const heading = group.rotation.y;
      footTargets[side].x -= Math.sin(heading) * 0.24 * amount;
      footTargets[side].z -= Math.cos(heading) * 0.24 * amount;
      footTargets[side].y = lerp(footTargets[side].y, 0.16, amount);
      footTargets[support].y *= 1 - amount;
      footPitches[side] = -0.24 * amount;
      hips.position.x -= sign * 0.025 * amount;
      torso.rotation.y -= sign * 0.14 * amount;
      torso.rotation.x -= 0.045 * amount;
      arms.left.shoulder.rotation.z -= amount * 0.38;
      arms.right.shoulder.rotation.z += amount * 0.38;
    }

    const contact = player.contact;
    const activeContact = !isKeeper && stagger < 0.08 && contact
      && Number.isFinite(contact.x) && Number.isFinite(contact.z)
      && finite(contact.age) < Math.max(0.01, finite(contact.duration, 0.2));
    if (activeContact) {
      const progress = clamp(finite(contact.age) / Math.max(0.01, finite(contact.duration, 0.2)), 0, 1);
      // Small settling taps can continue physically while the shot is being
      // charged. Fade their pose out as the backswing forms; meaningful
      // receive/pass/shot contacts still take priority at the actual impact.
      const preparationPriority = contact.kind === 'dribble' ? 1 - ease(preparation, 0.02, 0.3) : 1;
      const weight = (1 - ease(progress, 0.43, 1)) * preparationPriority;
      const side = contact.foot === -1 ? 'left' : 'right';
      const support = side === 'left' ? 'right' : 'left';
      const sign = side === 'left' ? -1 : 1;
      const direction = finite(contact.heading, group.rotation.y);
      const yaw = group.rotation.y + clamp(difference(direction, group.rotation.y), -1.0, 1.0);
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const power = clamp(finite(contact.power, 0.5), 0, 1);
      const strike = contact.kind === 'shot' || contact.kind === 'pass';
      const receive = contact.kind === 'receive';
      const tackle = contact.kind === 'tackle';
      const sweep = Math.sin(Math.PI * progress);
      // The toe meets the near surface of the physical ball at age zero.
      // The foot then follows through or cushions inward without moving the ball.
      const follow = strike ? (contact.kind === 'shot' ? 0.13 + power * 0.12 : 0.11) * sweep
        : receive ? -0.14 * sweep : tackle ? 0.1 * sweep : 0.045 * sweep;
      const targetX = contact.x - fx * 0.237 + fx * follow;
      const targetZ = contact.z - fz * 0.237 + fz * follow;
      const targetY = Math.max(0, finite(contact.y, 0.11) - 0.055)
        + (strike ? 0.1 + power * 0.12 : receive ? 0.035 : 0.025) * sweep;
      footTargets[side].lerp(ik.local.set(targetX, targetY, targetZ), weight);
      footAngles[side] += difference(yaw, footAngles[side]) * weight;
      footPitches[side] = lerp(footPitches[side], (strike ? -0.12 : receive ? 0.07 : 0) * sweep, weight);
      const supportWeight = weight * (1 - ease(progress, 0.25, 0.7));
      if (Number.isFinite(contact.supportX) && Number.isFinite(contact.supportZ)) {
        footTargets[support].lerp(ik.local.set(contact.supportX, 0, contact.supportZ), supportWeight);
        if (Number.isFinite(contact.supportHeading)) footAngles[support] += difference(contact.supportHeading, footAngles[support]) * supportWeight;
      } else footTargets[support].y *= 1 - supportWeight;
      hips.position.x -= sign * 0.025 * weight;
      torso.rotation.y += (receive ? -sign * 0.09 : -sign * 0.14) * sweep * weight;
      torso.rotation.x += (receive ? 0.1 : strike ? 0.035 : 0.06) * weight;
      torso.rotation.z -= sign * (strike ? 0.045 : 0.025) * weight;
      head.rotation.x += (receive ? 0.18 : 0.05) * weight;
      arms.left.shoulder.rotation.z -= (strike ? 0.5 : 0.25) * weight;
      arms.right.shoulder.rotation.z += (strike ? 0.4 : 0.25) * weight;
      if (strike) {
        arms.left.shoulder.rotation.x -= 0.3 * sweep;
        arms.right.shoulder.rotation.x += 0.22 * sweep;
      }
    } else if (player.action === 'tackle' && !isKeeper) {
      // A missed standing tackle is still a visible short poke, with its own
      // recovery. It never invents a ball-contact event or a successful steal.
      const progress = clamp(1 - finite(player.actionTimer) / 0.34, 0, 1);
      const poke = Math.sin(progress * Math.PI);
      const heading = finite(player.kickHeading, group.rotation.y);
      footTargets.right.x += Math.sin(heading) * 0.3 * poke;
      footTargets.right.z += Math.cos(heading) * 0.3 * poke;
      footTargets.right.y = Math.max(footTargets.right.y, 0.06 * poke);
      footTargets.left.y *= 1 - poke;
      torso.rotation.x += 0.12 * poke;
      arms.left.shoulder.rotation.z -= 0.35 * poke;
      arms.right.shoulder.rotation.z += 0.3 * poke;
    }

    if (stagger > 0) {
      torso.rotation.x += 0.12 * stagger;
      torso.rotation.z += leanSide * 0.22 * stagger;
      head.rotation.x -= 0.08 * stagger;
      arms.left.shoulder.rotation.x -= 0.3 * stagger;
      arms.right.shoulder.rotation.x -= 0.24 * stagger;
      arms.left.shoulder.rotation.z -= 0.7 * stagger;
      arms.right.shoulder.rotation.z += 0.7 * stagger;
      arms.left.elbow.rotation.x -= 0.3 * stagger;
      arms.right.elbow.rotation.x -= 0.3 * stagger;
      hips.position.y -= 0.035 * stagger;
    }

    if (isKeeper && activity < 0.5) {
      hips.position.y -= 0.065;
      torso.rotation.x += 0.09;
      arms.left.shoulder.rotation.set(-0.25, 0, -0.25);
      arms.right.shoulder.rotation.set(-0.25, 0, 0.25);
      arms.left.elbow.rotation.x = arms.right.elbow.rotation.x = -0.36;
    }

    // Compress at the hips when a support step is long. Never stretch bones
    // to reach an implausible contact; unreachable targets are safely clamped.
    group.updateWorldMatrix(true, false);
    ik.inverseGroup.copy(group.matrixWorld).invert();
    for (const side of sides) {
      ik.foot.setFromEuler(ik.euler.set(footPitches[side], footAngles[side], 0, 'YXZ'));
      ik.offset.copy(soleOffset).applyQuaternion(ik.foot);
      ik.local.copy(footTargets[side]).sub(ik.offset).applyMatrix4(ik.inverseGroup);
      const dx = ik.local.x - hips.position.x - legs[side].hip.position.x;
      const dz = ik.local.z - hips.position.z;
      const vertical = Math.sqrt(Math.max(0, MAX_REACH * MAX_REACH - dx * dx - dz * dz));
      hips.position.y = Math.min(hips.position.y, ik.local.y + vertical - 0.006);
    }
    hips.position.y = clamp(hips.position.y, 0.72, 0.93);
    hips.updateWorldMatrix(true, false);
    ik.inverseHips.copy(hips.matrixWorld).invert();
    hips.getWorldQuaternion(ik.hipsQ);
    solveLeg('left');
    solveLeg('right');
  }

  // New simulations record the gait phase and its smoothed speed in their
  // snapshots. Reading those fields makes a pose independent of render order:
  // replay seeks and a paused frame produce the same joint transforms as live.
  // The local accumulator remains a fallback for older callers/previews.
  function update(player, dt = 1 / 60, time = lastTime + dt) {
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    time = Number.isFinite(time) ? time : lastTime + dt;
    lastTime = time;
    group.position.set(Number.isFinite(player.x) ? player.x : 0, 0, Number.isFinite(player.z) ? player.z : 0);
    group.rotation.y = Number.isFinite(player.heading) ? player.heading : Math.PI;
    const speed = Math.hypot(Number.isFinite(player.vx) ? player.vx : 0, Number.isFinite(player.vz) ? player.vz : 0);
    displayedSpeed = Number.isFinite(player.animationSpeed)
      ? Math.max(0, player.animationSpeed)
      : lerp(displayedSpeed, speed, 1 - Math.exp(-12 * dt));
    const running = clamp(displayedSpeed / 6.9, 0, 1);
    const activity = clamp(displayedSpeed / 0.8, 0, 1);
    gait = Number.isFinite(player.animationPhase)
      ? player.animationPhase
      : gait + dt * (2.5 + displayedSpeed * 1.5) * activity;
    const closeControl = Boolean(player.closeControl) && !isKeeper;
    const stride = (0.27 + 0.43 * running) * (closeControl ? 0.68 : 1);
    const wave = Math.sin(gait);
    const opposite = Math.sin(gait + Math.PI);

    rig.rotation.set(0, 0, 0);
    rig.position.set(0, 0, 0);
    hips.position.set(0, 0.96, 0);
    hips.rotation.set(0, Math.sin(gait) * 0.032 * activity, 0);
    torso.rotation.set(0.025 + running * 0.12 + (closeControl ? 0.045 : 0), -Math.sin(gait) * (closeControl ? 0.025 : 0.055) * activity, 0);
    torso.scale.y = 1 + Math.sin(time * 2.4) * 0.004 * (1 - activity);
    head.rotation.set(closeControl ? 0.095 : -0.025 - running * 0.09, Math.sin(time * 0.7 + number) * 0.07 * (1 - activity), 0);

    legs.left.hip.rotation.set(-wave * stride * activity - (closeControl ? 0.045 : 0), 0, closeControl ? -0.045 : -0.025);
    legs.right.hip.rotation.set(-opposite * stride * activity - (closeControl ? 0.045 : 0), 0, closeControl ? 0.045 : 0.025);
    legs.left.knee.rotation.set((0.05 + Math.max(0, wave) * (0.4 + 0.55 * running)) * activity + (closeControl ? 0.09 : 0), 0, 0);
    legs.right.knee.rotation.set((0.05 + Math.max(0, opposite) * (0.4 + 0.55 * running)) * activity + (closeControl ? 0.09 : 0), 0, 0);
    legs.left.ankle.rotation.set(-Math.max(0, wave) * 0.13 * activity, 0, 0);
    legs.right.ankle.rotation.set(-Math.max(0, opposite) * 0.13 * activity, 0, 0);

    for (const [side, sign] of [['left', -1], ['right', 1]]) {
      const w = side === 'left' ? opposite : wave;
      arms[side].shoulder.rotation.set(-w * (0.22 + 0.42 * running) * activity * (closeControl ? 0.55 : 1), 0, sign * (closeControl ? 0.23 : 0.12));
      arms[side].elbow.rotation.set(-0.1 - running * 0.95 - Math.max(0, w) * 0.12 * activity - (closeControl ? 0.12 : 0), 0, 0);
    }

    if (player.action !== 'dive' && validFoot(player.motion?.feet?.left) && validFoot(player.motion?.feet?.right)) {
      poseRecordedMotion(player, running, activity, closeControl);
      return;
    }

    if (player.action === 'receive' && !isKeeper) {
      const progress = clamp(1 - (player.actionTimer || 0) / 0.32, 0, 1);
      const cushion = Math.sin(progress * Math.PI);
      const side = player.receiveSide === -1 ? 'left' : 'right';
      const supportSide = side === 'right' ? 'left' : 'right';
      const sign = side === 'right' ? 1 : -1;
      const receivingLeg = legs[side];
      const supportLeg = legs[supportSide];
      // Present the inside of the boot, then withdraw the knee as the touch
      // settles. Grounding below follows the planted support leg's extension.
      receivingLeg.hip.rotation.set(-0.32 * cushion + 0.1 * progress * cushion, -sign * 0.32 * cushion, sign * 0.11 * cushion);
      receivingLeg.knee.rotation.set(0.1 + 0.48 * cushion, 0, 0);
      receivingLeg.ankle.rotation.set(0.12 * cushion, -sign * 0.45 * cushion, 0);
      supportLeg.hip.rotation.x *= 0.3;
      supportLeg.knee.rotation.x = 0.08 + 0.1 * cushion;
      hips.position.x = -sign * 0.022 * cushion;
      hips.rotation.z = sign * 0.035 * cushion;
      torso.rotation.set(0.08 + 0.09 * cushion, -sign * 0.1 * cushion, -sign * 0.025 * cushion);
      head.rotation.x = 0.1 + 0.16 * cushion;
      arms.left.shoulder.rotation.set(-0.13 * cushion, 0, -0.18 - 0.3 * cushion);
      arms.right.shoulder.rotation.set(-0.1 * cushion, 0, 0.18 + 0.3 * cushion);
      arms.left.elbow.rotation.x = -0.18 - 0.22 * cushion;
      arms.right.elbow.rotation.x = -0.18 - 0.22 * cushion;
    }

    if (player.action === 'kick') {
      const progress = clamp(1 - (player.actionTimer || 0) / 0.38, 0, 1);
      const swing = Math.sin(progress * Math.PI);
      const kickHeading = Number.isFinite(player.kickHeading) ? player.kickHeading : group.rotation.y;
      const headingDifference = Math.atan2(Math.sin(kickHeading - group.rotation.y), Math.cos(kickHeading - group.rotation.y));
      const turn = clamp(headingDifference, -0.95, 0.95);
      group.rotation.y += turn * 0.58 * swing;
      legs.right.hip.rotation.x = -1.05 * swing + 0.24 * Math.sin(progress * Math.PI * 2);
      legs.right.knee.rotation.x = 0.55 * (1 - progress);
      legs.right.ankle.rotation.x = 0.16 * swing;
      legs.left.hip.rotation.x *= 0.2;
      legs.left.knee.rotation.x = 0.06;
      hips.position.x = -0.025 * swing;
      torso.rotation.y = (-0.18 + turn * 0.22) * swing;
      torso.rotation.x = 0.05 + 0.12 * swing;
      torso.rotation.z = -0.06 * swing;
      arms.left.shoulder.rotation.z = -0.12 - 0.65 * swing;
      arms.right.shoulder.rotation.z = 0.12 + 0.45 * swing;
      arms.left.shoulder.rotation.x = -0.35 * swing;
      arms.right.shoulder.rotation.x = 0.25 * swing;
    }

    // Adapt the hip height to the longer leg's vertical extension. This keeps
    // a support foot near the ground throughout the procedural walk cycle.
    const leftExtension = 0.43 * Math.cos(legs.left.hip.rotation.x)
      + 0.43 * Math.cos(legs.left.hip.rotation.x + legs.left.knee.rotation.x);
    const rightExtension = 0.43 * Math.cos(legs.right.hip.rotation.x)
      + 0.43 * Math.cos(legs.right.hip.rotation.x + legs.right.knee.rotation.x);
    hips.position.y = 0.1 + Math.max(leftExtension, rightExtension);

    if (isKeeper && player.action !== 'dive' && activity < 0.45) {
      hips.position.y -= 0.065;
      legs.left.hip.rotation.x = -0.22;
      legs.right.hip.rotation.x = -0.22;
      legs.left.knee.rotation.x = 0.42;
      legs.right.knee.rotation.x = 0.42;
      torso.rotation.x = 0.13;
      arms.left.shoulder.rotation.x = -0.25;
      arms.right.shoulder.rotation.x = -0.25;
      arms.left.elbow.rotation.x = -0.36;
      arms.right.elbow.rotation.x = -0.36;
      arms.left.shoulder.rotation.z = -0.25;
      arms.right.shoulder.rotation.z = 0.25;
    }

    if (player.action === 'dive') {
      const progress = clamp(1 - (player.actionTimer || 0) / 0.85, 0, 1);
      const extension = Math.sin(Math.PI * Math.min(progress * 1.2, 1));
      const direction = Math.sign(player.diveDirection) || 1;
      // Convert world lateral direction into the local, facing character frame.
      const side = direction * Math.cos(group.rotation.y);
      hips.rotation.z = -side * 1.12 * extension;
      hips.position.y -= 0.24 * extension;
      torso.rotation.x = 0.12;
      arms.left.shoulder.rotation.set(-0.48, 0, side * 1.45 * extension);
      arms.right.shoulder.rotation.set(-0.42, 0, side * 1.45 * extension);
      arms.left.elbow.rotation.x = -0.12;
      arms.right.elbow.rotation.x = -0.12;
      legs.left.hip.rotation.x = -0.22;
      legs.right.hip.rotation.x = 0.23;
      legs.left.knee.rotation.x = 0.5 * extension;
      legs.right.knee.rotation.x = 0.65 * extension;
      head.rotation.x = -0.1;
    }
  }

  function setDetail(value = 'high', distance = 0) {
    if (disposed) return detailTier;
    quality = ['high', 'medium', 'low'].includes(value) ? value : 'medium';
    distance = Number.isFinite(distance) ? Math.max(0, distance) : Infinity;
    let next = 'low';
    if (quality === 'high') {
      if (distance < (detailTier === 'high' ? 18 : 16)) next = 'high';
      else if (distance < (detailTier === 'low' ? 38 : 42)) next = 'medium';
    } else if (quality === 'medium' && distance < (detailTier === 'low' ? 30 : 34)) next = 'medium';
    group.userData.quality = quality;
    if (next === detailTier) return detailTier;
    detailTier = next;
    group.userData.detailTier = next;
    const high = next === 'high', textured = next !== 'low';
    for (const { node, tier } of detailGroups) node.visible = tier === 'high' ? high : textured;
    for (const mesh of simpleEyes) mesh.visible = !textured;
    const applySurface = (material, bumpMap, bumpScale, roughnessMap) => {
      const newBump = high ? bumpMap : null;
      const newRoughness = textured ? roughnessMap : null;
      if (material.bumpMap !== newBump || material.roughnessMap !== newRoughness) {
        material.bumpMap = newBump;
        material.roughnessMap = newRoughness;
        material.needsUpdate = true;
      }
      material.bumpScale = bumpScale;
    };
    for (const material of [cloth, shorts, socks, trim]) applySurface(material, surface.fabricBump,
      material === cloth ? 0.0026 : 0.0017, surface.fabricRoughness);
    applySurface(skin, surface.skinBump, 0.00065, surface.skinRoughness);
    applySurface(boots, surface.bootBump, 0.0012, surface.bootRoughness);
    applySurface(glove, surface.bootBump, 0.001, surface.bootRoughness);
    cloth.sheen = high ? 0.18 : textured ? 0.10 : 0;
    cloth.needsUpdate = true;
    return detailTier;
  }

  update({ x: 0, z: 0, vx: 0, vz: 0, heading: Math.PI, action: 'idle', actionTimer: 0 }, 0, 0);
  group.userData.model = 'Original procedural articulated footballer';
  group.userData.heightMetres = 1.82;
  group.userData.visualPresetStatus = realMadrid?.status
    ?? (realMadridKit ? 'unverified-team-uniform-prototype' : 'generic-procedural');
  group.userData.faceStyle = realMadrid?.face?.style ?? null;
  group.userData.number = number;
  group.userData.team = team;
  group.userData.kit = realMadridKit ? 'Real Madrid visual approximation (unlicensed)'
    : isKeeper ? isHome ? 'Nusa keeper gold' : 'Samudra keeper violet'
      : isHome ? 'Nusa blue panels' : 'Samudra red diagonals';
  setDetail(quality, 0);

  return {
    group,
    update,
    setDetail,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      surfaceLease.release();
      group.removeFromParent();
    },
  };
}
