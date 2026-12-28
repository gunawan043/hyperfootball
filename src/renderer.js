import * as THREE from 'three';
import { createFootballer } from './footballer.js';
import { createStadium, resolveStadiumField } from './stadium.js';
import { LIGHTING_PRESETS, resolveLightingPreset, createLightingEnvironment, createLightingSky } from './lighting.js';

const CAMERAS = {
  broadcast: { offset: new THREE.Vector3(30, 32, 35), fov: 43, anticipation: 0.31 },
  close: { offset: new THREE.Vector3(10, 15, 23), fov: 46, anticipation: 0.17 },
  tactical: { offset: new THREE.Vector3(0, 61, 9), fov: 43, anticipation: 0.28 },
};

const MATCH_CAMERAS = {
  broadcast: { offset: new THREE.Vector3(30, 31, 22), fov: 45, anticipation: 0.34 },
  close: { offset: new THREE.Vector3(12, 17, 18), fov: 48, anticipation: 0.22 },
  tactical: { offset: new THREE.Vector3(0, 100, 11), fov: 46, anticipation: 0 },
};

export function createGameRenderer(canvas, labelContainer, state, preferences) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b6c9ce');
  scene.fog = new THREE.Fog('#b5c7c3', 105, 330);
  let lightingKey = resolveLightingPreset(preferences.lighting);
  const environments = new Map();
  const lightingMaps = key => {
    if (!environments.has(key)) environments.set(key, {
      environment: createLightingEnvironment(key),
      sky: createLightingSky(key),
    });
    return environments.get(key);
  };
  const camera = new THREE.PerspectiveCamera(43, 1, 0.15, 650);
  const cameraTarget = new THREE.Vector3(0, 0.6, -32);
  camera.position.set(39, 28, 6);
  camera.lookAt(cameraTarget);
  const skyGeometry = new THREE.SphereGeometry(450, 32, 20);
  const skyUV = skyGeometry.attributes.uv;
  // Sphere UVs face the opposite longitude to Three.js equirectangular maps.
  // Reversing U keeps the visible light source aligned with its environment.
  for (let i = 0; i < skyUV.count; i++) skyUV.setX(i, 1 - skyUV.getX(i));
  const sky = new THREE.Mesh(skyGeometry, new THREE.MeshBasicMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    map: lightingMaps(lightingKey).sky,
  }));
  sky.name = 'Original procedural sky';
  scene.add(sky);
  const hemisphere = new THREE.HemisphereLight(0xd1e6f6, 0x36522e, 1.22);
  hemisphere.name = 'Sky and turf bounce';
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xfff1cf, 3.0);
  sun.name = 'Primary field light';
  sun.position.set(-36, 58, -12);
  sun.target.position.set(0, 0, -27);
  sun.castShadow = true;
  sun.shadow.camera.left = -49;
  sun.shadow.camera.right = 49;
  sun.shadow.camera.top = 51;
  sun.shadow.camera.bottom = -51;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 160;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);
  // Fill directions coincide with the remaining original floodlight towers.
  // Only the primary key casts a shadow; fills stay inexpensive at night.
  const fillPositions = [[53, 21, -58], [-53, 21, 58], [53, 21, 58]];
  const fills = fillPositions.map((position, i) => {
    const light = new THREE.DirectionalLight(0xd3e6ff, 0);
    light.name = `Field fill ${i + 1}`;
    light.position.set(...position);
    light.castShadow = false;
    scene.add(light, light.target);
    return light;
  });
  let qualityLevel = ['high', 'medium', 'low'].includes(preferences.quality) ? preferences.quality : 'medium';
  let field = resolveStadiumField(state.field);
  let fieldKey = JSON.stringify(field);
  let gameMode = state.mode || 'training';
  let stadium = createStadium(scene, { quality: qualityLevel, field, lighting: lightingKey });

  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 64;
  const shadowContext = shadowCanvas.getContext('2d');
  const gradient = shadowContext.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(7,20,9,.6)');
  gradient.addColorStop(0.45, 'rgba(7,20,9,.32)');
  gradient.addColorStop(1, 'rgba(7,20,9,0)');
  shadowContext.fillStyle = gradient;
  shadowContext.fillRect(0, 0, 64, 64);
  const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
  const contactMaterial = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, opacity: 0.65 });
  const contactGeometry = new THREE.PlaneGeometry(1.8, 1.8);
  const actors = new Map();
  const labels = new Map();
  // A small shadow at each recorded sole reinforces the ground contact. All
  // players share a single draw call, including the full five-a-side roster.
  const footShadowMaterial = contactMaterial.clone();
  footShadowMaterial.opacity = 0.48;
  const footShadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.42, 0.58), footShadowMaterial, 64);
  footShadows.name = 'Foot contact shadows';
  footShadows.frustumCulled = false;
  footShadows.count = 0;
  scene.add(footShadows);
  const footShadowTransform = new THREE.Object3D();
  const footShadowPoint = new THREE.Vector3();

  function removeActor(id) {
    const entry = actors.get(id);
    if (!entry) return;
    entry.actor.dispose();
    // These meshes share one geometry and material for the renderer lifetime.
    // Removing a player must not dispose the resources used by other players.
    scene.remove(entry.contact);
    labels.get(id)?.remove();
    labels.delete(id);
    actors.delete(id);
  }

  function addActor(player, signature) {
    const actor = createFootballer({
      number: player.number, name: player.name, team: player.team,
      isKeeper: player.role === 'keeper', quality: qualityLevel,
      clubId: player.clubId ?? player.club?.id ?? player.teamId ?? null,
      playerId: player.apiPlayerId ?? player.profile?.playerId ?? player.playerId ?? null,
    });
    scene.add(actor.group);
    const contact = new THREE.Mesh(contactGeometry, contactMaterial);
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.018;
    scene.add(contact);
    const soles = { left: actor.group.getObjectByName('left-sole'), right: actor.group.getObjectByName('right-sole') };
    actors.set(player.id, { actor, contact, signature, soles });
    if (player.team === 'home' && player.role !== 'keeper') {
      const label = document.createElement('div');
      label.className = 'player-label';
      const number = document.createElement('span');
      number.className = 'label-number';
      number.textContent = player.number;
      const name = document.createElement('span');
      name.textContent = player.name;
      label.append(number, name);
      labelContainer.append(label);
      labels.set(player.id, label);
    }
  }

  function syncActors(players) {
    const currentIds = new Set(players.map(player => player.id));
    for (const id of actors.keys()) if (!currentIds.has(id)) removeActor(id);
    for (const player of players) {
      const signature = JSON.stringify([player.team, player.role, player.number, player.name, player.clubId ?? player.club?.id ?? player.teamId ?? null, player.apiPlayerId ?? player.profile?.playerId ?? player.playerId ?? null]);
      if (actors.get(player.id)?.signature === signature) continue;
      removeActor(player.id);
      addActor(player, signature);
    }
  }

  syncActors(state.players);
  const ball = createBall();
  scene.add(ball);
  const ballShadowMaterial = contactMaterial.clone();
  ballShadowMaterial.opacity = 0.9;
  const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), ballShadowMaterial);
  ballShadow.rotation.x = -Math.PI / 2;
  scene.add(ballShadow);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.57, 0.65, 48), new THREE.MeshBasicMaterial({ color: 0xdcf777, side: THREE.DoubleSide, transparent: true, opacity: 0.86, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  const teammateRing = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.51, 40), new THREE.MeshBasicMaterial({ color: 0xa3deed, side: THREE.DoubleSide, transparent: true, opacity: 0.48, depthWrite: false }));
  teammateRing.rotation.x = -Math.PI / 2;
  scene.add(teammateRing);
  const guidePositions = new Float32Array(6);
  const guideGeometry = new THREE.BufferGeometry();
  guideGeometry.setAttribute('position', new THREE.BufferAttribute(guidePositions, 3));
  const guide = new THREE.Line(guideGeometry, new THREE.LineDashedMaterial({ color: 0xdcf777, transparent: true, opacity: 0.38, dashSize: 0.45, gapSize: 0.5, depthWrite: false }));
  guide.frustumCulled = false;
  scene.add(guide);
  let visualTime = 0;
  let cameraMode = preferences.camera;
  let guides = preferences.guides;
  let snapNextCamera = false;
  let previousBall = new THREE.Vector3(state.ball.x, state.ball.y, state.ball.z);
  const desiredPosition = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const rotationAxis = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const inspectionFitCamera = new THREE.PerspectiveCamera();
  const inspectionCorner = new THREE.Vector3();
  let width = 1, height = 1;
  let disposed = false;

  function fitPrimaryShadow() {
    // Fit the shadow projection to the actual pitch under every sun direction.
    // A wide fixed box wastes resolution and misses corners under low light.
    const shadowCamera = sun.shadow.camera;
    shadowCamera.position.copy(sun.position);
    shadowCamera.lookAt(sun.target.position);
    shadowCamera.updateMatrixWorld(true);
    const point = new THREE.Vector3();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const x of [-field.width / 2 - 3, field.width / 2 + 3]) {
      for (const z of [-field.length / 2 - 3, field.length / 2 + 3]) {
        for (const y of [0, 2.5]) {
          point.set(x, y, z).applyMatrix4(shadowCamera.matrixWorldInverse);
          minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
          minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
          minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
        }
      }
    }
    shadowCamera.left = minX - 2; shadowCamera.right = maxX + 2;
    shadowCamera.bottom = minY - 2; shadowCamera.top = maxY + 2;
    shadowCamera.near = Math.max(0.1, -maxZ - 5);
    shadowCamera.far = Math.max(shadowCamera.near + 1, -minZ + 5);
    shadowCamera.updateProjectionMatrix();
  }

  function applyLighting() {
    const preset = LIGHTING_PRESETS[lightingKey];
    const maps = lightingMaps(lightingKey);
    if (sky.material.map !== maps.sky) {
      sky.material.map = maps.sky;
      sky.material.needsUpdate = true;
    }
    scene.background.set(preset.skyHorizon);
    scene.fog.color.set(preset.fog);
    scene.fog.near = preset.fogNear;
    scene.fog.far = preset.fogFar;
    scene.environment = qualityLevel === 'low' ? null : maps.environment;
    scene.environmentIntensity = preset.environmentIntensity * (qualityLevel === 'medium' ? 0.82 : 1);
    hemisphere.color.set(preset.hemisphereSky);
    hemisphere.groundColor.set(preset.hemisphereGround);
    hemisphere.intensity = preset.hemisphereIntensity + (qualityLevel === 'low' ? 0.13 : 0);
    sun.color.set(preset.keyColor);
    sun.intensity = preset.keyIntensity;
    sun.position.set(...preset.keyPosition);
    sun.target.position.set(0, 0, 0);
    for (let i = 0; i < fills.length; i++) {
      fills[i].color.set(preset.fillColor);
      fills[i].intensity = preset.fills[i];
      fills[i].visible = preset.fills[i] > 0;
      fills[i].target.position.set(0, 0, 0);
    }
    renderer.toneMappingExposure = preset.exposure;
    stadium.setLighting?.(lightingKey);
    fitPrimaryShadow();
    scene.userData.lighting = lightingKey;
    scene.userData.quality = qualityLevel;
  }

  function setLighting(value) {
    if (disposed || !Object.hasOwn(LIGHTING_PRESETS, value)) return false;
    lightingKey = value;
    applyLighting();
    return true;
  }

  function desiredPixelRatio() {
    const deviceRatio = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio : 1;
    return Math.min(deviceRatio, qualityLevel === 'high' ? 1.5 : qualityLevel === 'medium' ? 1.25 : 1);
  }

  let appliedQuality = null;
  function setQuality(quality) {
    if (disposed) return;
    const nextQuality = ['high', 'medium', 'low'].includes(quality) ? quality : 'medium';
    // Reopening settings or selecting the current tier must not rebuild
    // expensive stadium materials and shadow state. resize() still observes
    // any device DPR or CSS-viewport change.
    if (appliedQuality === nextQuality) {
      resize();
      return;
    }
    qualityLevel = nextQuality;
    appliedQuality = nextQuality;
    if (renderer.getPixelRatio() !== desiredPixelRatio()) renderer.setPixelRatio(desiredPixelRatio());
    renderer.shadowMap.enabled = qualityLevel !== 'low';
    sun.castShadow = qualityLevel !== 'low';
    const mapSize = qualityLevel === 'high' ? 2048 : 1024;
    if (sun.shadow.mapSize.width !== mapSize || qualityLevel === 'low') {
      sun.shadow.mapSize.set(mapSize, mapSize);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    stadium.setQuality(qualityLevel);
    for (const { actor } of actors.values()) actor.setDetail?.(qualityLevel, camera.position.distanceTo(actor.group.position));
    applyLighting();
    resize();
  }

  let drawingWidth = 0, drawingHeight = 0;
  function resize() {
    if (disposed) return;
    // Hidden/mobile viewports may temporarily report zero or invalid sizes.
    // Never pass a zero-sized drawing buffer or NaN camera aspect to WebGL.
    const safeDimension = (value, fallback) =>
      Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) :
        Number.isFinite(fallback) && fallback > 0 ? Math.max(1, Math.floor(fallback)) : 1;
    const nextWidth = safeDimension(canvas.clientWidth, window.innerWidth);
    const nextHeight = safeDimension(canvas.clientHeight, window.innerHeight);
    // A browser zoom or a move to a different-DPR display can change the
    // required drawing buffer without changing canvas CSS dimensions.
    const desiredRatio = desiredPixelRatio();
    if (renderer.getPixelRatio() !== desiredRatio) renderer.setPixelRatio(desiredRatio);
    const changed = nextWidth !== drawingWidth || nextHeight !== drawingHeight;
    width = nextWidth;
    height = nextHeight;
    if (!changed) return;
    drawingWidth = width;
    drawingHeight = height;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function update(current, dt, { menu = false, replay = null, inspection = null } = {}) {
    if (disposed) return;
    visualTime += dt;
    const nextField = resolveStadiumField(current.field);
    const nextFieldKey = JSON.stringify(nextField);
    const nextMode = current.mode || 'training';
    if (nextFieldKey !== fieldKey || nextMode !== gameMode) {
      if (nextFieldKey !== fieldKey) {
        stadium.dispose();
        stadium = createStadium(scene, { quality: qualityLevel, field: nextField, lighting: lightingKey });
      }
      field = nextField;
      fieldKey = nextFieldKey;
      gameMode = nextMode;
      applyLighting();
      previousBall.set(current.ball.x, current.ball.y, current.ball.z);
      ball.quaternion.identity();
      snapNextCamera = true;
    }
    syncActors(current.players);
    const isMatch = gameMode === 'match';
    const selected = current.players.find(p => p.id === current.controlledId) || current.players[0];
    const teammates = current.players.filter(p => p.team === selected.team && p.id !== selected.id && p.role !== 'keeper');
    const teammate = teammates.find(p => p.id === current.passTargetId) || teammates.reduce((nearest, p) => {
      if (!nearest) return p;
      return Math.hypot(p.x - selected.x, p.z - selected.z) < Math.hypot(nearest.x - selected.x, nearest.z - selected.z) ? p : nearest;
    }, null);
    let footShadowCount = 0;
    for (const player of current.players) {
      const { actor, contact, soles } = actors.get(player.id);
      const preparation = current.ball.owner !== player.id ? 0
        : player.id === current.controlledId ? current.charge
          : player.id === current.awayControlledId ? current.awayCharge || 0 : 0;
      const preparationFoot = (current.ball.x - player.x) * Math.cos(player.heading) - (current.ball.z - player.z) * Math.sin(player.heading) < -0.025 ? -1 : 1;
      actor.update(preparation > 0 ? { ...player, shotPreparation: preparation, shotPreparationFoot: preparationFoot } : player, current.phase === 'paused' ? 0 : dt, menu ? visualTime : current.elapsed);
      contact.position.set(player.x, 0.018, player.z);
      contact.scale.set(0.65, 0.8, 1);
      for (const [side, foot] of Object.entries(player.motion?.feet || {})) {
        if (footShadowCount >= 64 || !Number.isFinite(foot.x) || !Number.isFinite(foot.y) || !Number.isFinite(foot.z)) continue;
        if (soles[side]) soles[side].getWorldPosition(footShadowPoint);
        else footShadowPoint.set(foot.x, foot.y, foot.z);
        if (footShadowPoint.y > 0.22 || player.action === 'dive') continue;
        const weight = THREE.MathUtils.clamp(1 - footShadowPoint.y / 0.24, 0, 1);
        footShadowTransform.position.set(footShadowPoint.x, 0.021, footShadowPoint.z);
        footShadowTransform.rotation.set(-Math.PI / 2, 0, -(Number.isFinite(foot.heading) ? foot.heading : player.heading));
        footShadowTransform.scale.set(weight, weight, 1);
        footShadowTransform.updateMatrix();
        footShadows.setMatrixAt(footShadowCount++, footShadowTransform.matrix);
      }
    }
    footShadows.count = footShadowCount;
    footShadows.instanceMatrix.needsUpdate = true;
    ball.position.set(current.ball.x, current.ball.y, current.ball.z);
    ball.scale.setScalar(field.ballRadius / 0.11);
    const dx = current.ball.x - previousBall.x, dz = current.ball.z - previousBall.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0.0001 && distance < 2.5) {
      rotationAxis.set(dz, 0, -dx).normalize();
      q.setFromAxisAngle(rotationAxis, distance / field.ballRadius);
      ball.quaternion.premultiply(q);
    }
    previousBall.copy(ball.position);
    ballShadow.position.set(current.ball.x, 0.022, current.ball.z);
    const shadowScale = 0.7 + Math.max(0, current.ball.y - field.ballRadius) * 0.3;
    ballShadow.scale.setScalar(shadowScale);
    ballShadowMaterial.opacity = 0.8 / (1 + current.ball.y * 0.6);
    ring.position.set(selected.x, 0.03, selected.z);
    ring.visible = !menu && !replay;
    if (teammate) teammateRing.position.set(teammate.x, 0.03, teammate.z);
    teammateRing.visible = !menu && !replay && !!teammate && (!isMatch || (guides && current.ball.owner === selected.id));
    guide.visible = !menu && !replay && guides && current.ball.owner === selected.id && !!teammate && current.phase !== 'result';
    if (guide.visible) {
      guidePositions.set([current.ball.x, 0.06, current.ball.z, teammate.x, 0.06, teammate.z]);
      guideGeometry.attributes.position.needsUpdate = true;
      guide.computeLineDistances();
    }
    const activeCamera = replay ? 'broadcast' : cameraMode;
    const presets = isMatch ? MATCH_CAMERAS : CAMERAS;
    const mode = presets[activeCamera] || presets.broadcast;
    const replayGoalZ = Number.isFinite(replay?.goalZ) ? replay.goalZ : field.goalZ;
    const goalSign = replayGoalZ < 0 ? -1 : 1;
    let desiredFov = menu ? 43 : mode.fov;
    const inspecting = Boolean(menu && inspection);
    if (inspecting) {
      const subject = current.players.find(player => player.id === inspection.playerId) || selected;
      const orbit = Number.isFinite(inspection.orbit) ? inspection.orbit : 0;
      const range = THREE.MathUtils.clamp(Number.isFinite(inspection.distance) ? inspection.distance : 3.6, 2.4, 7);
      const heading = subject.heading + orbit;
      desiredTarget.set(subject.x, camera.aspect < 1 ? 0.64 : 0.7, subject.z);
      desiredPosition.set(subject.x + Math.sin(heading) * range, desiredTarget.y + 0.5, subject.z + Math.cos(heading) * range);
      // Fit a full athlete into the upper three quarters at every orbit/zoom.
      // The fit is geometric and does not move or scale the selected player.
      inspectionFitCamera.position.copy(desiredPosition);
      inspectionFitCamera.lookAt(desiredTarget);
      inspectionFitCamera.updateMatrixWorld(true);
      let tangent = Math.tan(THREE.MathUtils.degToRad(43 / 2));
      for (const x of [-0.4, 0.4]) for (const y of [0, 1.88]) for (const z of [-0.32, 0.32]) {
        inspectionCorner.set(subject.x + x, y, subject.z + z).applyMatrix4(inspectionFitCamera.matrixWorldInverse);
        const depth = Math.max(0.1, -inspectionCorner.z);
        tangent = Math.max(tangent,
          Math.abs(inspectionCorner.x) / (depth * 0.80 * Math.max(0.2, camera.aspect)),
          inspectionCorner.y >= 0 ? inspectionCorner.y / (depth * 0.66) : -inspectionCorner.y / (depth * 0.44));
      }
      desiredFov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(tangent)), 43, 85);
    } else if (menu) {
      if (isMatch) {
        desiredTarget.set(0, 0.6, 0);
        desiredPosition.set(46 + Math.sin(visualTime * 0.035) * 2, 40, 53);
      } else {
        desiredTarget.set(-1, 0.6, -33);
        desiredPosition.set(37 + Math.sin(visualTime * 0.035) * 2, 26, 6);
      }
    } else if (replay && replay.angle === 'player') {
      // Keep the named scorer in view even when live control belongs to the
      // other team. This close angle is for inspecting the recorded touch.
      const subject = current.players.find(player => player.id === replay.subjectId) || selected;
      const ballDistance = Math.hypot(current.ball.x - subject.x, current.ball.z - subject.z);
      const blend = ballDistance < 4 ? 0.12 : 0;
      desiredTarget.set(
        subject.x + (current.ball.x - subject.x) * blend,
        camera.aspect < 1 ? -0.15 : 0.85,
        subject.z + (current.ball.z - subject.z) * blend,
      );
      desiredPosition.set(desiredTarget.x + 4.7, desiredTarget.y + 2.45, desiredTarget.z - goalSign * 4.7);
      desiredFov = camera.aspect < 1 ? 54 : 43;
      if (camera.aspect < 1) desiredPosition.y += 1.2;
    } else if (replay && replay.angle === 'goal') {
      desiredPosition.set(11, 5.8, replayGoalZ + goalSign * 8.7);
      const nearZ = replayGoalZ - goalSign * 1.2;
      const farZ = replayGoalZ - goalSign * Math.min(32.5, field.length * 0.48);
      desiredTarget.set(
        THREE.MathUtils.clamp(current.ball.x * 0.55 + selected.x * 0.25, -12, 12),
        Math.max(0.85, current.ball.y * 0.65),
        THREE.MathUtils.clamp(current.ball.z * 0.62 + selected.z * 0.38, Math.min(nearZ, farZ), Math.max(nearZ, farZ)),
      );
      desiredFov = camera.aspect < 1 ? 65 : 51;
    } else if (replay && replay.angle === 'sideline') {
      desiredPosition.set(Math.min(25, field.width / 2 + 2), 6.8, replayGoalZ - goalSign * 12.5);
      desiredTarget.set(
        current.ball.x * 0.62 + selected.x * 0.38,
        Math.max(0.9, current.ball.y * 0.6),
        current.ball.z * 0.62 + selected.z * 0.38,
      );
      desiredFov = camera.aspect < 1 ? 65 : 48;
    } else if (isMatch && activeCamera === 'tactical') {
      // Fit both goal lines and touchlines, including in a portrait viewport.
      // The fixed centre gives a stable overview for reading the team shape.
      const tangent = Math.tan(THREE.MathUtils.degToRad(desiredFov / 2));
      const fitHeight = Math.max(
        (field.length / 2 + field.goalDepth + 4) / tangent,
        (field.width / 2 + 4) / (tangent * Math.max(0.25, camera.aspect)),
      ) * 1.12 + 4;
      desiredTarget.set(0, 0.6, 0);
      desiredPosition.set(0, fitHeight, fitHeight * 0.11);
    } else if (isMatch) {
      const ballWeight = activeCamera === 'close' ? 0.55 : 0.76;
      const attackDirection = current.possessionTeam === 'away' ? 1 : current.possessionTeam === 'home' ? -1 : 0;
      const leadX = THREE.MathUtils.clamp((current.ball.vx || 0) * mode.anticipation, -3.5, 3.5);
      const leadZ = THREE.MathUtils.clamp((current.ball.vz || 0) * mode.anticipation, -5, 5);
      desiredTarget.set(
        THREE.MathUtils.clamp(current.ball.x * ballWeight + selected.x * (1 - ballWeight) + leadX, -field.width * 0.36, field.width * 0.36),
        0.8 + Math.min(1.5, Math.max(0, current.ball.y - field.ballRadius) * 0.2),
        THREE.MathUtils.clamp(current.ball.z * ballWeight + selected.z * (1 - ballWeight) + leadZ + attackDirection * 2, -field.length / 2 + 6, field.length / 2 - 6),
      );
      desiredPosition.copy(desiredTarget).add(mode.offset);
      if (camera.aspect < 1) {
        desiredPosition.y += activeCamera === 'close' ? 10 : 12;
        desiredFov = activeCamera === 'close' ? 56 : 52;
      }
    } else {
      const anticipation = mode.anticipation;
      desiredTarget.set(
        THREE.MathUtils.clamp(current.ball.x * 0.48 + selected.x * 0.22, -18, 18),
        0.8,
        THREE.MathUtils.clamp(current.ball.z * (1 - anticipation) + (-51.8) * anticipation, -47, -7),
      );
      desiredPosition.copy(desiredTarget).add(mode.offset);
      // A portrait frame needs a higher camera to keep teammate and goal visible.
      if (camera.aspect < 1) desiredPosition.y += 14;
    }
    const cameraEase = snapNextCamera ? 1 : 1 - Math.exp(-dt * (inspecting ? 9 : menu ? 0.9 : replay ? 5 : 2.5));
    camera.position.lerp(desiredPosition, cameraEase);
    cameraTarget.lerp(desiredTarget, cameraEase);
    camera.fov = snapNextCamera ? desiredFov : THREE.MathUtils.damp(camera.fov, desiredFov, inspecting ? 9 : 3, dt);
    snapNextCamera = false;
    camera.updateProjectionMatrix();
    camera.lookAt(cameraTarget);
    camera.updateMatrixWorld();
    for (const { actor } of actors.values()) actor.setDetail?.(qualityLevel, camera.position.distanceTo(actor.group.position));
    for (const player of current.players) {
      const label = labels.get(player.id);
      if (!label) continue;
      projected.set(player.x, 2.03, player.z).project(camera);
      const visible = !menu && !replay && projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 0.97 && Math.abs(projected.y) < 0.96;
      label.hidden = !visible;
      label.classList.toggle('hidden', !visible);
      if (visible) {
        label.style.left = `${(projected.x * 0.5 + 0.5) * width}px`;
        label.style.top = `${(-projected.y * 0.5 + 0.5) * height - 19}px`;
        label.classList.toggle('secondary', player.id !== current.controlledId && player.id !== current.awayControlledId);
        label.classList.toggle('local-player-two', player.id === current.awayControlledId);
      }
    }
    stadium.update(menu ? visualTime : current.elapsed, current.phase === 'paused' ? 0 : dt, current.ball);
    renderer.render(scene, camera);
  }

  function movement(screenX, screenY) {
    right.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    camera.getWorldDirection(forward).setY(0).normalize();
    const x = right.x * screenX + forward.x * screenY;
    const z = right.z * screenX + forward.z * screenY;
    const len = Math.max(1, Math.hypot(x, z));
    return { moveX: x / len, moveZ: z / len };
  }

  // Metrics are sampled from the last real draw; these are WebGL counters,
  // not estimated frame time or physical-GPU performance results.
  function diagnostics() {
    const stats = renderer.info?.render;
    return Object.freeze({
      disposed,
      quality: qualityLevel,
      viewport: Object.freeze({ width, height }),
      devicePixelRatio: renderer.getPixelRatio?.() ?? null,
      visibleAthletes: actors.size,
      drawCalls: Number.isFinite(stats?.calls) ? stats.calls : null,
      triangles: Number.isFinite(stats?.triangles) ? stats.triangles : null,
      frame: Number.isFinite(stats?.frame) ? stats.frame : null,
    });
  }

  setQuality(preferences.quality);
  update(state, 0.016, { menu: true });
  return {
    update, resize, movement, setQuality, setLighting, diagnostics,
    snapCamera() { snapNextCamera = true; },
    setCamera(mode) { if (CAMERAS[mode]) cameraMode = mode; },
    setGuides(value) { guides = Boolean(value); },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of actors.keys()) removeActor(id);
      stadium.dispose();
      shadowTexture.dispose();
      contactGeometry.dispose(); contactMaterial.dispose();
      footShadows.dispose(); footShadows.geometry.dispose(); footShadowMaterial.dispose();
      footShadows.removeFromParent();
      ballShadow.geometry.dispose(); ballShadowMaterial.dispose();
      ring.geometry.dispose(); ring.material.dispose();
      teammateRing.geometry.dispose(); teammateRing.material.dispose();
      guideGeometry.dispose(); guide.material.dispose();
      ball.traverse(object => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
      sky.geometry.dispose(); sky.material.dispose();
      scene.environment = null;
      for (const maps of environments.values()) { maps.environment.dispose(); maps.sky.dispose(); }
      environments.clear();
      sun.shadow.dispose();
      for (const fill of fills) fill.shadow.dispose();
      renderer.dispose();
    },
  };
}

