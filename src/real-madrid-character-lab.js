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
let actor = null, frame = 0, last = 0, clock = 0;
let yaw = 0, elevation = 0.06, framing = 'face';
const contacts = new Map();
let pinchDistance = 0;
const views = Object.freeze({
  face: { center: 1.69, distance: 0.58 },
  torso: { center: 1.30, distance: 1.44 },
  full: { center: 0.96, distance: 3.15 },
});
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const zoom = () => Number(get('zoom').value) / 100;
function setFraming(value) {
  if (!views[value]) return;
  framing = value;
  for (const button of document.querySelectorAll('[data-view]'))
    button.setAttribute('aria-pressed', String(button.dataset.view === value));
  get('focus-banner').textContent = value === 'face'
    ? 'Wajah diperbesar · geser untuk memutar, cubit atau scroll untuk zoom. Detail masih prosedural.'
    : value === 'torso' ? 'Detail jersey dan tubuh bagian atas · putar model dengan sentuhan.'
      : 'Seluruh tubuh, jersey, dan sepatu · animasi dapat diuji dari panel.';
  placeCamera();
}
function setZoom(value) {
  get('zoom').value = String(clamp(Math.round(value / 10) * 10, 70, 220));
  get('zoom-value').textContent = get('zoom').value + '%';
  placeCamera();
}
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
  actor.setDetail(get('quality').value, 0.7);
  get('player-heading').textContent = selected.name;
  status.textContent = selected.name + ' · Kerangka: lulus · Detail: ' +
    get('quality').value + ' · Kemiripan wajah: belum diverifikasi';
}
function placeCamera() {
  const view = views[framing];
  const distance = Math.max(0.4, view.distance / zoom());
  const y = view.center;
  camera.position.set(Math.sin(yaw) * distance * Math.cos(elevation),
    y + Math.sin(elevation) * distance, Math.cos(yaw) * distance * Math.cos(elevation));
  camera.lookAt(0, y, 0);
  for (const button of document.querySelectorAll('[data-angle]')) {
    const desired = direction[button.dataset.angle];
    const difference = Math.abs(Math.atan2(Math.sin(yaw - desired), Math.cos(yaw - desired)));
    button.setAttribute('aria-pressed', String(difference < 0.04));
  }
}
function resize() {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.fov = width < height ? 45 : 42;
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
  yaw = direction[target.dataset.angle];
  elevation = 0.06;
  placeCamera();
});
get('reset').addEventListener('click', () => {
  get('player').value = 'mbappe';
  get('motion').value = 'idle';
  get('quality').value = 'high';
  yaw = 0; elevation = 0.06;
  get('zoom').value = '120';
  get('zoom-value').textContent = '120%';
  setFraming('face');
  buildActor();
});

get('framing').addEventListener('click', event => {
  const pressed = event.target.closest('[data-view]');
  if (pressed) setFraming(pressed.dataset.view);
});
get('zoom').addEventListener('input', () => setZoom(Number(get('zoom').value)));
get('capture').addEventListener('click', () => {
  renderer.render(scene, camera);
  const link = document.createElement('a');
  link.download = 'hyperfootball-' + get('player').value + '-' + framing + '.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
});
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  setZoom(Number(get('zoom').value) + (event.deltaY < 0 ? 10 : -10));
}, { passive: false });
canvas.addEventListener('pointerdown', event => {
  canvas.setPointerCapture(event.pointerId);
  contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
  pinchDistance = 0;
});
canvas.addEventListener('pointermove', event => {
  const previous = contacts.get(event.pointerId);
  if (!previous) return;
  const dx = event.clientX - previous.x;
  const dy = event.clientY - previous.y;
  contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (contacts.size === 1) {
    yaw -= dx * 0.009;
    elevation = clamp(elevation + dy * 0.006, -0.42, 0.55);
    placeCamera();
  } else if (contacts.size === 2) {
    const [one, two] = [...contacts.values()];
    const distance = Math.hypot(one.x - two.x, one.y - two.y);
    if (pinchDistance) setZoom(Number(get('zoom').value) * distance / pinchDistance);
    pinchDistance = distance;
  }
});
const endGesture = event => {
  contacts.delete(event.pointerId);
  pinchDistance = 0;
};
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
  canvas.addEventListener(name, endGesture);
window.addEventListener('resize', () => { resize(); placeCamera(); }, { passive: true });
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(frame);
  actor?.dispose();
  floorGeometry.dispose();
  floorMaterial.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
}, { once: true });
window.__CHARACTER_DIAG__ = Object.freeze({
  view: () => framing,
  zoom: () => zoom(),
  camera: () => camera.position.toArray(),
  subject: () => actor?.group.name ?? null,
  orbit: () => yaw,
});
resize();
placeCamera();
buildActor();
frame = requestAnimationFrame(animate);
