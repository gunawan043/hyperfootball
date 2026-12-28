import * as THREE from 'three';
import { createFootballer } from './footballer.js';
import { auditAthleteRig } from './athlete-rig-audit.js';

/**
 * VISUAL-01 isolated diagnostic. Loads the game's original athlete implementation,
 * never the match simulation. Samples wall-clock frame intervals, NOT GPU timing.
 * No benchmark is valid until a human confirms actual WebGL pixels and device.
 */
const $ = id => document.getElementById(id);
const status = $('status'), output = $('results');
const canvas = $('stage');
const qualityInput = $('quality'), countInput = $('count'), poseInput = $('pose');
const cameraInput = $('camera');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
} catch (error) {
  status.textContent = 'WebGL tidak tersedia: ' + error.message;
  output.textContent = String(error.stack || error);
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#627e8e');
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const hemi = new THREE.HemisphereLight(0xe7f5ff, 0x344333, 2.0);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe8c7, 2.4);
sun.position.set(-8, 16, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(100, 100),
  new THREE.MeshStandardMaterial({ color: '#375f3c', roughness: 0.96 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const actors = [];
let verifiedRigs = 0;
let auditedVertices = 0;
let elapsed = 0;
let frozenAt = null;
window.__VISUAL01_DIAG__ = Object.freeze({
  freeze(at = 0.75) { frozenAt = Number.isFinite(at) ? Math.max(0, at) : 0.75; elapsed = frozenAt; },
  unfreeze() { frozenAt = null; },
  getState() {
    return { count: actors.length, quality: qualityInput.value, pose: poseInput.value,
      camera: cameraInput.value, version: configurationVersion };
  },
  // This API replaces fragile click-and-wait polling: each result is
  // atomically linked to the exact athlete count just configured.
  async scenario({ quality, count, pose = 'sprint', camera: angle = 'front' }) {
    if (!['low', 'high'].includes(quality) || ![1, 4, 10, 22].includes(count)
      || !Object.hasOwn(poseOptions, pose) || !['front', 'side', 'back'].includes(angle))
      throw new RangeError('Invalid VISUAL-01 scenario');
    qualityInput.value = quality;
    countInput.value = String(count);
    poseInput.value = pose;
    cameraInput.value = angle;
    frozenAt = null;
    configure();
    if (actors.length !== count) throw new Error('Configured athlete count mismatch');
    status.textContent = 'Mengukur ' + count + ' model / ' + quality + '…';
    const measurement = await measure();
    if (measurement.athletes !== count || measurement.actualAthletes !== count
      || measurement.verifiedRigs !== count || measurement.auditedVertices <= 0
      || measurement.quality !== quality)
      throw new Error('Measured athlete count does not match configured scene');
    status.textContent = 'Pengukuran selesai: ' + count + ' model aktual.';
    return { configuredAthletes: actors.length, measurement };
  },
});
let last = performance.now();
let collecting = null;
let configurationVersion = 0;
let results = [];
const poseOptions = Object.freeze({
  idle: { speed: 0, action: 'idle' },
  walk: { speed: 1.6, action: 'run' },
  sprint: { speed: 6.8, action: 'run' },
  dribble: { speed: 2.8, action: 'run', closeControl: true },
  pass: { speed: 0.4, action: 'kick', actionTimer: 0.22 },
  shot: { speed: 1.8, action: 'kick', actionTimer: 0.19 },
  turn: { speed: 3.6, action: 'run', heading: 0.8 },
  receive: { speed: 0.5, action: 'receive', actionTimer: 0.2 },
});
function configure() {
  configurationVersion++;
  for (const actor of actors) actor.dispose();
  actors.length = 0;
  verifiedRigs = 0;
  auditedVertices = 0;
  const count = Number(countInput.value);
  const quality = qualityInput.value;
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const gap = 2.7;
  for (let index = 0; index < count; index++) {
    const actor = createFootballer({
      name: 'VISUAL ' + (index + 1),
      number: (index % 22) + 1,
      team: index % 2 ? 'away' : 'home',
      isKeeper: index % 10 === 9,
      quality,
    });
    actor.baseX = ((index % columns) - (columns - 1) / 2) * gap;
    actor.baseZ = (Math.floor(index / columns) - (rows - 1) / 2) * gap;
    actor.setDetail(quality, 3);
    const rigAudit = auditAthleteRig(actor.group);
    if (!rigAudit.ok) {
      actor.dispose();
      throw new Error('Invalid athlete procedural geometry: ' + rigAudit.issues.join(', '));
    }
    verifiedRigs++;
    auditedVertices += rigAudit.vertexCount;
    scene.add(actor.group);
    actors.push(actor);
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, quality === 'high' ? 1.5 : 1));
  renderer.shadowMap.enabled = quality === 'high';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = quality === 'high';
  setCamera();
  status.textContent = count + ' model aktual, kualitas ' + (quality === 'high' ? 'Tinggi' : 'Ringan');
}
function setCamera() {
  const count = actors.length;
  const rows = Math.ceil(count / Math.ceil(Math.sqrt(count)));
  const spread = Math.max(2.8, (Math.ceil(Math.sqrt(count)) - 1) * 2.7);
  const distance = count === 1 ? 4.3 : spread * 1.6 + 5.5;
  const height = count === 1 ? 1.75 : 2.1 + rows;
  const angle = cameraInput.value;
  if (angle === 'side') camera.position.set(distance, height, 0);
  else if (angle === 'back') camera.position.set(0, height, -distance);
  else camera.position.set(0, height, distance);
  camera.lookAt(0, 0.92, 0);
}
function resize() {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width)), height = Math.max(1, Math.floor(rect.height));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
function playerPose(index) {
  const mode = poseOptions[poseInput.value] || poseOptions.idle;
  const heading = mode.heading ?? 0;
  const speed = mode.speed;
  return {
    x: actors[index].baseX, z: actors[index].baseZ,
    heading, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed,
    animationSpeed: speed, animationPhase: elapsed * (2.5 + speed * 1.5) + index * 0.4,
    action: mode.action, actionTimer: mode.actionTimer ?? 0,
    closeControl: Boolean(mode.closeControl),
  };
}
function percentile(sorted, p) { return sorted[Math.max(0, Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p)))] ?? 0; }
function finishSample(sample) {
  const values = sample.intervals.filter(x => x > 0 && x < 1000).sort((a, b) => a - b);
  if (values.length < 10) throw new Error('Insufficient animation frames for benchmark');
  const duration = sample.duration / 1000;
  const result = {
    quality: sample.quality, athletes: sample.count, actualAthletes: sample.actualCount,
    pose: sample.pose,
    camera: sample.camera, viewport: sample.viewport, dpr: renderer.getPixelRatio(),
    frames: values.length, fps: Number((values.length / duration).toFixed(1)),
    verifiedRigs, auditedVertices, likenessVerified: false,
    fpsLow1Percent: Number((1000 / percentile(values, 0.99)).toFixed(1)),
    frameMsP50: Number(percentile(values, 0.50).toFixed(2)),
    frameMsP95: Number(percentile(values, 0.95).toFixed(2)),
    drawCalls: sample.callsMax, triangles: sample.trianglesMax,
    shaderPrograms: renderer.info.programs?.length ?? null,
    webglVendor: renderer.getContext().getParameter(renderer.getContext().VENDOR),
    webglRenderer: renderer.getContext().getParameter(renderer.getContext().RENDERER),
    userAgent: navigator.userAgent,
    webglVersion: renderer.capabilities.isWebGL2 ? 'WebGL 2' : 'WebGL 1',
    timestamp: new Date().toISOString(),
  };
  results.push(result);
  output.textContent = JSON.stringify(results, null, 2);
  return result;
}
async function measure() {
  // Warm up and sample requestAnimationFrame cadence (not GPU query timing).
  const version = configurationVersion;
  await new Promise(resolve => setTimeout(resolve, 3000));
  if (version !== configurationVersion) throw new Error('Benchmark configuration changed during warmup');
  const sample = {
    quality: qualityInput.value, count: Number(countInput.value), actualCount: actors.length,
    pose: poseInput.value, camera: cameraInput.value,
    viewport: canvas.width + 'x' + canvas.height,
    intervals: [], callsMax: 0, trianglesMax: 0, start: performance.now(),
  };
  if (sample.actualCount !== sample.count) throw new Error('Scene athlete count differs from selected input');
  collecting = sample;
  // Slow software WebGL needs more observed frames for the 22-athlete case.
  // This measures genuine cadence rather than assuming a 60 FPS renderer.
  await new Promise(resolve => setTimeout(resolve, sample.count === 22 ? 6500 : 3000));
  collecting = null;
  sample.duration = performance.now() - sample.start;
  if (version !== configurationVersion) throw new Error('Benchmark configuration changed during sampling');
  return finishSample(sample);
}
function updateScene(dt) {
  if (frozenAt === null) elapsed += dt;
  else elapsed = frozenAt;
  for (let i = 0; i < actors.length; i++) actors[i].update(playerPose(i), frozenAt === null ? dt : 0, elapsed);
}
function animate(now) {
  const interval = now - last;
  last = now;
  updateScene(Math.min(0.05, interval / 1000));
  renderer.render(scene, camera);
  if (collecting) {
    collecting.intervals.push(interval);
    collecting.callsMax = Math.max(collecting.callsMax, renderer.info.render.calls);
    collecting.trianglesMax = Math.max(collecting.trianglesMax, renderer.info.render.triangles);
  }
  requestAnimationFrame(animate);
}
async function run(callback) {
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  try {
    await callback();
    status.textContent = 'Pengukuran selesai; angka bukan sertifikasi GPU tanpa pemeriksaan screenshot.';
  } catch (error) {
    status.textContent = 'Pengukuran gagal: ' + error.message;
  } finally {
    for (const button of document.querySelectorAll('button')) button.disabled = false;
  }
}
$('run').onclick = () => run(async () => { status.textContent = 'Warmup dan sampel…'; await measure(); });
$('matrix').onclick = () => run(async () => {
  results = [];
  for (const quality of ['low', 'high']) for (const count of [1, 4, 10, 22]) {
    qualityInput.value = quality;
    countInput.value = String(count);
    configure();
    status.textContent = 'Mengukur ' + count + ' atlet / ' + quality + '…';
    await measure();
  }
});
$('snapshot').onclick = () => {
  renderer.render(scene, camera);
  const a = document.createElement('a');
  a.download = 'visual-01-' + qualityInput.value + '-' + countInput.value + '-' + poseInput.value + '-' + cameraInput.value + '.png';
  a.href = canvas.toDataURL('image/png'); a.click();
};
$('csv').onclick = () => {
  if (!results.length) return;
  const keys = Object.keys(results[0]);
  const csv = [keys.join(','), ...results.map(r => keys.map(k => JSON.stringify(r[k] ?? '')).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'visual-01-webgl.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
for (const item of [qualityInput, countInput]) item.addEventListener('change', configure);
cameraInput.addEventListener('change', setCamera);
try {
  configure();
  resize();
  new ResizeObserver(resize).observe(canvas);
  requestAnimationFrame(animate);
} catch (error) {
  status.textContent = 'WebGL tidak tersedia: ' + error.message;
  output.textContent = String(error.stack || error);
}
