import * as THREE from 'three';
import { createFootballer } from './footballer.js';
import { FULL_FIELD } from './full-match-formations.js';

/**
 * Read-only view adapter. No player is manufactured; identity comes from the
 * same 11v11 simulation snapshot already used by the authoritative 2D field.
 */
export function fullMatchVisualRoster(state) {
  if (!Array.isArray(state?.players)) return [];
  return state.players.filter(player => player?.active === true && !player.discipline?.red
    && typeof player.id === 'string'
    && Number.isFinite(player.x) && Number.isFinite(player.z))
    .map(player => ({
      id: player.id,
      name: String(player.name ?? player.id),
      team: player.team,
      clubId: player.clubId ?? null,
      apiPlayerId: player.apiPlayerId ?? null,
      number: Number.isInteger(player.number) ? player.number : null,
      isKeeper: player.role === 'keeper',
      x: player.x, z: player.z,
      vx: Number.isFinite(player.vx) ? player.vx : 0,
      vz: Number.isFinite(player.vz) ? player.vz : 0,
      heading: Number.isFinite(player.heading) ? player.heading : 0,
      action: typeof player.action === 'string' ? player.action : 'idle',
      actionTimer: Number.isFinite(player.actionTimer) ? player.actionTimer : 0,
      animationPhase: Number.isFinite(player.animationPhase) ? player.animationPhase : null,
    }));
}

/** Flat vertex triples for regulation markings, independent of WebGL. */
export function fullMatchMarkingVertices(field = FULL_FIELD) {
  const w = field.width / 2, l = field.length / 2, y = 0.027, lines = [];
  const segment = (x1, z1, x2, z2) => lines.push(x1, y, z1, x2, y, z2);
  const rect = (x1, z1, x2, z2) => {
    segment(x1, z1, x2, z1); segment(x2, z1, x2, z2);
    segment(x2, z2, x1, z2); segment(x1, z2, x1, z1);
  };
  rect(-w, -l, w, l);
  segment(-w, 0, w, 0);
  const circle = (x, z, radius, begin = 0, end = Math.PI * 2) => {
    const n = 64;
    for (let i = 0; i < n; i++) {
      const a = begin + (end - begin) * i / n;
      const b = begin + (end - begin) * (i + 1) / n;
      segment(x + Math.cos(a) * radius, z + Math.sin(a) * radius,
        x + Math.cos(b) * radius, z + Math.sin(b) * radius);
    }
  };
  circle(0, 0, field.centreCircleRadius);
  for (const sign of [-1, 1]) {
    const goalLine = sign * l;
    const innerBox = goalLine - sign * field.penaltyDepth;
    const innerArea = goalLine - sign * field.goalAreaDepth;
    segment(-field.penaltyWidth / 2, goalLine, -field.penaltyWidth / 2, innerBox);
    segment(field.penaltyWidth / 2, goalLine, field.penaltyWidth / 2, innerBox);
    segment(-field.penaltyWidth / 2, innerBox, field.penaltyWidth / 2, innerBox);
    segment(-field.goalAreaWidth / 2, goalLine, -field.goalAreaWidth / 2, innerArea);
    segment(field.goalAreaWidth / 2, goalLine, field.goalAreaWidth / 2, innerArea);
    segment(-field.goalAreaWidth / 2, innerArea, field.goalAreaWidth / 2, innerArea);
    // Penalty spot is marked without inventing a match state.
    circle(0, goalLine - sign * 11, 0.16);
  }
  return new Float32Array(lines);
}

/**
 * Optional GPU renderer: simulation, rules, substitutions and API gating remain
 * in FullMatchSimulation. A failed WebGL context must leave the 2D view intact.
 */
