import './style.css';
import './replay.css';
import './match.css';
import './visuals.css';
import './player-ratings.css';
import './squad.css';
import './squad-integration.css';
import './fc-console.css';
import './fc-kickoff.css';
import { FIELD } from './simulation.js';
import { createGameRenderer } from './renderer.js';
import { GameSession } from './session.js';
import { createFrameClock } from './frame-clock.js';
import { createFrameMetrics } from './frame-metrics.js';
import { createPerformanceEvidence } from './performance-evidence.js';
import { shouldRenderScene, shouldAdvanceSimulation } from './render-lifecycle.js';
import { createPlayerProfileUI } from './player-profile-ui.js';
import { createDemoCatalog, mergeCatalog, createDefaultLineup, createMatchSetup } from './roster.js';
import { createSquadUI } from './fc-squad-ui.js';
import { readKeyboardAxes } from './local-keyboard.js';
import { fetchRosterSource } from './roster-source-client.js';
import {fetchApiUsageStatus} from './api-usage-status.js';
import { practiceEntry, practiceFiveSelection } from './practice-entry.js';

const $ = id => document.getElementById(id);
const setText = (element, value) => { if (element.textContent !== String(value)) element.textContent = String(value); };
const SCENARIOS = {
  combination: { title: 'Kombinasi serangan', description: 'Tarik bek keluar, buka jalur umpan, lalu cari celah menuju gawang.', focus: 'Umpan & pergerakan' },
  finishing: { title: 'Penyelesaian akhir', description: 'Mulai lebih dekat ke kotak penalti. Atur sentuhan dan pilih kekuatan tembakanmu.', focus: 'Kontrol & tembakan' },
  dribbling: { title: 'Kuasai sentuhan', description: 'Hadapi tekanan bek. Ubah tempo, lindungi ruang, dan bawa bola ke depan.', focus: 'Dribel & perubahan arah' },
};
const CAMERA_NAMES = { broadcast: 'Broadcast', close: 'Dekat', tactical: 'Taktis' };
const LIGHTING_NAMES = { daylight: 'Siang', sunset: 'Senja', night: 'Malam' };
const QUALITY_NAMES = { high: 'Tinggi', medium: 'Sedang', low: 'Ringan' };
const QUALITY_DETAILS = { high: 'Detail pemain dan rumput tertinggi untuk kamera dekat.', medium: 'Detail dan bayangan lebih ringan untuk permainan sehari-hari.', low: 'Detail minimum, tanpa rumput 3D dan bayangan dinamis.' };
const REPLAY_ANGLES = ['broadcast', 'sideline', 'goal', 'player'];
const DEFAULT_TEAM_NAMES = { home: 'NUSA FC', away: 'SAMUDRA' };
const MATCH_DURATION = 180;
const defaults = { quality: window.matchMedia('(pointer: coarse)').matches ? 'medium' : 'high', lighting: 'daylight', showPerformance: false, difficulty: 'balanced', camera: 'broadcast', guides: true, autoReplay: true };
let preferences = { ...defaults };
let graphicsContextLost = false;
try {
  const saved = JSON.parse(localStorage.getItem('hyperfootball.preferences.v1') || '{}');
  if (['high', 'medium', 'low'].includes(saved.quality)) preferences.quality = saved.quality;
  if (['relaxed', 'balanced', 'intense'].includes(saved.difficulty)) preferences.difficulty = saved.difficulty;
  if (Object.hasOwn(CAMERA_NAMES, saved.camera)) preferences.camera = saved.camera;
  if (Object.hasOwn(LIGHTING_NAMES, saved.lighting)) preferences.lighting = saved.lighting;
  if (typeof saved.showPerformance === 'boolean') preferences.showPerformance = saved.showPerformance;
  if (typeof saved.guides === 'boolean') preferences.guides = saved.guides;
  if (typeof saved.autoReplay === 'boolean') preferences.autoReplay = saved.autoReplay;
} catch { /* Browser storage is optional. */ }

const ROSTER_STORAGE = 'hyperfootball.rosters.v1';
const initialSquad = loadInitialSquad();
let rosterCatalog = initialSquad.catalog;
let squadSelection = initialSquad.selection;
let squadSaved = true;
let matchSetup = createMatchSetup(rosterCatalog, squadSelection);
const practiceFive = practiceEntry(window.location.search, '5v5');
let practiceLoading = false;
let selectedMode = 'match';
let matchPlayerMode = 'single'; // Explicit: one human vs CPU, or two humans locally.
let selectedTrainingScenario = 'combination';
let session = makeSession();
let simulation = session.simulation;
let view;
let started = false;
let activeModal = null;
let resumeAfterModal = false;
let resumeReplayAfterModal = false;
let replayUIActive = false;
let replayAngle = 'broadcast';
let returnFocus = null;
let lastEventId = 0;
let toastDeadline = 0;
let hudElapsed = 0;
let touchShot = false;
let touchSprint = false;
let touchClose = false;
let keyboardShot = false;
let awayKeyboardShot = false;
let inspection = null;
const frameMetrics = createFrameMetrics();
const performanceEvidence = createPerformanceEvidence();
const pressed = new Set();
const movementCodes = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','KeyE','KeyL']);
const edges = { passPressed: false, switchPressed: false, shootReleased: false, tacklePressed: false };
const awayEdges = { passPressed: false, switchPressed: false, shootReleased: false, tacklePressed: false };
const touchMove = { x: 0, y: 0 };
const actionCodes = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyJ','KeyK','KeyQ','KeyR','KeyC','KeyH','KeyE','KeyF','KeyV','KeyL','KeyU','KeyI','KeyO','KeyP','Escape','Enter']);
const radar = $('radar').getContext('2d');
const controls = {
  welcome: $('welcome'), hud: $('hud'), loading: $('loading-screen'), pause: $('pause-button'),
  time: $('session-time'), goals: $('goals'), shots: $('shots'), passes: $('passes'),
  number: $('player-number'), name: $('player-name'), role: $('player-role'),
  stamina: $('stamina-fill'), staminaTrack: $('stamina-track'),
  charge: $('charge-indicator'), chargeFill: $('charge-fill'), chargeValue: $('charge-value'),
  result: $('result-banner'), resultType: $('result-type'), resultTitle: $('result-title'), resultSubtitle: $('result-subtitle'),
  toast: $('toast'), modalBackdrop: $('modal-backdrop'), touch: $('touch-controls'),
};
const playerProfileUI = createPlayerProfileUI();
const squadUI = createSquadUI({ container: $('squad-content'), onApply: applySquad, onClose: () => closeModal(false) });

function loadInitialSquad() {
  const catalog = createDemoCatalog();
  const selection = {
    homeClubId: catalog.clubs[0].id, awayClubId: catalog.clubs[1].id,
    homeLineup: createDefaultLineup(catalog.clubs[0]), awayLineup: createDefaultLineup(catalog.clubs[1]),
  };
  try {
    const raw = localStorage.getItem(ROSTER_STORAGE);
    if (!raw || raw.length > 2 * 1024 * 1024) return { catalog, selection };
    const saved = JSON.parse(raw);
    const restored = mergeCatalog(catalog, saved.catalog);
    createMatchSetup(restored, saved.selection);
    return { catalog: restored, selection: saved.selection };
  } catch { return { catalog, selection }; }
}

function teamName(team, state = simulation.state, short = false) {
  const info = state.teams?.[team];
  return (short ? info?.shortName || info?.name : info?.name) || DEFAULT_TEAM_NAMES[team] || team;
}