function createBall() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.SphereGeometry(0.11, 32, 20), new THREE.MeshStandardMaterial({ color: 0xf5f4e8, roughness: 0.55, metalness: 0.02 }));
  base.castShadow = true;
  group.add(base);
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const attr = ico.getAttribute('position');
  const vertices = [];
  for (let i = 0; i < attr.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(attr, i).normalize();
    if (!vertices.some(p => p.distanceToSquared(v) < 0.001)) vertices.push(v);
  }
  const positions = [];
  for (const normal of vertices) {
    const tangent = new THREE.Vector3().crossVectors(normal, Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const bitangent = new THREE.Vector3().crossVectors(normal, tangent).normalize();
    const centre = normal.clone().multiplyScalar(0.1105);
    const edges = [];
    for (let n = 0; n < 5; n++) {
      const a = n / 5 * Math.PI * 2;
      edges.push(normal.clone().multiplyScalar(Math.cos(0.33)).addScaledVector(tangent, Math.sin(0.33) * Math.cos(a)).addScaledVector(bitangent, Math.sin(0.33) * Math.sin(a)).multiplyScalar(0.111));
    }
    for (let n = 0; n < 5; n++) positions.push(...centre.toArray(), ...edges[n].toArray(), ...edges[(n + 1) % 5].toArray());
  }
  const panels = new THREE.BufferGeometry();
  panels.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  panels.computeVertexNormals();
  group.add(new THREE.Mesh(panels, new THREE.MeshStandardMaterial({ color: 0x19242a, roughness: 0.62, side: THREE.DoubleSide })));
  ico.dispose();
  return group;
}
