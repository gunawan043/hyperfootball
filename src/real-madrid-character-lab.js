import * as THREE from 'three';
import { createFootballer } from './footballer.js';
import { auditAthleteRig } from './athlete-rig-audit.js';
import { resolveRealMadridAppearance } from './real-madrid-appearance.js';

const roster = Object.freeze({
  mbappe: { name: 'Kylian Mbappé', number: 10 },
  vinicius: { name: 'Vinícius Júnior', number: 7 },
  bellingham: { name: 'Jude Bellingham', number: 5 },
  valverde: { name: 'Federico Valverde', number: 8 },
  guler: { name: 'Arda Güler', number: 15 },
  courtois: { name: 'Thibaut Courtois', number: 1, isKeeper: true },
});
const get = id => document.getElementById(id);
const canvas = get('character-stage');
const status = get('status');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#17263b');
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
scene.add(new THREE.HemisphereLight(0xe1efff, 0x3f536a, 1.8));
const key = new THREE.DirectionalLight(0xffeeda, 3.2);
key.position.set(-3, 6, 5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = key.shadow.camera.bottom = -4;
key.shadow.camera.right = key.shadow.camera.top = 4;
scene.add(key);
const rim = new THREE.DirectionalLight(0xc1d5ff, 1.7);
rim.position.set(4, 3, -3);
scene.add(rim);
const floorGeometry = new THREE.CircleGeometry(4, 64);
const floorMaterial = new THREE.MeshStandardMaterial({ color: '#1a2c40', roughness: 0.94 });
const floor = new THREE.Mesh(floorGeometry, floorMaterial);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.11;
floor.receiveShadow = true;
scene.add(floor);
let actor = null, angle = 'front', frame = 0, last = 0, clock = 0;
const direction = { front: 0, side: Math.PI / 2, back: Math.PI };
function buildActor() {
  actor?.dispose();
  const selected = roster[get('player').value] || roster.mbappe;
  const preset = resolveRealMadridAppearance({
    clubId: 'api-football:team:541', name: selected.name, isKeeper: selected.isKeeper,
  });
  if (!preset) throw new Error('Preset pemain Real Madrid tidak ditemukan.');
  actor = createFootballer({
    name: selected.name, number: selected.number, team: 'home',
    clubId: 'api-football:team:541', isKeeper: !!selected.isKeeper,
    quality: get('quality').value,
  });
  const report = auditAthleteRig(actor.group);
  if (!report.ok) throw new Error('Audit kerangka gagal: ' + report.issues.join(', '));
  scene.add(actor.group);
  actor.setDetail(get('quality').value, 3);
  get('player-heading').textContent = selected.name;
  status.textContent = selected.name + ' · Kerangka: lulus · Detail: ' +
    get('quality').value + ' · Kemiripan wajah: belum diverifikasi';
}
function placeCamera() {
  const a = direction[angle];
  camera.position.set(Math.sin(a) * 3.25, 1.55, Math.cos(a) * 3.25);
  camera.lookAt(0, 0.93, 0);
  for (const button of document.querySelectorAll('[data-angle]'))
    button.setAttribute('aria-pressed', String(button.dataset.angle === angle));
}
function resize() {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.fov = width < height ? 54 : 42;
  camera.updateProjectionMatrix();
}
function animate(ms) {
  frame = requestAnimationFrame(animate);
  const dt = last ? Math.min(0.05, (ms - last) / 1000) : 0;
  last = ms;
  clock += dt;
  if (actor) {
    const choice = get('motion').value;
    const speed = choice === 'walk' ? 1.4 : choice === 'run' ? 6.4 : choice === 'dribble' ? 3.3 : 0;
    const action = choice === 'kick' ? 'kick' : 'idle';
    actor.update({ x: 0, z: 0, vx: 0, vz: speed, heading: 0,
      animationSpeed: speed, closeControl: choice === 'dribble',
      action, actionTimer: choice === 'kick' ? 0.38 * (1 - (clock % 1.4) / 1.4) : 0,
    }, dt, clock);
    // Camera alone orbits the model. Rotating both makes all three views identical.
  }
  renderer.render(scene, camera);
}
get('player').addEventListener('change', buildActor);
get('quality').addEventListener('change', buildActor);
get('angles').addEventListener('click', event => {
  const target = event.target.closest('[data-angle]');
  if (!target) return;
  angle = target.dataset.angle;
  placeCamera();
});
get('reset').addEventListener('click', () => {
  get('player').value = 'mbappe';
  get('motion').value = 'idle';
  get('quality').value = 'high';
  angle = 'front';
  placeCamera();
  buildActor();
});
window.addEventListener('resize', resize, { passive: true });
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(frame);
  actor?.dispose();
  floorGeometry.dispose();
  floorMaterial.dispose();
  renderer.dispose();
}, { once: true });
resize();
placeCamera();
buildActor();
frame = requestAnimationFrame(animate);