function syncTeamLabels() {
  const state = simulation.state;
  for (const team of ['home', 'away']) {
    const full = teamName(team, state);
    const short = teamName(team, state, true);
    for (const id of [`menu-${team}-team`, `match-${team}-team`, `fulltime-${team}-team`]) {
      setText($(id), short);
      $(id).title = full;
    }
    setText($(`fulltime-${team}-heading`), full);
  }
  setText($('menu-controlled-team'), matchPlayerMode === 'local'
    ? `${teamName('home', state, true)} (P1) · ${teamName('away', state, true)} (P2)`
    : `${teamName('home', state, true)} · biru`);
  $('match-session-card').setAttribute('aria-label', `Pertandingan ${teamName('home', state)} melawan ${teamName('away', state)}`);
  const roles = ['GK', 'CB', 'LM', 'RM', 'ST'];
  const labels = $('match-session-card').querySelectorAll('.tactical-sketch text');
  ['home', 'away'].forEach((team, side) => roles.forEach((position, i) => {
    const player = state.players.find(item => item.team === team && item.position === position);
    if (labels[side * 5 + i] && player) setText(labels[side * 5 + i], player.number);
  }));
}

function openSquad() {
  if (started || selectedMode !== 'match') return;
  closeInspection(false);
  squadUI.open({ catalog: rosterCatalog, selection: squadSelection, editorMode: matchPlayerMode });
  openModal('squad');
}

function applySquad({ catalog, selection }) {
  if (started || selectedMode !== 'match') return false;
  const setup = createMatchSetup(catalog, selection);
  rosterCatalog = catalog;
  squadSelection = structuredClone(selection);
  matchSetup = setup;
  let saved = true;
  try {
    const serialized = JSON.stringify({ catalog, selection });
    if (serialized.length > 2 * 1024 * 1024) throw new RangeError('Catalog storage limit');
    localStorage.setItem(ROSTER_STORAGE, serialized);
  } catch { saved = false; }
  squadSaved = saved;
  closeModal(false);
  clearInput();
  session = makeSession();
  simulation = session.simulation;
  lastEventId = 0;
  syncModeUI();
  view?.snapCamera();
  $('squad-button').title = saved ? 'Skuad tersimpan di browser ini' : 'Skuad aktif untuk sesi ini; penyimpanan browser tidak tersedia';
}

function savePreferences() {
  try { localStorage.setItem('hyperfootball.preferences.v1', JSON.stringify(preferences)); } catch { /* Private browsing can deny storage. */ }
}

function setLighting(mode) {
  if (!Object.hasOwn(LIGHTING_NAMES, mode)) return;
  preferences.lighting = mode;
  view?.setLighting(mode);
  $('lighting-select').value = mode;
  $('inspection-lighting').value = mode;
  setText($('lighting-label'), LIGHTING_NAMES[mode]);
  document.body.dataset.lighting = mode;
  savePreferences();
}

function setQuality(quality) {
  if (!Object.hasOwn(QUALITY_NAMES, quality)) return;
  preferences.quality = quality;
  view?.setQuality(quality);
  $('quality').value = quality;
  $('inspection-quality').value = quality;
  setText($('quality-description'), QUALITY_DETAILS[quality]);
  setText($('performance-quality'), QUALITY_NAMES[quality]);
  savePreferences();
}

function setPerformanceVisible(value) {
  preferences.showPerformance = Boolean(value);
  $('show-performance').checked = preferences.showPerformance;
  $('performance-meter').classList.toggle('hidden', !preferences.showPerformance);
  $('performance-meter').classList.remove('slow');
  frameMetrics.reset();
  for (const id of ['fps-value', 'frame-p95-value', 'draw-calls-value', 'triangles-value']) setText($(id), '—');
  savePreferences();
}

function updatePerformance(now, frameGap) {
  if (!preferences.showPerformance) return;
  if (activeModal === 'squad' || document.hidden || graphicsContextLost || frameGap > 1000) {
    // RAF still drives keyboard/gamepad input while the 3D scene is suspended;
    // counting those callbacks as rendered FPS would be misleading.
    frameMetrics.reset();
    for (const id of ['fps-value', 'frame-p95-value', 'draw-calls-value', 'triangles-value']) setText($(id), '—');
    $('performance-meter').classList.remove('slow');
    return;
  }
  const sample = frameMetrics.sample(now, frameGap, view?.diagnostics());
  if (!sample) return;
  performanceEvidence.add(sample);
  $('export-diagnostics').disabled = false;
  setText($('fps-value'), Math.round(sample.fps));
  setText($('frame-p95-value'), sample.frameP95Ms ?? '—');
  setText($('draw-calls-value'), sample.drawCalls ?? '—');
  setText($('triangles-value'), sample.triangles === null ? '—' : sample.triangles.toLocaleString('id-ID'));
  $('performance-meter').classList.toggle('slow', sample.fps < 30);
}

function updateInspectionControls() {
  if (!inspection) return;
  const player = simulation.state.players.find(item => item.id === inspection.playerId);
  if (!player) return;
  $('inspection-player').value = player.id;
  setText($('inspection-name'), player.name);
  setText($('inspection-team'), teamName(player.team));
  setText($('inspection-number'), String(player.number).padStart(2, '0'));
  setText($('inspection-position'), player.position || player.profile?.primaryPosition || (player.role === 'keeper' ? 'GK' : player.role === 'defender' ? 'CB' : 'ST'));
  playerProfileUI.setPlayer(player);
  const degrees = Math.round(inspection.orbit * 180 / Math.PI);
  $('inspection-orbit').value = degrees;
  setText($('inspection-orbit-value'), `${degrees}°`);
  const zoom = Math.round((7 - inspection.distance) / 4.6 * 100);
  $('inspection-zoom').value = zoom;
  setText($('inspection-zoom-value'), `${zoom}%`);
}

function openInspection() {
  if (!view || started || activeModal || inspection) return;
  clearInput();
  inspection = { playerId: simulation.state.controlledId, orbit: 0, distance: 3.78 };
  const select = $('inspection-player');
  select.replaceChildren();
  for (const team of ['home', 'away']) {
    const group = document.createElement('optgroup');
    group.label = teamName(team);
    for (const player of simulation.state.players.filter(item => item.team === team)) {
      const option = document.createElement('option');
      option.value = player.id;
      option.textContent = `${player.number} · ${player.name}`;
      group.append(option);
    }
    select.append(group);
  }
  controls.welcome.classList.add('hidden');
  $('inspection-overlay').classList.remove('hidden');
  document.body.classList.add('is-inspecting');
  setText($('inspection-play'), selectedMode === 'match' ? 'Mulai pertandingan' : 'Mulai latihan');
  updateInspectionControls();
  view.snapCamera();
  $('inspection-exit').focus({ preventScroll: true });
}

function closeInspection(focus = true) {
  if (!inspection) return;
  playerProfileUI.close();
  inspection = null;
  $('inspection-overlay').classList.add('hidden');
  document.body.classList.remove('is-inspecting');
  controls.welcome.classList.remove('hidden');
  clearInput();
  view?.snapCamera();
  if (focus) $('inspect-player-button').focus({ preventScroll: true });
}

function rotateInspection(degrees) {
  if (!inspection) return;
  inspection.orbit = (inspection.orbit + degrees * Math.PI / 180 + Math.PI * 2) % (Math.PI * 2);
  updateInspectionControls();
}

function makeSession() {
  return new GameSession({ mode: selectedMode, matchSetup: selectedMode === 'match' ? matchSetup : undefined, matchDuration: MATCH_DURATION, difficulty: preferences.difficulty, scenario: selectedTrainingScenario, autoReplay: preferences.autoReplay,
    localMultiplayer: selectedMode === 'match' && matchPlayerMode === 'local' });
}