export function createFullMatch3DRenderer(canvas, {
  quality = 'medium', cameraMode = 'broadcast', pixelRatio = 1.5,
} = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  renderer.shadowMap.enabled = quality === 'high';
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8db5c1');
  scene.fog = new THREE.Fog('#8db5c1', 130, 340);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 460);
  scene.add(new THREE.HemisphereLight(0xe6f1ff, 0x40502e, 2.05));
  const sun = new THREE.DirectionalLight(0xfff2da, 2.7);
  sun.position.set(-32, 70, 30);
  sun.castShadow = quality === 'high';
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -76, right: 76, top: 76, bottom: -76, near: 2, far: 180 });
  scene.add(sun);

  const resources = [];
  const add = resource => { resources.push(resource); return resource; };
  const material = (color, props = {}) => add(new THREE.MeshStandardMaterial({ color, ...props }));
  const grass = new THREE.Mesh(add(new THREE.PlaneGeometry(FULL_FIELD.width + 14, FULL_FIELD.length + 14)),
    material('#265d37', { roughness: 0.98 }));
  grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; scene.add(grass);

  const stripeMaterial = material('#306f42', { roughness: 0.96 });
  for (let i = 0; i < 10; i += 2) {
    const strip = new THREE.Mesh(add(new THREE.PlaneGeometry(FULL_FIELD.width, FULL_FIELD.length / 10)), stripeMaterial);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.007, -FULL_FIELD.length / 2 + (i + 0.5) * FULL_FIELD.length / 10);
    scene.add(strip);
  }

  const markings = add(new THREE.BufferGeometry());
  markings.setAttribute('position', new THREE.BufferAttribute(fullMatchMarkingVertices(), 3));
  scene.add(new THREE.LineSegments(markings, add(new THREE.LineBasicMaterial({ color: '#e6efdf', transparent: true, opacity: 0.93 }))));

  const standMat = material('#1d3540', { roughness: 0.95 });
  const stands = [
    [FULL_FIELD.width + 24, 10, 6, 0, 4.5, FULL_FIELD.length / 2 + 9],
    [FULL_FIELD.width + 24, 10, 6, 0, 4.5, -FULL_FIELD.length / 2 - 9],
    [6, 10, FULL_FIELD.length + 32, FULL_FIELD.width / 2 + 9, 4.5, 0],
    [6, 10, FULL_FIELD.length + 32, -FULL_FIELD.width / 2 - 9, 4.5, 0],
  ];
  for (const [w, h, d, x, y, z] of stands) {
    const mesh = new THREE.Mesh(add(new THREE.BoxGeometry(w, h, d)), standMat);
    mesh.position.set(x, y, z); scene.add(mesh);
  }

  const postMat = material('#eff5f2', { roughness: 0.35 });
  const netMat = add(new THREE.MeshBasicMaterial({
    color: '#d6edf0', transparent: true, opacity: 0.13,
    side: THREE.DoubleSide, depthWrite: false,
  }));
  for (const sign of [-1, 1]) {
    const goalZ = sign * FULL_FIELD.length / 2;
    for (const x of [-FULL_FIELD.goalWidth / 2, FULL_FIELD.goalWidth / 2]) {
      const post = new THREE.Mesh(add(new THREE.CylinderGeometry(0.06, 0.06, FULL_FIELD.goalHeight, 10)), postMat);
      post.position.set(x, FULL_FIELD.goalHeight / 2, goalZ); scene.add(post);
    }
    const bar = new THREE.Mesh(add(new THREE.CylinderGeometry(0.06, 0.06, FULL_FIELD.goalWidth, 10)), postMat);
    bar.rotation.z = Math.PI / 2; bar.position.set(0, FULL_FIELD.goalHeight, goalZ); scene.add(bar);
    const net = new THREE.Mesh(add(new THREE.BoxGeometry(FULL_FIELD.goalWidth, FULL_FIELD.goalHeight, 2.2)), netMat);
    net.position.set(0, FULL_FIELD.goalHeight / 2, goalZ + sign * 1.1); scene.add(net);
  }

  const ball = new THREE.Mesh(add(new THREE.SphereGeometry(FULL_FIELD.ballRadius, 18, 12)),
    material('#f6f3e7', { roughness: 0.52 }));
  ball.castShadow = true; scene.add(ball);
  const ring = new THREE.Mesh(add(new THREE.RingGeometry(0.68, 0.79, 40)),
    add(new THREE.MeshBasicMaterial({ color: '#f7f18b', side: THREE.DoubleSide, transparent: true, opacity: 0.93 })));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.048; scene.add(ring);

  const actors = new Map();
  const focus = new THREE.Vector3();
  const destination = new THREE.Vector3();
  const look = new THREE.Vector3();
  const ratio = Math.min(2, Math.max(1, pixelRatio));
  let disposed = false;
  let lastWidth = 0, lastHeight = 0;
  let mode = ['broadcast', 'tactical', 'close'].includes(cameraMode) ? cameraMode : 'broadcast';

  function resize() {
    if (disposed) return;
    const width = Math.max(1, Math.floor(canvas.clientWidth || canvas.width));
    const height = Math.max(1, Math.floor(canvas.clientHeight || canvas.height));
    if (lastWidth === width && lastHeight === height) return;
    lastWidth = width; lastHeight = height;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height; camera.updateProjectionMatrix();
  }

  function update(state, dt = 0) {
    if (disposed) return;
    resize();
    const players = fullMatchVisualRoster(state);
    const visible = new Set(players.map(player => player.id));
    for (const [id, item] of actors) {
      if (visible.has(id)) continue;
      item.actor.dispose(); actors.delete(id);
    }
    for (const player of players) {
      const signature = JSON.stringify([player.name, player.number, player.team,
        player.clubId, player.apiPlayerId, player.isKeeper]);
      let item = actors.get(player.id);
      if (item && item.signature !== signature) {
        item.actor.dispose(); actors.delete(player.id); item = null;
      }
      if (!item) {
        const actor = createFootballer({
          number: player.number ?? 0, name: player.name, team: player.team,
          clubId: player.clubId, playerId: player.apiPlayerId,
          isKeeper: player.isKeeper, quality,
        });
        scene.add(actor.group);
        item = { actor, signature }; actors.set(player.id, item);
      }
      const speed = Math.hypot(player.vx, player.vz);
      item.actor.update({
        ...player, animationSpeed: speed,
        animationPhase: player.animationPhase ??
          (Number(state?.elapsed || 0) * (2.5 + speed * 1.2) + (player.number ?? 0) * 0.3),
      }, dt, Number(state?.elapsed || 0));
      const dx = player.x - camera.position.x, dz = player.z - camera.position.z;
      item.actor.setDetail(quality, Math.hypot(dx, dz, camera.position.y));
    }
    const bx = Number.isFinite(state?.ball?.x) ? state.ball.x : 0;
    const bz = Number.isFinite(state?.ball?.z) ? state.ball.z : 0;
    const by = Number.isFinite(state?.ball?.y) ? state.ball.y : FULL_FIELD.ballRadius;
    ball.position.set(bx, Math.max(FULL_FIELD.ballRadius, by), bz);
    const active = players.find(player => player.id === state?.controlledId);
    ring.visible = Boolean(active);
    if (active) ring.position.set(active.x, 0.048, active.z);

    if (mode === 'tactical') {
      focus.set(0, 0, 0); destination.set(0, 126, 6);
    } else if (mode === 'close') {
      focus.set(bx, 0.5, bz); destination.set(bx + 26, 19, bz + 28);
    } else {
      focus.set(bx * 0.45, 0, bz * 0.48); destination.set(focus.x + 60, 58, focus.z + 62);
    }
    const factor = Math.min(1, Math.max(0, dt) * 4);
    if (!camera.userData.ready) {
      camera.position.copy(destination); look.copy(focus); camera.userData.ready = true;
    } else {
      camera.position.lerp(destination, factor);
      look.lerp(focus, factor);
    }
    camera.lookAt(look);
    renderer.render(scene, camera);
  }

  return {
    update, resize,
    setCamera(next) {
      if (['broadcast', 'tactical', 'close'].includes(next)) {
        mode = next; camera.userData.ready = false;
      }
    },
    get camera() { return mode; },
    get actorCount() { return actors.size; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const { actor } of actors.values()) actor.dispose();
      actors.clear();
      for (const resource of resources) resource.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