function syncModeUI() {
  const match = selectedMode === 'match';
  $('practice-api').classList.toggle('hidden', !practiceFive || !match);
  $('practice-api-refresh').disabled = !match || started || practiceLoading;
  syncTeamLabels();
  $('squad-button').classList.toggle('hidden', !match);
  $('welcome-tagline').classList.toggle('hidden', match);
  $('squad-save-note').classList.toggle('hidden', !match || squadSaved);
  document.body.classList.toggle('is-match', match);
  $('training-session-card').classList.toggle('hidden', match);
  $('match-session-card').classList.toggle('hidden', !match);
  $('training-scoreboard').classList.toggle('hidden', match);
  $('match-scoreboard').classList.toggle('hidden', !match);
  $('match-status').classList.toggle('hidden', !match);
  $('touch-tackle').classList.toggle('hidden', !match);
  $('player-mode-selector').classList.toggle('hidden', !match);
  $('local-controls-note').classList.toggle('hidden', !match || matchPlayerMode !== 'local');
  $('player-two-card').classList.toggle('hidden', !match || matchPlayerMode !== 'local');
  $('away-charge-indicator').classList.toggle('hidden', !match || matchPlayerMode !== 'local');
  $('solo-controls-help').classList.toggle('hidden', match && matchPlayerMode === 'local');
  $('local-controls-help').classList.toggle('hidden', !match || matchPlayerMode !== 'local');
  for (const button of document.querySelectorAll('[data-player-mode]')) {
    const active = button.dataset.playerMode === matchPlayerMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  setText($('away-mode-label'), match && matchPlayerMode === 'local' ? 'PEMAIN 2' : 'LAWAN AI');
  setText($('mode-header-tag'), match ? 'LATIHAN · 5V5' : 'LATIHAN TEKNIK · 2V1');
  setText($('mode-description'), match
    ? practiceFive
      ? 'Sparing latihan 5 lawan 5 di stadion 3D. Skuad API dapat dipakai jika tersedia; jika tidak, tim demo tetap siap.'
      : matchPlayerMode === 'local'
        ? 'Latihan 5v5 bersama dua pemain di satu keyboard. Setiap pemain mengendalikan tim berbeda.'
        : 'Latih umpan, pergerakan, dan penyelesaian akhir dalam sparing 5v5 melawan komputer.'
    : 'Latihan teknik 2v1 bersama penjaga gawang: buka ruang, kombinasi dan tembak.');
  setText($('mode-format'), match
    ? `LATIHAN 5v5 · 3 MENIT · ${matchPlayerMode === 'local' ? '2 PEMAIN' : 'VS CPU'} · ${teamName('home', simulation.state, true)} vs ${teamName('away', simulation.state, true)}`
    : 'LATIHAN TEKNIK · 2v1 + KIPER');
  setText($('start-button-label'), match ? 'MULAI LATIHAN 5V5' : 'MULAI LATIHAN TEKNIK');
  setText($('active-scenario'), match
    ? matchPlayerMode === 'local' ? 'Latihan 5v5 · 2 pemain lokal' : 'Latihan tanding 5v5'
    : SCENARIOS[selectedTrainingScenario].title);
  setText($('squad-button-label'), matchPlayerMode === 'local' ? 'Atur kedua tim' : 'Atur tim kamu');
  setText($('restart-label'), match ? 'Latihan ulang' : 'Ulangi');
  $('restart-button').title = match ? 'Mulai ulang pertandingan, skor dan waktu (R)' : 'Ulangi posisi latihan (R)';
  setText($('pause-restart'), match ? 'Mulai pertandingan baru' : 'Ulangi posisi awal');
  const resumeLabel = $('resume-button').firstChild;
  if (resumeLabel?.nodeType === Node.TEXT_NODE) resumeLabel.textContent = match ? 'LANJUTKAN PERTANDINGAN' : 'LANJUTKAN LATIHAN';
  for (const button of document.querySelectorAll('[data-mode]')) {
    const active = button.dataset.mode === selectedMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function chooseMode(mode) {
  if (started || !['match', 'training'].includes(mode) || selectedMode === mode) return;
  selectedMode = mode;
  clearInput();
  session = makeSession();
  simulation = session.simulation;
  lastEventId = 0;
  syncModeUI();
  view?.snapCamera();
}

/**
 * Opt-in practice fetch runs only while the 5v5 menu is open; API arrivals
 * after kick-off or while the Team Management modal is editing are ignored.
 * A validated new setup is committed atomically only in local session memory.
 * Failure keeps the previous demo / user-provided roster untouched.
 */
/**
 * Status-only read: no quota is consumed by this check, and the result is
 * the Worker reservation ledger, not the provider's complete account usage.
 */
async function refreshPracticeQuota() {
  const indicator=$('practice-api-quota');
  if(!indicator)return;
  try {
    const info=await fetchApiUsageStatus({signal:AbortSignal.timeout(10000)});
    indicator.textContent=info.available?info.detail
      :info.headline+' '+info.detail;
    indicator.dataset.state=info.state;
  }catch {
    indicator.textContent='Pemakaian API belum dapat diperiksa; sumber lokal tetap aman.';
    indicator.dataset.state='unavailable';
  }
}
async function loadPracticeFive() {
  if (!practiceFive || selectedMode !== 'match' || started || activeModal
    || practiceLoading) return;
  practiceLoading = true;
  $('practice-api-status').textContent =
    'Memeriksa skuad API-Football melalui server. Jika belum tersedia, latihan demo tetap aktif.';
  syncModeUI();
  try {
    const result=await fetchRosterSource(rosterCatalog,{
      signal:AbortSignal.timeout(22000),
    });
    if (started || activeModal || selectedMode !== 'match') return;
    if (!['ready','partial'].includes(result.status)) {
      $('practice-api-status').textContent=result.message
        +' Skuad lokal tetap bisa dimainkan.';
      return;
    }
    const selection=practiceFiveSelection(result.catalog,result.importedClubIds);
    const setup=createMatchSetup(result.catalog,selection);
    // No localStorage write here. Only explicit Team Management Apply may
    // persist this roster, and no career ledger is touched by 5v5 practice.
    rosterCatalog=result.catalog;
    squadSelection=structuredClone(selection);
    matchSetup=setup;
    squadSaved=false;
    session=makeSession();
    simulation=session.simulation;
    lastEventId=0;
    syncModeUI();
    view?.snapCamera();
    $('practice-api-status').textContent=
      'KLUB API: '+teamName('home')+' vs '+teamName('away')
      +(result.staleClubs?' · '+result.staleClubs+' klub memakai cache lama.':'')
      +(result.status==='partial'?' Data sebagian tersedia.':'')
      +' Rating asli yang belum tersedia tetap ditampilkan —.';
  } catch(error) {
    if (started || activeModal || selectedMode !== 'match') return;
    $('practice-api-status').textContent=
      error?.name==='TimeoutError' ? 'Server API tidak merespons. Latihan demo tetap bisa dimainkan.'
      : error?.message==='Belum ada klub API dengan lima pemain yang sah.'
        ? error.message+' Latihan demo tetap bisa dimainkan.'
        : 'Data API belum siap. Latihan demo atau skuad lokal tetap bisa dimainkan.';
  } finally {
    practiceLoading=false;
    syncModeUI();
    if(practiceFive)void refreshPracticeQuota();
  }
}

function choosePlayerMode(mode) {
  if (started || selectedMode !== 'match' || !['single','local'].includes(mode) || matchPlayerMode === mode) return;
  matchPlayerMode = mode;
  clearInput();
  session = makeSession();
  simulation = session.simulation;
  lastEventId = 0;
  syncModeUI();
  view?.snapCamera();
}

function clearInput() {
  pressed.clear();
  keyboardShot = awayKeyboardShot = touchShot = false;
  touchSprint = touchClose = false;
  edges.passPressed = edges.switchPressed = edges.shootReleased = edges.tacklePressed = false;
  awayEdges.passPressed = awayEdges.switchPressed = awayEdges.shootReleased = awayEdges.tacklePressed = false;
  touchMove.x = touchMove.y = 0;
  $('joystick-stick').style.transform = '';
  $('touch-sprint').classList.remove('active');
  $('touch-close').classList.remove('active');
  $('touch-sprint').setAttribute('aria-pressed', 'false');
  $('touch-close').setAttribute('aria-pressed', 'false');
}

function startGame() {
  if (!view || activeModal) return;
  closeInspection(false);
  started = true;
  simulation.start();
  session.clearRecording();
  document.body.classList.add('is-playing');
  controls.welcome.classList.add('hidden');
  controls.hud.classList.remove('hidden');
  controls.pause.classList.remove('hidden');
  controls.touch.classList.remove('hidden');
  clearInput();
  $('game').focus({ preventScroll: true });
  updateHUD(0);
}

function restart() {
  if (!started) return;
  clearInput();
  if (activeModal) closeModal(false);
  if (selectedMode === 'match') {
    session = makeSession();
    simulation = session.simulation;
    simulation.start();
    lastEventId = simulation.state.lastEvent.id;
  } else session.resetAttempt();
  leaveReplayUI();
  view?.snapCamera();
  updateHUD(0);
  showToast(selectedMode === 'match' ? `Latihan 5v5 baru. Kickoff ${teamName('home')}, skor 0–0.` : 'Posisi diulang. Bangun serangan baru.');
  $('game').focus({ preventScroll: true });
}

function showMenu() {
  if (activeModal) closeModal(false);
  closeInspection(false);
  clearInput();
  session = makeSession();
  simulation = session.simulation;
  leaveReplayUI();
  lastEventId = 0;
  started = false;
  document.body.classList.remove('is-playing');
  controls.welcome.classList.remove('hidden');
  controls.hud.classList.add('hidden');
  controls.pause.classList.add('hidden');
  controls.touch.classList.add('hidden');
  controls.toast.classList.remove('visible');
  $('replay-button').disabled = true;
  syncModeUI();
  view?.snapCamera();
  $('start-button').focus({ preventScroll: true });
}

function openModal(name) {
  if (activeModal) closeModal(false);
  returnFocus = document.activeElement;
  resumeAfterModal = started && !session.playback && (simulation.state.phase === 'playing' || simulation.state.phase === 'result');
  resumeReplayAfterModal = !!session.playback && !session.playback.paused;
  session.playback?.pause();
  if (resumeAfterModal) simulation.togglePause();
  clearInput();
  activeModal = name;
  // A full-screen team editor does not need a blurred, live WebGL canvas
  // behind it. Keep the canvas dimensions intact for immediate resume.
  document.body.classList.toggle('is-managing-squad', name === 'squad');
  controls.modalBackdrop.classList.remove('hidden');
  $(`${name}-modal`).classList.remove('hidden');
  $('welcome').inert = true;
  $('hud').inert = true;
  document.querySelector('.topbar').inert = true;
  controls.touch.inert = true;
  $('replay-overlay').inert = true;
  $('inspection-overlay').inert = true;
  const focusTarget = $(`${name}-modal`).querySelector('button,select,input');
  focusTarget?.focus({ preventScroll: true });
}

function closeModal(resume = true) {
  if (!activeModal) return;
  if (activeModal === 'squad') squadUI.close();
  $(`${activeModal}-modal`).classList.add('hidden');
  controls.modalBackdrop.classList.add('hidden');
  $('welcome').inert = false;
  $('hud').inert = false;
  document.querySelector('.topbar').inert = false;
  controls.touch.inert = false;
  $('replay-overlay').inert = false;
  $('inspection-overlay').inert = false;
  activeModal = null;
  document.body.classList.remove('is-managing-squad');
  if (resume && resumeAfterModal && simulation.state.phase === 'paused') simulation.togglePause();
  if (resume && resumeReplayAfterModal) session.playback?.resume();
  resumeAfterModal = false;
  resumeReplayAfterModal = false;
  if (resume && started) $('game').focus({ preventScroll: true });
  else if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
}

function togglePause() {
  if (!started) return;
  if (simulation.state.phase === 'finished' && !session.playback) { showFullTime(); return; }
  if (session.playback && !activeModal) { toggleReplay(); return; }
  if (activeModal) closeModal();
  else openModal('pause');
}

function showToast(text, seconds = 2.6) {
  if (!started) return;
  controls.toast.textContent = text;
  controls.toast.classList.add('visible');
  toastDeadline = performance.now() + seconds * 1000;
}

function chooseScenario(scenario) {
  if (started || selectedMode !== 'training' || !Object.hasOwn(SCENARIOS, scenario)) return;
  selectedTrainingScenario = scenario;
  simulation.setScenario(scenario);
  session.clearRecording();
  const description = SCENARIOS[scenario];
  $('scenario-title').textContent = description.title;
  $('scenario-description').textContent = description.description;
  $('scenario-focus').textContent = description.focus;
  $('active-scenario').textContent = description.title;
  for (const button of document.querySelectorAll('[data-scenario]')) {
    const active = button.dataset.scenario === scenario;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function setCamera(mode, announce = false) {
  preferences.camera = mode;
  view?.setCamera(mode);
  $('camera-label').textContent = CAMERA_NAMES[mode];
  $('camera-select').value = mode;
  savePreferences();
  if (announce) showToast(`Kamera ${CAMERA_NAMES[mode]}`);
}

function cycleCamera() {
  const modes = Object.keys(CAMERA_NAMES);
  setCamera(modes[(modes.indexOf(preferences.camera) + 1) % modes.length], true);
  if (started && !activeModal) $('game').focus({ preventScroll: true });
}

function enterReplayUI() {
  if (!session.playback || replayUIActive) return;
  replayUIActive = true;
  clearInput();
  document.body.classList.add('is-replay');
  controls.hud.classList.add('hidden');
  controls.touch.classList.add('hidden');
  controls.pause.classList.add('hidden');
  controls.toast.classList.remove('visible');
  $('replay-overlay').classList.remove('hidden');
  const metadata = session.lastClip.metadata;
  const recordedTeam = metadata.scoringTeamName || metadata.teams?.[metadata.scoringTeam]?.name || DEFAULT_TEAM_NAMES[metadata.scoringTeam];
  $('replay-scorer').textContent = selectedMode === 'match' && recordedTeam
    ? `GOL ${recordedTeam}${metadata.scorer ? ` · ${metadata.scorer}` : ''}`
    : metadata.scorer ? `GOL ${metadata.scorer}` : 'GOL LATIHAN';
  const replayExitLabel = $('replay-exit').firstChild;
  if (replayExitLabel?.nodeType === Node.TEXT_NODE) replayExitLabel.textContent = selectedMode === 'match'
    ? simulation.state.match.finished ? 'KEMBALI KE HASIL ' : 'LANJUT PERTANDINGAN '
    : 'LANJUT LATIHAN ';
  $('replay-speed-value').textContent = Number.isFinite(metadata.shotSpeedKmh) ? Math.round(metadata.shotSpeedKmh) : '—';
  $('replay-timeline').max = String(session.playback.duration);
  $('replay-contact').disabled = !Number.isFinite(metadata.contactTime);
  $('replay-contact').title = Number.isFinite(metadata.contactTime) ? 'Jeda pada sentuhan yang terekam dengan kamera Pemain' : 'Sentuhan sebelum gol tidak tersedia dalam klip ini';
  const contactMarker = $('replay-contact-marker');
  contactMarker.hidden = !Number.isFinite(metadata.contactTime);
  if (!contactMarker.hidden) contactMarker.style.left = `${Math.min(99, Math.max(1, metadata.contactTime / session.playback.duration * 100))}%`;
  const marker = $('replay-goal-marker');
  marker.hidden = !Number.isFinite(metadata.goalTime);
  if (!marker.hidden) marker.style.left = `${Math.min(99, Math.max(1, metadata.goalTime / session.playback.duration * 100))}%`;
  setReplayAngle(replayAngle, false);
  view?.snapCamera();
  updateReplayHUD();
  $('game').focus({ preventScroll: true });
}

function leaveReplayUI() {
  if (!replayUIActive) return;
  replayUIActive = false;
  document.body.classList.remove('is-replay');
  document.body.classList.remove('is-player-replay');
  $('replay-overlay').classList.add('hidden');
  if (started) {
    controls.hud.classList.remove('hidden');
    controls.touch.classList.remove('hidden');
    controls.pause.classList.remove('hidden');
  }
  view?.snapCamera();
}

function openLastReplay() {
  if (!started || activeModal || session.playback) return;
  if (!session.openReplay()) { showToast('Cetak gol untuk merekam replay pertamamu.'); return; }
  enterReplayUI();
}

function exitReplay() {
  if (!session.playback) return;
  session.exitReplay();
  leaveReplayUI();
  clearInput();
  updateHUD(0);
  $('game').focus({ preventScroll: true });
}

function toggleReplay() {
  const playback = session.playback;
  if (!playback) return;
  if (playback.paused || playback.ended) {
    if (playback.ended) view?.snapCamera();
    playback.resume();
  } else playback.pause();
  updateReplayHUD();
}

function seekReplay(time) {
  if (!session.playback) return;
  session.playback.pause();
  session.playback.seek(time);
  view?.snapCamera();
  updateReplayHUD();
}

function rewindReplay() {
  if (!session.playback) return;
  session.playback.seek(0);
  session.playback.resume();
  view?.snapCamera();
  updateReplayHUD();
  $('game').focus({ preventScroll: true });
}

function inspectReplayContact() {
  const contactTime = session.lastClip?.metadata.contactTime;
  if (!session.playback || !Number.isFinite(contactTime)) return;
  setReplayAngle('player', false);
  seekReplay(contactTime);
  $('game').focus({ preventScroll: true });
}

function setReplayAngle(angle, focus = true) {
  if (!REPLAY_ANGLES.includes(angle)) return;
  replayAngle = angle;
  document.body.classList.toggle('is-player-replay', angle === 'player' && replayUIActive);
  for (const button of document.querySelectorAll('[data-replay-angle]')) {
    const active = button.dataset.replayAngle === angle;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  view?.snapCamera();
  if (focus) $('game').focus({ preventScroll: true });
}

function updateReplayHUD() {
  const playback = session.playback;
  if (!playback) return;
  $('replay-current-time').textContent = playback.time.toFixed(2).replace('.', ',');
  $('replay-duration').textContent = playback.duration.toFixed(2).replace('.', ',');
  $('replay-timeline').value = String(playback.time);
  $('replay-timeline').style.setProperty('--played', `${playback.duration ? playback.time / playback.duration * 100 : 0}%`);
  $('replay-timeline').setAttribute('aria-valuetext', `${playback.time.toFixed(1)} dari ${playback.duration.toFixed(1)} detik`);
  const label = playback.ended ? 'Putar lagi' : playback.paused ? 'Putar' : 'Jeda';
  $('replay-toggle').textContent = label;
  $('replay-toggle').setAttribute('aria-label', `${label} replay`);
  setText($('replay-state'), playback.ended ? 'Replay selesai' : playback.paused ? 'Dijeda' : playback.speed < 1 ? 'Gerak lambat' : 'Kecepatan normal');
  for (const button of document.querySelectorAll('[data-replay-speed]')) {
    const active = Number(button.dataset.replaySpeed) === playback.speed;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function readInput() {
  const local = selectedMode === 'match' && matchPlayerMode === 'local';
  const axes = readKeyboardAxes(pressed, local);
  const move = view.movement(axes.home.x + touchMove.x, axes.home.y - touchMove.y);
  const awayMove = axes.away ? view.movement(axes.away.x, axes.away.y) : null;
  return {
    ...move,
    sprint: axes.home.sprint || touchSprint,
    closeControl: axes.home.closeControl || touchClose,
    shootHeld: keyboardShot || touchShot,
    // Player One keeps the legacy assisted shot aim and touch controls.
    aimX: (keyboardShot || touchShot || edges.shootReleased) ? move.moveX * 0.8 : 0,
    ...edges,
    ...(awayMove ? { away: {
      ...awayMove,
      sprint: axes.away.sprint,
      closeControl: axes.away.closeControl,
      shootHeld: awayKeyboardShot,
      aimX: (awayKeyboardShot || awayEdges.shootReleased) ? awayMove.moveX * 0.8 : 0,
      ...awayEdges,
    } } : {}),
  };
}

function formatClock(seconds) {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

function possessionPercent(state) {
  const teams = state.stats.teams;
  const total = teams.home.possession + teams.away.possession;
  return total > 0 ? Math.round(teams.home.possession / total * 100) : 50;
}

function showFullTime() {
  const state = simulation.state;
  if (state.mode !== 'match' || state.phase !== 'finished' || activeModal || session.playback) return;
  const { home, away } = state.stats.teams;
  const possession = possessionPercent(state);
  setText($('fulltime-title'), state.score.home === state.score.away ? 'Berakhir imbang.' : `${teamName(state.score.home > state.score.away ? 'home' : 'away', state, true)} menang.`);
  setText($('fulltime-home-score'), state.score.home);
  setText($('fulltime-away-score'), state.score.away);
  setText($('fulltime-home-shots'), home.shots);
  setText($('fulltime-away-shots'), away.shots);
  setText($('fulltime-home-passes'), `${home.completedPasses} / ${home.passes}`);
  setText($('fulltime-away-passes'), `${away.completedPasses} / ${away.passes}`);
  setText($('fulltime-home-saves'), home.saves);
  setText($('fulltime-away-saves'), away.saves);
  setText($('fulltime-home-possession'), `${possession}%`);
  setText($('fulltime-away-possession'), `${100 - possession}%`);
  $('fulltime-replay').disabled = !session.lastClip;
  controls.toast.classList.remove('visible');
  openModal('fulltime');
}

function updateHUD(dt) {
  const state = simulation.state;
  const match = state.mode === 'match';
  const selected = state.players.find(p => p.id === state.controlledId) || state.players[0];
  if (match) {
    setText($('match-home-score'), state.score.home);
    setText($('match-away-score'), state.score.away);
    setText($('match-clock'), formatClock(state.match.remaining));
    setText($('match-phase-label'), ({ ready: 'KICKOFF', paused: 'JEDA', result: 'BOLA MATI', finished: 'SELESAI' })[state.phase] || '1 BABAK');
    setText($('match-home-shots'), state.stats.teams.home.shots);
    setText($('match-away-shots'), state.stats.teams.away.shots);
    const possession = possessionPercent(state);
    setText($('match-possession-value'), `${possession}% — ${100 - possession}%`);
    $('match-possession-fill').style.width = `${possession}%`;
    setText($('possession-label'), state.possessionTeam ? `${teamName(state.possessionTeam, state, true)} MENGUASAI BOLA` : 'BOLA BEBAS');
  } else {
    setText(controls.time, formatClock(Math.floor(state.elapsed)));
    setText(controls.goals, String(state.stats.goals).padStart(2, '0'));
    setText(controls.shots, state.stats.shots);
    setText(controls.passes, state.stats.completedPasses);
  }
  const ownerTeam = state.players.find(player => player.id === state.ball.owner)?.team;
  setText(controls.number, selected.number);
  setText(controls.name, selected.name);
  setText($('player-overall'), Number.isFinite(selected.profile?.overall) ? selected.profile.overall : '—');
  setText($('player-position'), selected.position || selected.profile?.primaryPosition || (selected.role === 'keeper' ? 'GK' : 'CF'));
  const motionRole = ({ stumble: 'JAGA KESEIMBANGAN', tackle: 'REBUT BOLA', brake: 'MENGEREM', cut: 'UBAH ARAH', receive: 'MENERIMA BOLA' })[selected.motion?.state];
  setText(controls.role, motionRole || (selected.closeControl ? 'KONTROL RAPAT' : selected.sprinting ? 'SPRINT' : state.ball.owner === selected.id ? 'PEMBAWA BOLA' : ownerTeam === 'home' ? 'BUKA RUANG' : ownerTeam === 'away' ? 'BERTAHAN' : 'KEJAR BOLA'));
  document.querySelector('.player-card').classList.toggle('recovering', selected.motion?.state === 'stumble');
  controls.touch.classList.toggle('hidden', state.phase === 'finished');
  controls.pause.classList.toggle('hidden', state.phase === 'finished');
  document.querySelector('.player-card').classList.toggle('close-control-active', !!selected.closeControl);
  const lastTouch = state.lastTouch;
  const showTouch = lastTouch && lastTouch.playerId === selected.id && state.elapsed - lastTouch.time < 2.4 && state.phase === 'playing';
  $('touch-feedback').classList.toggle('hidden', !showTouch);
  if (showTouch) {
    const heavy = lastTouch.quality === 'heavy';
    $('touch-feedback').classList.toggle('heavy', heavy);
    setText($('touch-quality'), heavy ? 'Sentuhan berat' : 'Sentuhan terkontrol');
    setText($('touch-advice'), heavy ? 'Kurangi sprint atau tahan E saat menerima.' : lastTouch.controlMode === 'close' ? 'Bola diredam. Pilih langkah berikutnya.' : 'Bola siap dimainkan.');
  }
  controls.stamina.style.transform = `scaleX(${selected.stamina})`;
  controls.stamina.style.background = selected.stamina < 0.25 ? '#efba69' : '#dcf777';
  controls.staminaTrack.setAttribute('aria-valuenow', Math.round(selected.stamina * 100));
  controls.charge.classList.toggle('visible', state.charge > 0.025 && state.phase === 'playing');
  controls.chargeFill.style.width = `${state.charge * 100}%`;
  controls.chargeFill.style.background = state.charge > 0.86 ? '#f0bc75' : '#dcf777';
  controls.chargeValue.textContent = `${Math.round(state.charge * 100)}%`;
  if (match && state.playerMode === 'local') {
    const p2 = state.players.find(player => player.id === state.awayControlledId);
    if (p2) {
      setText($('player-two-number'), p2.number);
      setText($('player-two-name'), p2.name);
      setText($('player-two-position'), p2.position);
      $('player-two-stamina-fill').style.transform = `scaleX(${p2.stamina})`;
      const shotCharge = Math.max(0, Math.min(1, state.awayCharge || 0));
      $('away-charge-fill').style.width = `${Math.round(shotCharge * 100)}%`;
      setText($('away-charge-percent'), `${Math.round(shotCharge * 100)}%`);
      $('away-charge-indicator').classList.toggle('charging', shotCharge > 0.025 && state.phase === 'playing');
    }
  }
  controls.result.classList.toggle('hidden', !state.result || state.phase === 'paused' || state.phase === 'finished');
  controls.result.classList.toggle('result-restart', match && state.result?.kind !== 'goal');
  if (state.result && state.phase !== 'finished') {
    setText(controls.resultType, match ? state.result.kind === 'goal' ? `GOL ${teamName(state.result.team, state, true)}` : 'RESTART PERTANDINGAN' : state.result.kind === 'goal' ? 'PENYELESAIAN SEMPURNA' : 'TERUS BERLATIH');
    setText(controls.resultTitle, state.result.title);
    const next = state.result.kind === 'goal' && preferences.autoReplay ? 'Replay dimulai sebentar lagi.' : match ? 'Permainan segera dilanjutkan.' : 'Latihan berikutnya segera dimulai.';
    setText(controls.resultSubtitle, `${state.result.subtitle} · ${next}`);
  }
  if (state.lastEvent.id !== lastEventId) {
    lastEventId = state.lastEvent.id;
    const silent = match ? ['touch', 'receive', 'reset', 'pass', 'shot'] : ['touch', 'reset'];
    if (!state.result && !silent.includes(state.lastEvent.type)) showToast(state.lastEvent.text);
  }
  if (performance.now() > toastDeadline) controls.toast.classList.remove('visible');
  $('replay-button').disabled = !session.lastClip;
  $('replay-button').title = session.lastClip ? 'Lihat replay gol terakhir (V)' : 'Replay tersedia setelah mencetak gol';
  hudElapsed += dt;
  if (hudElapsed >= 0.06 || dt === 0) {
    hudElapsed = 0;
    drawRadar(state);
  }
}

function drawRadar(state) {
  const w = 440, h = 268;
  const match = state.mode === 'match';
  const field = state.field || FIELD;
  const halfWidth = field.width / 2;
  const halfLength = field.length / 2;
  const minZ = match ? -halfLength - 2.8 : -55;
  const maxZ = match ? halfLength + 2.8 : 6;
  radar.clearRect(0, 0, w, h);
  const x = worldX => 18 + (worldX + halfWidth) / field.width * (w - 36);
  const y = worldZ => 15 + (worldZ - minZ) / (maxZ - minZ) * (h - 30);
  radar.fillStyle = '#78946e12';
  const farEnd = match ? halfLength : 0;
  radar.fillRect(x(-halfWidth), y(-halfLength), x(halfWidth) - x(-halfWidth), y(farEnd) - y(-halfLength));
  radar.strokeStyle = '#b5c9a85b';
  radar.lineWidth = 1.7;
  radar.strokeRect(x(-halfWidth), y(-halfLength), x(halfWidth) - x(-halfWidth), y(farEnd) - y(-halfLength));
  for (const side of match ? [-1, 1] : [-1]) {
    const goalZ = side * halfLength;
    const penaltyWidth = field.penaltyWidth || 40.32;
    const goalAreaWidth = field.goalAreaWidth || 18.32;
    radar.strokeStyle = '#b5c9a85b';
    radar.strokeRect(x(-penaltyWidth / 2), y(goalZ), x(penaltyWidth / 2) - x(-penaltyWidth / 2), y(goalZ - side * (field.penaltyDepth || 16.5)) - y(goalZ));
    radar.strokeRect(x(-goalAreaWidth / 2), y(goalZ), x(goalAreaWidth / 2) - x(-goalAreaWidth / 2), y(goalZ - side * (field.goalAreaDepth || 5.5)) - y(goalZ));
    radar.strokeStyle = '#e1ebd5aa';
    radar.strokeRect(x(-field.goalWidth / 2), y(goalZ), x(field.goalWidth / 2) - x(-field.goalWidth / 2), y(goalZ + side * 2) - y(goalZ));
  }
  radar.strokeStyle = '#b5c9a85b';
  radar.beginPath();
  if (match) { radar.moveTo(x(-halfWidth), y(0)); radar.lineTo(x(halfWidth), y(0)); }
  radar.stroke();
  radar.beginPath();
  const radius = field.centreCircleRadius || 9.15;
  radar.ellipse(x(0), y(0), radius / field.width * (w - 36), radius / (maxZ - minZ) * (h - 30), 0, match ? 0 : Math.PI, Math.PI * 2);
  radar.stroke();
  for (const player of state.players) {
    const px = x(Math.max(-halfWidth, Math.min(halfWidth, player.x)));
    const py = y(Math.max(minZ, Math.min(maxZ, player.z)));
    if (player.id === state.controlledId || (state.playerMode === 'local' && player.id === state.awayControlledId)) {
      radar.beginPath(); radar.arc(px, py, 10, 0, Math.PI * 2);
      radar.strokeStyle = player.id === state.awayControlledId ? '#ffe19c' : '#dcf777'; radar.lineWidth = 1.5; radar.stroke();
    }
    radar.beginPath(); radar.arc(px, py, player.role === 'keeper' ? 5.5 : 6, 0, Math.PI * 2);
    radar.fillStyle = player.id === state.awayControlledId ? '#ffe19c'
      : player.team === 'home' ? player.id === state.controlledId ? '#dcf777' : player.role === 'keeper' ? '#f1c270' : '#a4d7ee'
        : player.role === 'keeper' ? '#dcb0f3' : '#f5917c';
    radar.fill();
  }
  radar.beginPath(); radar.arc(x(Math.max(-halfWidth, Math.min(halfWidth, state.ball.x))), y(Math.max(minZ, Math.min(maxZ, state.ball.z))), 3.7, 0, Math.PI * 2);
  radar.fillStyle = '#fff'; radar.fill();
}

function onKeyDown(event) {
  if (activeModal) {
    if (event.code === 'Escape') { event.preventDefault(); if (activeModal === 'fulltime') showMenu(); else closeModal(); }
    if (activeModal === 'fulltime' && event.code === 'KeyR' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) { event.preventDefault(); restart(); }
    if (event.code === 'Tab') trapFocus(event);
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const focusedControl = event.target instanceof Element && event.target.closest('button,a,select,input,textarea,summary');
  const timelinePlaybackKey = !!session.playback && event.code === 'Space' && event.target instanceof Element && event.target.id === 'replay-timeline';
  if (focusedControl && (event.code === 'Enter' || event.code === 'Space') && !timelinePlaybackKey) return;
  if (event.target instanceof Element && event.target.closest('input,select,textarea') && event.code !== 'Escape' && !timelinePlaybackKey) return;
  if (actionCodes.has(event.code) && (started || event.code === 'Enter' || event.code === 'KeyH')) event.preventDefault();
  if (event.repeat) return;
  if (inspection) {
    if (event.code === 'Escape') { event.preventDefault(); closeInspection(); }
    else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') { event.preventDefault(); rotateInspection(event.code === 'ArrowLeft' ? -15 : 15); }
    else if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
      event.preventDefault();
      inspection.distance = Math.max(2.4, Math.min(7, inspection.distance + (event.code === 'ArrowUp' ? -0.25 : 0.25)));
      updateInspectionControls();
    } else if (event.code === 'KeyH') openModal('help');
    return;
  }
  if (session.playback) {
    if (event.code === 'Escape') exitReplay();
    else if (event.code === 'Space' || event.code === 'KeyK') toggleReplay();
    else if (event.code === 'KeyR') rewindReplay();
    else if (event.code === 'KeyC') setReplayAngle(REPLAY_ANGLES[(REPLAY_ANGLES.indexOf(replayAngle) + 1) % REPLAY_ANGLES.length]);
    else if (event.code === 'ArrowLeft') seekReplay(session.playback.time - 0.25);
    else if (event.code === 'ArrowRight') seekReplay(session.playback.time + 0.25);
    else if (event.code === 'KeyH') openModal('help');
    return;
  }
  if (event.code === 'KeyH') { openModal('help'); return; }
  if (!started) { if (event.code === 'Enter') startGame(); return; }
  if (event.code === 'Escape') { togglePause(); return; }
  if (event.code === 'KeyR') { restart(); return; }
  if (event.code === 'KeyC') { cycleCamera(); return; }
  if (event.code === 'KeyV') { openLastReplay(); return; }
  // Remember movement held during the result banner so the next attempt
  // responds without requiring the player to release and press again.
  if (movementCodes.has(event.code)) { pressed.add(event.code); return; }
  if (simulation.state.phase !== 'playing') return;
  pressed.add(event.code);
  if (event.code === 'KeyJ') edges.passPressed = true;
  if (event.code === 'KeyQ') edges.switchPressed = true;
  if (event.code === 'KeyF' && selectedMode === 'match') edges.tacklePressed = true;
  if (event.code === 'Space' || event.code === 'KeyK') keyboardShot = true;
  if (selectedMode === 'match' && matchPlayerMode === 'local') {
    if (event.code === 'KeyU') awayEdges.passPressed = true;
    if (event.code === 'KeyO') awayEdges.switchPressed = true;
    if (event.code === 'KeyP') awayEdges.tacklePressed = true;
    if (event.code === 'KeyI') awayKeyboardShot = true;
  }
}

function onKeyUp(event) {
  pressed.delete(event.code);
  if (event.code === 'Space' || event.code === 'KeyK') {
    const stillHeld = pressed.has('Space') || pressed.has('KeyK');
    if (keyboardShot && !stillHeld && simulation.state.phase === 'playing' && !activeModal) edges.shootReleased = true;
    keyboardShot = stillHeld;
  }
  if (event.code === 'KeyI') {
    if (awayKeyboardShot && selectedMode === 'match' && matchPlayerMode === 'local'
      && simulation.state.phase === 'playing' && !activeModal) awayEdges.shootReleased = true;
    awayKeyboardShot = false;
  }
}

function trapFocus(event) {
  const items = [...$(`${activeModal}-modal`).querySelectorAll('button,select,input,[tabindex="0"]')].filter(el => !el.disabled && !el.hidden);
  const first = items[0], last = items.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
}

function bindTouch() {
  const joystick = $('joystick');
  let pointer = null;
  const move = event => {
    if (event.pointerId !== pointer) return;
    const box = joystick.getBoundingClientRect();
    const dx = event.clientX - (box.left + box.width / 2);
    const dy = event.clientY - (box.top + box.height / 2);
    const radius = box.width * 0.32;
    const length = Math.max(radius, Math.hypot(dx, dy));
    touchMove.x = dx / length;
    touchMove.y = dy / length;
    $('joystick-stick').style.transform = `translate(${touchMove.x * radius}px,${touchMove.y * radius}px)`;
  };
  joystick.addEventListener('pointerdown', event => {
    if (activeModal || !started || pointer !== null) return;
    event.preventDefault();
    pointer = event.pointerId;
    joystick.setPointerCapture(pointer);
    move(event);
  });
  joystick.addEventListener('pointermove', move);
  const releaseJoystick = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    touchMove.x = touchMove.y = 0;
    $('joystick-stick').style.transform = '';
  };
  joystick.addEventListener('pointerup', releaseJoystick);
  joystick.addEventListener('pointercancel', releaseJoystick);
  joystick.addEventListener('lostpointercapture', releaseJoystick);
  $('touch-pass').addEventListener('pointerdown', event => { event.preventDefault(); if (!activeModal && simulation.state.phase === 'playing') edges.passPressed = true; });
  $('touch-switch').addEventListener('pointerdown', event => { event.preventDefault(); if (!activeModal && simulation.state.phase === 'playing') edges.switchPressed = true; });
  $('touch-tackle').addEventListener('pointerdown', event => { event.preventDefault(); if (!activeModal && selectedMode === 'match' && simulation.state.phase === 'playing') edges.tacklePressed = true; });
  $('touch-sprint').addEventListener('click', () => {
    touchSprint = !touchSprint;
    if (touchSprint) touchClose = false;
    updateTouchToggles();
  });
  $('touch-close').addEventListener('click', () => {
    touchClose = !touchClose;
    if (touchClose) touchSprint = false;
    updateTouchToggles();
  });
  $('touch-shoot').addEventListener('pointerdown', event => {
    event.preventDefault();
    if (activeModal || simulation.state.phase !== 'playing') return;
    touchShot = true;
    $('touch-shoot').setPointerCapture(event.pointerId);
  });
  const releaseShot = event => {
    if (touchShot && event.type !== 'pointercancel' && !activeModal) edges.shootReleased = true;
    touchShot = false;
  };
  $('touch-shoot').addEventListener('pointerup', releaseShot);
  $('touch-shoot').addEventListener('pointercancel', releaseShot);
  $('touch-shoot').addEventListener('lostpointercapture', () => { touchShot = false; });
}

function updateTouchToggles() {
  $('touch-sprint').classList.toggle('active', touchSprint);
  $('touch-close').classList.toggle('active', touchClose);
  $('touch-sprint').setAttribute('aria-pressed', String(touchSprint));
  $('touch-close').setAttribute('aria-pressed', String(touchClose));
}

$('start-button').addEventListener('click', startGame);
$('practice-api-refresh').addEventListener('click', loadPracticeFive);
$('squad-button').addEventListener('click', openSquad);
$('fc-nav-squad').addEventListener('click', openSquad);
$('fc-nav-settings').addEventListener('click', () => openModal('settings'));
$('fc-nav-preview').addEventListener('click', () => $('start-button').focus({ preventScroll: true }));
$('inspect-player-button').addEventListener('click', openInspection);
$('inspection-exit').addEventListener('click', () => closeInspection());
$('inspection-play').addEventListener('click', startGame);
$('inspection-left').addEventListener('click', () => rotateInspection(-30));
$('inspection-right').addEventListener('click', () => rotateInspection(30));
$('inspection-player').addEventListener('change', event => {
  if (!inspection || !simulation.state.players.some(player => player.id === event.target.value)) return;
  inspection.playerId = event.target.value;
  updateInspectionControls();
  view?.snapCamera();
});
$('inspection-orbit').addEventListener('input', event => {
  if (!inspection) return;
  inspection.orbit = Number(event.target.value) * Math.PI / 180;
  updateInspectionControls();
});
$('inspection-zoom').addEventListener('input', event => {
  if (!inspection) return;
  inspection.distance = 7 - Number(event.target.value) / 100 * 4.6;
  updateInspectionControls();
});
$('home-button').addEventListener('click', event => { event.preventDefault(); showMenu(); });
$('help-button').addEventListener('click', () => openModal('help'));
$('controls-help').addEventListener('click', () => openModal('help'));
$('settings-button').addEventListener('click', () => openModal('settings'));
$('pause-button').addEventListener('click', togglePause);
$('resume-button').addEventListener('click', () => closeModal());
$('pause-restart').addEventListener('click', restart);
$('restart-button').addEventListener('click', restart);
$('back-menu').addEventListener('click', showMenu);
$('fulltime-rematch').addEventListener('click', restart);
$('fulltime-menu').addEventListener('click', showMenu);
$('fulltime-replay').addEventListener('click', () => { closeModal(false); openLastReplay(); });
$('camera-button').addEventListener('click', cycleCamera);
$('replay-button').addEventListener('click', openLastReplay);
$('replay-exit').addEventListener('click', exitReplay);
$('replay-toggle').addEventListener('click', () => { toggleReplay(); $('game').focus({ preventScroll: true }); });
$('replay-rewind').addEventListener('click', rewindReplay);
$('replay-contact').addEventListener('click', inspectReplayContact);
$('replay-step').addEventListener('click', () => { if (session.playback) seekReplay(session.playback.time + 1 / 30); $('game').focus({ preventScroll: true }); });
$('replay-timeline').addEventListener('pointerdown', () => session.playback?.pause());
$('replay-timeline').addEventListener('input', event => seekReplay(Number(event.target.value)));
for (const button of document.querySelectorAll('[data-replay-angle]')) button.addEventListener('click', () => setReplayAngle(button.dataset.replayAngle));
for (const button of document.querySelectorAll('[data-replay-speed]')) button.addEventListener('click', () => {
  session.playback?.setSpeed(Number(button.dataset.replaySpeed));
  updateReplayHUD();
  $('game').focus({ preventScroll: true });
});
$('retry-button').addEventListener('click', () => window.location.reload());
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => closeModal());
for (const button of document.querySelectorAll('[data-scenario]')) button.addEventListener('click', () => chooseScenario(button.dataset.scenario));
for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => chooseMode(button.dataset.mode));
for (const button of document.querySelectorAll('[data-player-mode]')) button.addEventListener('click', () => choosePlayerMode(button.dataset.playerMode));
$('difficulty').value = preferences.difficulty;
$('guides').checked = preferences.guides;
$('auto-replay').checked = preferences.autoReplay;
setCamera(preferences.camera);
setLighting(preferences.lighting);
setQuality(preferences.quality);
setPerformanceVisible(preferences.showPerformance);
$('difficulty').addEventListener('change', event => { preferences.difficulty = event.target.value; simulation.setDifficulty(preferences.difficulty); savePreferences(); });
$('quality').addEventListener('change', event => setQuality(event.target.value));
$('inspection-quality').addEventListener('change', event => setQuality(event.target.value));
$('lighting-select').addEventListener('change', event => setLighting(event.target.value));
$('inspection-lighting').addEventListener('change', event => setLighting(event.target.value));
$('show-performance').addEventListener('change', event => setPerformanceVisible(event.target.checked));
$('export-diagnostics').addEventListener('click', () => {
  if (performanceEvidence.size === 0) return;
  const report = performanceEvidence.report(view?.diagnostics());
  report.generatedAt = new Date().toISOString();
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'hyperfootball-performance.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('camera-select').addEventListener('change', event => setCamera(event.target.value));
$('guides').addEventListener('change', event => { preferences.guides = event.target.checked; view?.setGuides(preferences.guides); savePreferences(); });
$('auto-replay').addEventListener('change', event => { preferences.autoReplay = event.target.checked; session.setAutoReplay(preferences.autoReplay); savePreferences(); });
$('fullscreen-button').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('app').requestFullscreen();
  } catch {
    if (started) showToast('Layar penuh tidak tersedia di browser ini.');
    else $('fullscreen-button').title = 'Layar penuh tidak tersedia di browser ini';
  } finally {
    if (started && !activeModal) $('game').focus({ preventScroll: true });
  }
});
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
// CSS layout changes need a canvas resize even if the browser window is fixed.
// A ResizeObserver on the game canvas avoids stale camera aspect and stretched
// pixels after responsive layout changes or full-screen transitions.
window.addEventListener('resize', () => view?.resize());
window.visualViewport?.addEventListener('resize', () => view?.resize());
if (typeof ResizeObserver === 'function') {
  const canvasObserver = new ResizeObserver(() => view?.resize());
  canvasObserver.observe($('game'));
}
window.addEventListener('blur', () => { clearInput(); if (session.playback) session.playback.pause(); else if (started && !activeModal && ['playing', 'result'].includes(simulation.state.phase)) openModal('pause'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearInput(); if (session.playback) session.playback.pause(); else if (started && !activeModal && ['playing', 'result'].includes(simulation.state.phase)) openModal('pause'); } });
$('game').addEventListener('webglcontextlost', event => {
  event.preventDefault();
  graphicsContextLost = true;
  clearInput();
  if (started && !activeModal) openModal('pause');
  controls.loading.classList.remove('done');
  controls.loading.classList.add('error');
  controls.loading.querySelector('h2').textContent = 'Koneksi grafis terhenti.';
  $('loading-message').textContent = 'Muat ulang lapangan untuk memulai kembali.';
  $('retry-button').classList.remove('hidden');
});
bindTouch();
syncModeUI();

try {
  view = createGameRenderer($('game'), $('player-labels'), simulation.state, preferences);
  controls.loading.classList.add('done');
  const frameClock = createFrameClock();
  function frame(now) {
    const running = shouldAdvanceSimulation({ started, modal: activeModal, playback: Boolean(session.playback), hidden: document.hidden, contextLost: graphicsContextLost });
    const { delta: dt, gapMs: frameGap } = frameClock.advance(now, running, fixedStep => {
      session.step(fixedStep, readInput());
      edges.passPressed = edges.switchPressed = edges.shootReleased = edges.tacklePressed = false;
      awayEdges.passPressed = awayEdges.switchPressed = awayEdges.shootReleased = awayEdges.tacklePressed = false;
    });
    if (!document.hidden && session.playback && !replayUIActive) enterReplayUI();
    // Team Management is an opaque, full-screen editor. A live Three.js
    // render behind it has no user-visible benefit and can starve mouse,
    // keyboard and Gamepad UI on devices with software or low-end WebGL.
    // The simulation is already paused while a modal is active; keep the
    // last rendered stadium frame and resume rendering on modal close.
    if (shouldRenderScene({ hidden: document.hidden, contextLost: graphicsContextLost, modal: activeModal })) {
      if (session.playback) {
        const renderState = activeModal ? session.playback.sample() : session.playback.advance(dt);
        view.update(renderState, dt, { replay: { angle: replayAngle, goalZ: session.lastClip?.metadata.goalZ, subjectId: session.lastClip?.metadata.contactPlayerId || session.lastClip?.metadata.scorerId } });
        updateReplayHUD();
      } else {
        view.update(simulation.state, dt, { menu: !started, inspection });
        if (started) { updateHUD(dt); showFullTime(); }
      }
    }
    updatePerformance(now, frameGap);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (practiceFive) void loadPracticeFive();
} catch (error) {
  console.error('Hyperfootball initialization failed:', error);
  controls.loading.classList.add('error');
  controls.loading.querySelector('h2').textContent = 'Lapangan 3D belum dapat dibuka.';
  $('loading-message').textContent = 'Coba browser yang mendukung WebGL 2 dan aktifkan akselerasi grafis. Muat ulang setelah mengubah pengaturan browser.';
  $('retry-button').classList.remove('hidden');
}
