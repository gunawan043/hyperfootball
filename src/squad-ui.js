import {
  LINEUP_SLOTS, createDemoCatalog, parseRosterImport, mergeCatalog,
  createDefaultLineup, validateLineup, createMatchSetup,
} from './roster.js';
import { formationBoard } from './formation-board.js';
import { gamepadEdges, nextManagementMenu } from './management-gamepad.js';
import { EDITOR_MODES, normalizeEditorMode, editableTeamSides, isEditableTeam } from './team-editor-mode.js';
import { PREVIEW_PHASES, describeTacticalPreview } from './tactical-preview.js';
import { clubFacets, discoverClubs, describeClubCategory } from './club-discovery.js';
import { resolveFormation, FORMATION_IDS, isFormation } from './formation-presets.js';
import { eligibleForPosition, editLineupPosition } from './formation-lineup.js';
import { normalizeInstructions, INSTRUCTION_SLOTS, ATTACK_INSTRUCTIONS, DEFENSE_INSTRUCTIONS } from './player-instructions.js';

const MAX_IMPORT_BYTES = 1024 * 1024;
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const SIDE_NAMES = { home: 'Tim kamu', away: 'Lawan' };
const SLOT_NAMES = { GK: 'Penjaga gawang', CB: 'Bek tengah', LM: 'Gelandang kiri', RM: 'Gelandang kanan', ST: 'Penyerang' };
const GROUP_NAMES = { goalkeeper: 'Kiper', defender: 'Bek', midfielder: 'Gelandang', attacker: 'Penyerang', unknown: 'Posisi belum tersedia' };
const REMOTE_LABELS = {
  loading: 'Memeriksa sumber skuad', ready: 'Sumber skuad tersedia', partial: 'Sebagian sumber tersedia',
  unconfigured: 'Sinkronisasi belum terhubung', unavailable: 'Sumber belum dapat dihubungi',
};
const copy = value => structuredClone(value);
const element = (tag, className, text) => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
};
const button = (text, className, action) => {
  const result = element('button', className, text);
  result.type = 'button';
  if (action) result.addEventListener('click', action);
  return result;
};
const rating = player => Number.isFinite(player?.profile?.overall) ? String(player.profile.overall) : '—';
const shirtNumber = player => Number.isInteger(player?.number) ? String(player.number).padStart(2, '0') : '—';
// Stable original portrait variation; no real footballer likeness is implied.
const look = id => {
  let hash = 9;
  for (const char of String(id || 'unknown')) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  return 'squad-look-' + ((hash >>> 0) % 5);
};
const teamOverall = (club, lineup) => {
  const values = Object.values(lineup || {}).map(id => club?.players.find(p => p.id === id)?.profile?.overall);
  return values.length === 5 && values.every(Number.isFinite)
    ? String(Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)) : '—';
};
const eligible = eligibleForPosition;
const dateLabel = value => {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};
const safeMessage = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 240) : fallback;

/**
 * Pre-match editing only. Catalog and selection are isolated drafts until
 * onApply receives a validated, compact match setup. Imports never enter HTML.
 */
export function createSquadUI({ container, onApply, onClose }) {
  if (!container) throw new TypeError('A squad container is required.');
  let catalog = null;
  let selection = null;
  let opened = false;
  let generation = 0;
  let requestNumber = 0;
  let controller = null;
  let requestTimer = null;
  let importing = false;
  let applying = false;
  let remote = { state: 'unconfigured', message: '' };
  let elements = {};
  const teamElements = new Map();
  const selectedSlots = { home: null, away: null };
  const pendingBench = { home: null, away: null };
  let activeSide = 'home';
  let activeMenu = 'lineup';
  let editorMode = EDITOR_MODES.SINGLE;
  let previewPhase = 'attack';
  let padFrame = null;
  let lastPadButtons = [];
  let padStatus = false;
  const clubQueries = { home: '', away: '' };
  const clubFilters = { home: {country:'',league:''}, away: {country:'',league:''} };

  function clubFor(side) {
    return catalog?.clubs?.find(club => club.id === selection?.[`${side}ClubId`]) || null;
  }

  function close() {
    opened = false;
    if (padFrame !== null) cancelAnimationFrame(padFrame);
    padFrame = null;
    lastPadButtons = [];
    generation++;
    requestNumber++;
    controller?.abort();
    controller = null;
    clearTimeout(requestTimer);
    requestTimer = null;
    importing = false;
    applying = false;
    selectedSlots.home = null;
    selectedSlots.away = null;
    pendingBench.home = null;
    pendingBench.away = null;
    activeSide = 'home';
    activeMenu = 'lineup';
    editorMode = EDITOR_MODES.SINGLE;
    previewPhase = 'attack';
    clubQueries.home = '';
    clubQueries.away = '';
    for (const side of ['home', 'away']) {
      clubFilters[side].country = '';
      clubFilters[side].league = '';
    }
  }

  function requestClose() {
    close();
    onClose?.();
  }

  function notify(kind, message) {
    if (!elements.message) return;
    elements.message.className = `squad-message ${kind || ''}${message ? '' : ' hidden'}`;
    elements.message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    elements.message.textContent = message || '';
  }

  function repairSelection(previous = {}) {
    const clubs = catalog?.clubs || [];
    const next = { ...previous };
    let repaired = 0;
    if (!clubs.some(club => club.id === next.homeClubId)) next.homeClubId = clubs[0]?.id || null;
    if (!clubs.some(club => club.id === next.awayClubId) || next.awayClubId === next.homeClubId) {
      next.awayClubId = clubs.find(club => club.id !== next.homeClubId)?.id || null;
    }
    for (const side of ['home', 'away']) {
      const club = clubs.find(item => item.id === next[`${side}ClubId`]);
      const old = previous[`${side}Lineup`] || {};
      const lineup = Object.fromEntries(LINEUP_SLOTS.map(slot => [slot, null]));
      const used = new Set();
      if (club) {
        for (const slot of LINEUP_SLOTS) {
          const player = club.players.find(item => item.id === old[slot]);
          if (player && eligible(player, slot) && !used.has(player.id)) {
            lineup[slot] = player.id;
            used.add(player.id);
          } else if (old[slot]) repaired++;
        }
        const defaults = createDefaultLineup(club);
        for (const slot of LINEUP_SLOTS) {
          if (lineup[slot]) continue;
          const candidate = club.players.find(item => item.id === defaults[slot] && eligible(item, slot) && !used.has(item.id))
            || club.players.find(item => eligible(item, slot) && !used.has(item.id));
          if (candidate) { lineup[slot] = candidate.id; used.add(candidate.id); }
        }
      }
      next[`${side}Lineup`] = lineup;
      if (next[side + 'CaptainId'] && !Object.values(lineup).includes(next[side + 'CaptainId']))
        next[side + 'CaptainId'] = null;
      if (!['balanced', 'defensive', 'attacking'].includes(next[side + 'Style']))
        next[side + 'Style'] = 'balanced';
      if (!isFormation(next[side + 'Formation'])) next[side + 'Formation'] = 'diamond';
      try { next[side + 'Instructions'] = normalizeInstructions(next[side + 'Instructions']); }
      catch { next[side + 'Instructions'] = {}; repaired++; }
      for (const key of ['CornerTakerId', 'KickinTakerId']) {
        const field = side + key;
        if (next[field] && !['CB', 'LM', 'RM', 'ST'].some(slot => lineup[slot] === next[field])) {
          next[field] = null;
          repaired++;
        }
      }
    }
    selection = next;
    return repaired;
  }

  function validation() {
    const problems = [];
    if (!catalog?.clubs?.length) problems.push('Belum ada klub yang tersedia. Impor data skuad untuk memulai.');
    if (!selection?.homeClubId || !selection?.awayClubId) problems.push('Pilih dua klub untuk pertandingan.');
    else if (selection.homeClubId === selection.awayClubId) problems.push('Pilih klub yang berbeda untuk kedua sisi.');
    for (const side of ['home', 'away']) {
      const club = clubFor(side);
      if (!club) continue;
      const result = validateLineup(club, selection[`${side}Lineup`]);
      if (!result.valid) problems.push(...result.errors.map(error => `${SIDE_NAMES[side]}: ${error}`));
    }
    return problems;
  }

  function updateValidation() {
    const problems = validation();
    elements.validation.replaceChildren(...problems.map(problem => element('p', '', problem)));
    elements.validation.classList.toggle('hidden', problems.length === 0);
    elements.apply.disabled = problems.length > 0 || importing || applying;
    elements.apply.textContent = applying ? 'Menerapkan susunan…' : 'Gunakan susunan';
    elements.summary.textContent = problems.length ? 'Lengkapi susunan sebelum melanjutkan.'
      : editorMode === EDITOR_MODES.SINGLE
        ? '1 pemain vs CPU · masing-masing tim memiliki 5 atlet.'
        : '2 editor terlihat · pertandingan masih 1 pemain vs CPU.';
    elements.export.disabled = !clubFor('home') || !clubFor('away') || importing || applying;
    elements.import.disabled = importing || applying;
    for (const side of ['home', 'away']) {
      const card = teamElements.get(side);
      for (const candidate of card?.reserves.querySelectorAll('.squad-candidate') || []) {
        candidate.disabled = importing || applying;
      }
    }
  }

  function updateRemote() {
    elements.remote.dataset.state = remote.state;
    elements.remoteTitle.textContent = REMOTE_LABELS[remote.state] || REMOTE_LABELS.unavailable;
    elements.remoteMessage.textContent = remote.message;
    elements.refresh.disabled = remote.state === 'loading' || importing || applying;
    elements.refresh.textContent = remote.state === 'loading' ? 'Memeriksa…' : 'Periksa sumber';
    elements.remote.setAttribute('aria-busy', String(remote.state === 'loading'));
  }

  function changeClub(side, id) {
    if (importing || applying) { renderTeam(side); return; }
    if (!catalog.clubs.some(club => club.id === id)) return;
    selectedSlots.home = null;
    selectedSlots.away = null;
    pendingBench.home = null;
    pendingBench.away = null;
    const other = side === 'home' ? 'away' : 'home';
    const oldId = selection[`${side}ClubId`];
    const oldLineup = selection[`${side}Lineup`];
    const oldCaptain = selection[side + 'CaptainId'] || null;
    const oldStyle = selection[side + 'Style'] || 'balanced';
    const oldFormation = selection[side + 'Formation'] || 'diamond';
    const oldInstructions = structuredClone(selection[side + 'Instructions'] || {});
    const oldCorner = selection[side + 'CornerTakerId'] || null;
    const oldKickin = selection[side + 'KickinTakerId'] || null;
    if (selection[`${other}ClubId`] === id && oldId !== id) {
      selection[`${side}ClubId`] = id;
      selection[`${side}Lineup`] = { ...selection[`${other}Lineup`] };
      selection[`${other}ClubId`] = oldId;
      selection[`${other}Lineup`] = { ...oldLineup };
      selection[side + 'CaptainId'] = selection[other + 'CaptainId'] || null;
      selection[other + 'CaptainId'] = oldCaptain;
      selection[side + 'Style'] = selection[other + 'Style'] || 'balanced';
      selection[other + 'Style'] = oldStyle;
      selection[side + 'Formation'] = selection[other + 'Formation'] || 'diamond';
      selection[other + 'Formation'] = oldFormation;
      selection[side + 'Instructions'] = structuredClone(selection[other + 'Instructions'] || {});
      selection[other + 'Instructions'] = oldInstructions;
      selection[side + 'CornerTakerId'] = selection[other + 'CornerTakerId'] || null;
      selection[other + 'CornerTakerId'] = oldCorner;
      selection[side + 'KickinTakerId'] = selection[other + 'KickinTakerId'] || null;
      selection[other + 'KickinTakerId'] = oldKickin;
      notify('info', 'Kedua tim bertukar sisi. Tim kamu bermain dengan warna biru.');
    } else {
      selection[`${side}ClubId`] = id;
      selection[`${side}Lineup`] = { ...createDefaultLineup(clubFor(side)) };
      selection[side + 'CaptainId'] = null;
      selection[side + 'Style'] = 'balanced';
      selection[side + 'Formation'] = 'diamond';
      selection[side + 'Instructions'] = {};
      selection[side + 'CornerTakerId'] = null;
      selection[side + 'KickinTakerId'] = null;
      notify('info', 'Susunan awal disiapkan. Kamu dapat mengganti pemain pada tiap posisi.');
    }
    renderTeams();
    if (side === 'away' && editorMode === EDITOR_MODES.SINGLE)
      elements.opponentSelect?.focus({ preventScroll: true });
    else teamElements.get(side)?.clubSelect.focus({ preventScroll: true });
  }


  function changePlayer(side, slot, playerId, origin = 'selector') {
    if (!opened || importing || applying) return;
    const club = clubFor(side);
    const result = editLineupPosition(club, selection[side + 'Lineup'], slot, playerId);
    if (!result.ok) {
      notify('error', 'Pemain tidak bisa ditempatkan pada posisi itu. Pilih pemain yang sesuai.');
      return;
    }
    if (result.action === 'unchanged') return;
    const player = club.players.find(item => item.id === playerId);
    const previous = club.players.find(item => item.id === result.displacedId);
    selection[side + 'Lineup'] = result.lineup;
    // Finish each on-field exchange; the next marker press starts a NEW choice
    // rather than accidentally swapping with the just-changed position.
    selectedSlots[side] = null;
    pendingBench[side] = null;
    for (const key of ['CaptainId', 'CornerTakerId', 'KickinTakerId']) {
      const field = side + key;
      if (selection[field] && !Object.values(result.lineup).includes(selection[field]))
        selection[field] = null;
    }
    renderTeam(side);
    if (activeMenu === 'roles' || activeMenu === 'players') renderMenu();
    updateValidation();
    if (result.action === 'swap') {
      notify('info', player.name + ' bertukar posisi dengan ' + previous.name + ' (' + result.fromSlot + ' ↔ ' + slot + ').');
    } else {
      notify('info', player.name + ' masuk sebagai ' + SLOT_NAMES[slot].toLowerCase()
        + (previous ? '. ' + previous.name + ' menjadi cadangan.' : '.'));
    }
    const card = teamElements.get(side);
    if (origin === 'candidate' || origin === 'field') card?.markers.get(slot)?.focus({ preventScroll: true });
    else card?.slots.get(slot)?.focus({ preventScroll: true });
  }

  function selectPosition(side, slot) {
    if (!opened || importing || applying || !LINEUP_SLOTS.includes(slot) || !clubFor(side)) return;
    const previous = selectedSlots[side];
    activeSide = side;
    if (pendingBench[side]) {
      // A bench player can be chosen before deciding which starter to replace.
      const incoming = pendingBench[side];
      const result = editLineupPosition(clubFor(side), selection[side + 'Lineup'], slot, incoming);
      if (result.ok) {
        selectedSlots[side] = slot;
        changePlayer(side, slot, incoming, 'candidate');
        return;
      }
      notify('error', 'Pemain cadangan tidak sesuai dengan posisi ' + slot + '. Pilih posisi lain.');
    } else if (previous && previous !== slot && previous !== 'GK' && slot !== 'GK') {
      // Starters are shown only on the pitch. Clicking two different outfield
      // markers swaps them without listing them again beside the field.
      const selectedId = selection[side + 'Lineup']?.[previous];
      if (selectedId && editLineupPosition(clubFor(side), selection[side + 'Lineup'], slot, selectedId).ok) {
        selectedSlots[side] = slot;
        changePlayer(side, slot, selectedId, 'field');
        return;
      }
    }
    selectedSlots[side] = slot;
    const card = teamElements.get(side);
    for (const [code, marker] of card.markers)
      marker.setAttribute('aria-pressed', String(code === slot));
    card.boardHint.textContent = 'Posisi ' + slot + ' dipilih. Pilih cadangan di kanan, atau pilih pemain inti lain di lapangan untuk bertukar.';
    renderCandidates(side, clubFor(side));
    for (const [key, shortcut] of elements.teamTabs || [])
      shortcut.setAttribute('aria-pressed', String(key === side));
    if (activeMenu === 'players') renderMenu();
  }

  function renderCandidates(side, club) {
    const card = teamElements.get(side);
    const panel = card.reserves;
    panel.replaceChildren();
    const slot = selectedSlots[side];
    const roleFor = code => resolveFormation(selection[side + 'Formation']).spots.find(p => p.slot === code)?.role || code;
    panel.setAttribute('aria-label', 'Pemain cadangan ' + SIDE_NAMES[side]);
    const heading = element('div', 'squad-candidates-heading');
    heading.append(element('strong', '', 'PEMAIN CADANGAN'));
    const guidance = element('p', 'squad-candidates-hint', pendingBench[side]
      ? 'Cadangan dipilih. Tentukan pemain yang akan diganti langsung di lapangan.'
      : slot
        ? 'Posisi ' + roleFor(slot) + ' dipilih. Pilih penggantinya. Pemain inti hanya ada di lapangan.'
        : 'Pilih cadangan di sini lalu pemain di lapangan. Untuk menukar dua pemain inti, pilih keduanya di lapangan.');
    panel.append(heading, guidance);
    if (!club) return;

    const lineup = selection[side + 'Lineup'];
    const selectedIds = new Set(Object.values(lineup || {}).filter(Boolean));
    const reserves = club.players.filter(player => !selectedIds.has(player.id));
    const group = element('div', 'squad-candidate-group');
    group.append(element('span', 'squad-candidate-label', 'BANGKU CADANGAN · ' + reserves.length));
    const list = element('div', 'squad-candidate-list');
    if (!reserves.length)
      list.append(element('p', 'squad-empty', 'Belum ada pemain cadangan untuk tim ini.'));
    for (const player of reserves) {
      const canEnter = !slot || eligibleForPosition(player, slot);
      const candidate = button('', 'squad-candidate', () => {
        if (!opened || importing || applying || !canEnter) return;
        if (slot) changePlayer(side, slot, player.id, 'candidate');
        else {
          pendingBench[side] = pendingBench[side] === player.id ? null : player.id;
          renderCandidates(side, club);
          notify('info', pendingBench[side]
            ? player.name + ' dipilih. Pilih pemain inti di lapangan untuk menggantikannya.'
            : 'Pemilihan cadangan dibatalkan.');
        }
      });
      candidate.disabled = importing || applying || !canEnter;
      candidate.setAttribute('aria-pressed', String(pendingBench[side] === player.id));
      candidate.dataset.playerId = player.id;
      candidate.dataset.kind = 'bench';
      const actionText = !canEnter ? 'POSISI BERBEDA' : slot ? 'MASUK' : 'PILIH';
      candidate.setAttribute('aria-label', player.name + ', nomor ' + shirtNumber(player)
        + ', ' + (player.primaryPosition || GROUP_NAMES[player.positionGroup] || '—')
        + ', OVR ' + rating(player) + '. ' + actionText + '.');
      const shirt = element('span', 'squad-candidate-number', shirtNumber(player));
      const identity = element('span', 'squad-candidate-identity');
      identity.append(element('strong', '', player.name),
        element('span', '', (player.primaryPosition || GROUP_NAMES[player.positionGroup] || '—')
          + ' · OVR ' + rating(player)));
      const face = element('span', 'squad-mini-face ' + look(player.id));
      face.setAttribute('aria-hidden', 'true');
      candidate.append(shirt, face, identity, element('span', 'squad-candidate-action', actionText));
      list.append(candidate);
    }
    group.append(list);
    panel.append(group);
  }

  // This view changes explanatory badges only. It never changes the
  // formation, AI instructions, player IDs, or snapshot used by the match.
  function updateBoardPreview(side) {
    const card = teamElements.get(side);
    for (const [slot, marker] of card?.markers || []) {
      const info = describeTacticalPreview(slot, selection?.[side + 'Instructions'], previewPhase);
      let badge = marker.querySelector('.squad-phase-instruction');
      if (info) {
        if (!badge) {
          badge = element('span', 'squad-phase-instruction');
          badge.setAttribute('aria-hidden', 'true');
          marker.append(badge);
        }
        badge.textContent = info.label;
        badge.dataset.tone = info.tone;
      } else badge?.remove();
      marker.dataset.previewPhase = previewPhase;
      marker.setAttribute('aria-label', marker.dataset.baseLabel
        + (info ? ' ' + info.detail : ' Tidak ada instruksi khusus untuk fase ini.'));
    }
  }

  function updatePhasePreview() {
    for (const side of ['home', 'away']) updateBoardPreview(side);
    for (const [phase, button] of elements.phaseButtons || []) {
      button.setAttribute('aria-pressed', String(phase === previewPhase));
    }
    if (elements.phaseNote) elements.phaseNote.textContent =
      previewPhase === 'attack'
        ? 'Fase menyerang: sorotan MAJU/JAGA hanya muncul jika slot mempunyai instruksi menyerang.'
        : 'Fase bertahan: sorotan TEKAN/JAGA hanya muncul jika slot mempunyai instruksi bertahan.';
  }

  function setPreviewPhase(phase) {
    if (!opened || !PREVIEW_PHASES.includes(phase)) return;
    previewPhase = phase;
    updatePhasePreview();
  }

  function renderBoard(side, club) {
    const card = teamElements.get(side);
    const board = card.board;
    board.replaceChildren();
    card.markers.clear();
    if (!club) return;
    const pitch = element('div', 'squad-pitch');
    pitch.setAttribute('role', 'group');
    pitch.setAttribute('aria-label', `Diagram formasi 5v5 ${SIDE_NAMES[side]} — arah menyerang ke atas`);
    const fieldLines = element('div', 'squad-pitch-lines');
    fieldLines.setAttribute('aria-hidden', 'true');
    pitch.append(fieldLines);
    const preset = resolveFormation(selection[side + 'Formation']);
    pitch.dataset.formation = preset.id;
    for (const spot of formationBoard(club, selection[`${side}Lineup`], preset.id)) {
      const activate = () => selectPosition(side, spot.slot);
      const marker = button('', 'squad-pitch-player', activate);
      // Native mousedown focus can scroll a nested modal between down and up.
      // Activate on pointerdown for mouse/touch; click handles Enter/Space.
      marker.addEventListener('pointerdown', event => {
        if (event.isPrimary && (event.button === 0 || event.pointerType === 'touch')) {
          event.preventDefault();
          activate();
        }
      });
      marker.setAttribute('aria-pressed', String(selectedSlots[side] === spot.slot));
      marker.setAttribute('aria-controls', 'squad-' + side + '-candidates');
      marker.style.setProperty('--pitch-x', `${spot.x}%`);
      marker.style.setProperty('--pitch-y', `${spot.y}%`);
      marker.dataset.slot = spot.slot;
      marker.dataset.positionFit = spot.outOfPosition ? 'adapted' : 'natural';
      marker.setAttribute('aria-label', `${spot.role} (${spot.slot}): ${spot.name}, nomor ${spot.number}, OVR ${spot.overall}${spot.outOfPosition ? ', posisi tidak alami' : ''}. Pilih untuk mengganti.`);
      marker.dataset.baseLabel = marker.getAttribute('aria-label');
      marker.title = `Ganti ${spot.slot} · ${spot.name}`;
      const avatar = element('span', 'squad-pitch-avatar');
      avatar.classList.add(look(spot.playerId));
      avatar.setAttribute('aria-hidden', 'true');
      avatar.append(element('span', 'squad-avatar-head'), element('span', 'squad-avatar-kit'));
      const shirt = element('span', 'squad-pitch-shirt', spot.number);
      const code = element('span', 'squad-pitch-position', spot.role);
      const name = element('span', 'squad-pitch-name', spot.name);
      const overall = element('span', 'squad-pitch-overall', spot.overall);
      marker.append(avatar, shirt, code, name, overall);
      if (spot.outOfPosition) {
        const caution = element('span', 'squad-position-caution', '!');
        caution.title = 'Peran berbeda dari posisi alami pemain';
        caution.setAttribute('aria-hidden', 'true');
        marker.append(caution);
      }
      if (selection[side + 'CaptainId'] === spot.playerId)
        marker.append(element('span', 'squad-captain-badge', 'C'));
      pitch.append(marker);
      card.markers.set(spot.slot, marker);
    }
    const note = element('p', 'squad-board-hint', selectedSlots[side]
      ? 'Pilih cadangan di kanan untuk mengganti, atau pemain lain di lapangan untuk menukar posisi.'
      : 'Pemain inti berada di lapangan. Daftar kanan hanya cadangan. Pilih dua pemain inti untuk menukar.');
    card.boardHint = note;
    const heading = element('div', 'squad-board-heading');
    heading.append(element('strong', '', 'FORMASI ' + preset.name), element('span', '', '5V5 · ' + preset.subtitle));
    board.append(heading, pitch, note);
    updateBoardPreview(side);
  }

  function renderTeam(side) {
    const card = teamElements.get(side);
    const club = clubFor(side);
    card.clubSelect.replaceChildren(...catalog.clubs.map(item => {
      const option = element('option', '', item.name);
      option.value = item.id;
      return option;
    }));
    card.clubSelect.value = club?.id || '';
    card.clubName.textContent = club?.shortName || club?.name || 'Pilih klub';
    card.crest.textContent = (club?.shortName || club?.name || 'H').split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();
    card.power.querySelector('strong').textContent = teamOverall(club, selection[side + 'Lineup']);
    card.slotList.replaceChildren();
    card.slots.clear();
    if (!club) {
      card.identity.textContent = 'Belum ada klub yang dipilih';
      card.source.textContent = 'Impor data untuk menambahkan skuad.';
      card.freshness.textContent = '';
      renderBoard(side, null);
      renderCandidates(side, null);
      return;
    }
    const fictional = club.identityKind === 'fictional';
    card.identity.textContent = `${club.players.length} pemain · ${fictional ? 'Tim prototipe' : 'Skuad impor'}`;
    card.source.textContent = `Sumber: ${club.source?.label || (fictional ? 'Kalibrasi prototipe' : 'Data impor')}`;
    const fetched = dateLabel(club.source?.retrievedAt);
    const sourceUpdated = dateLabel(club.source?.sourceUpdatedAt);
    card.freshness.textContent = fictional ? 'Pemain fiktif untuk pengujian permainan.'
      : sourceUpdated ? `Pembaruan sumber: ${sourceUpdated}${fetched ? ` · Diambil ${fetched}` : ''}`
        : `${fetched ? `Diambil ${fetched}. ` : ''}Tanggal pembaruan sumber belum tersedia.`;
    const lineup = selection[`${side}Lineup`];
    for (const slot of LINEUP_SLOTS) {
      const row = element('div', 'squad-slot');
      const label = element('label', 'squad-slot-label');
      const select = element('select', 'squad-select');
      const selectId = `squad-${side}-${slot.toLowerCase()}`;
      select.id = selectId;
      label.htmlFor = selectId;
      label.append(element('span', 'squad-slot-code', slot), element('span', '', SLOT_NAMES[slot]));
      select.setAttribute('aria-label', `${SLOT_NAMES[slot]} · ${SIDE_NAMES[side]}`);
      const placeholder = element('option', '', 'Pilih pemain');
      placeholder.value = '';
      placeholder.disabled = true;
      select.append(placeholder);
      const candidates = club.players.filter(player => eligible(player, slot));
      for (const player of candidates) {
        const currentSlot = LINEUP_SLOTS.find(other => other !== slot && lineup[other] === player.id);
        const option = element('option', '', `${shirtNumber(player)} · ${player.name} · ${rating(player)} OVR${currentSlot ? ` · ${currentSlot}` : ''}`);
        option.value = player.id;
        select.append(option);
      }
      select.value = lineup[slot] || '';
      select.disabled = candidates.length === 0;
      select.addEventListener('change', event => changePlayer(side, slot, event.target.value, 'selector'));
      row.append(label, select);
      card.slotList.append(row);
      card.slots.set(slot, select);
    }
    renderBoard(side, club);
    renderCandidates(side, club);
    const unrated = club.players.filter(player => !Number.isFinite(player.profile?.overall)).length;
    card.ratingNote.textContent = unrated ? `${unrated} pemain belum dinilai. Tanda — menunjukkan nilai yang belum tersedia; permainan memakai kemampuan dasar.` : 'OVR mengikuti profil pemain. Pilihan posisi di sini menentukan peran dalam susunan 5v5.';
  }


  const MENU_ITEMS = [
    ['clubs', 'KLUB'], ['lineup', 'SUSUNAN'], ['formation', 'FORMASI'],
    ['tactics', 'TAKTIK'], ['roles', 'PERAN'], ['players', 'PEMAIN'], ['data', 'DATA'],
  ];

  function setMenu(name) {
    if (!MENU_ITEMS.some(item => item[0] === name)) return;
    activeMenu = name;
    renderMenu();
    if (name === 'clubs') elements.menuContext?.querySelector('input')?.focus({ preventScroll: true });
  }

  // Poll only while Team Management is open. Inputs are edge-triggered, so
  // holding a shoulder or Cross cannot cause repeated substitutions.
  function pollManagementPad() {
    if (!opened) return;
    try {
      const pads = navigator.getGamepads?.() || [];
      const pad = Array.from(pads).find(item => item?.connected && item.mapping === 'standard');
      if (pad) {
        const { pressed, actions } = gamepadEdges(pad.buttons, lastPadButtons);
        lastPadButtons = pressed;
        if (!padStatus) {
          padStatus = true;
          elements.padHint?.classList.add('connected');
          if (elements.padHint) elements.padHint.textContent = 'CONTROLLER TERHUBUNG';
          elements.padShortcuts?.classList.add('visible');
        }
        for (const action of actions) {
          if (action === 'nextMenu' || action === 'previousMenu') {
            const next = nextManagementMenu(activeMenu, action === 'nextMenu' ? 1 : -1, MENU_ITEMS.map(item => item[0]));
            setMenu(next);
            elements.modeButtons?.get(next)?.focus({ preventScroll: true });
          } else if (action === 'back') {
            if (activeMenu !== 'lineup') setMenu('lineup');
            else requestClose();
          } else if (action === 'select') {
            const focused = container.contains(document.activeElement) ? document.activeElement : null;
            if (focused?.matches('button:not(:disabled)')) focused.click();
            else {
              setMenu('lineup');
              teamElements.get(activeSide)?.board?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
            }
          } else if (action === 'left' || action === 'right') {
            const side = editorMode === EDITOR_MODES.SINGLE
              ? 'home' : action === 'left' ? 'home' : 'away';
            showSide(side, false);
            teamElements.get(side)?.board?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
          } else if (action === 'up' || action === 'down') {
            const candidates = [...(teamElements.get(activeSide)?.board?.querySelectorAll('button:not(:disabled)') || []),
              ...(teamElements.get(activeSide)?.reserves?.querySelectorAll('button:not(:disabled)') || [])];
            if (candidates.length) {
              const current = candidates.indexOf(document.activeElement);
              const next = current < 0 ? 0 : (current + (action === 'down' ? 1 : -1) + candidates.length) % candidates.length;
              candidates[next].focus({ preventScroll: true });
            }
          }
          if (!opened) break;
        }
      } else {
        lastPadButtons = [];
        padStatus = false;
        elements.padHint?.classList.remove('connected');
        if (elements.padHint) elements.padHint.textContent = 'KEYBOARD / MOUSE';
        elements.padShortcuts?.classList.remove('visible');
      }
    } catch {
      // The browser may deny the Gamepad API; keyboard and pointer still work.
      lastPadButtons = [];
    }
    if (opened) padFrame = requestAnimationFrame(pollManagementPad);
  }

  function resetTeamLineup(side) {
    if (!opened || importing || applying) return;
    const club = clubFor(side);
    if (!club) return;
    selection[side + 'Lineup'] = { ...createDefaultLineup(club) };
    selectedSlots[side] = null;
    pendingBench[side] = null;
    selection[side + 'CaptainId'] = null;
    selection[side + 'CornerTakerId'] = null;
    selection[side + 'KickinTakerId'] = null;
    renderTeams();
    notify('info', 'Susunan awal ' + club.name + ' dikembalikan.');
  }

  function renderMenu() {
    const panel = elements.menuContext;
    if (!panel) return;
    for (const [id, action] of elements.modeButtons || []) {
      action.setAttribute('aria-pressed', String(id === activeMenu));
    }
    panel.replaceChildren();
    panel.hidden = activeMenu === 'lineup';
    if (panel.hidden) return;
    const heading = element('div', 'squad-context-heading');
    const titles = { clubs: 'PILIH KLUB', formation: 'PENGATURAN FORMASI',
      tactics: 'PENDEKATAN TIM', roles: 'PERAN PEMAIN', players: 'DETAIL PEMAIN', data: 'DATA & SUMBER' };
    heading.append(element('strong', '', titles[activeMenu] || 'TEAM MANAGEMENT'));
    const dismiss = button('TUTUP ×', 'squad-context-dismiss', () => setMenu('lineup'));
    heading.append(dismiss);
    panel.append(heading);

    if (activeMenu === 'clubs') {
      panel.append(element('p', 'squad-context-note',
        editorMode === EDITOR_MODES.SINGLE ? 'Atur klub pemain. Lawan CPU dipilih pada bilah di bawah, tanpa editor tim kedua.' : 'Pemain 1 dan Pemain 2 memilih klub secara mandiri. Katalog hanya memakai metadata yang benar-benar tersedia.'));
      const directories = element('div', 'squad-club-directories');
      for (const side of editableTeamSides(editorMode)) {
        const section = element('section', 'squad-directory-team');
        section.dataset.side = side;
        const title = element('div', 'squad-directory-title');
        title.append(element('strong', '', side === 'home' ? 'TIM KAMU' : 'LAWAN'),
          element('span', '', (clubFor(side)?.name || 'Belum dipilih').toUpperCase()));
        const search = element('input', 'squad-club-search');
        search.type = 'search';
        search.placeholder = 'Cari klub, negara atau liga…';
        search.setAttribute('aria-label', 'Cari klub untuk ' + SIDE_NAMES[side]);
        search.value = clubQueries[side];

        const filters = element('div', 'squad-club-filters');
        const countryPicker = element('select', 'squad-country-filter');
        countryPicker.dataset.side = side;
        countryPicker.setAttribute('aria-label', 'Saring negara untuk ' + SIDE_NAMES[side]);
        const leaguePicker = element('select', 'squad-league-filter');
        leaguePicker.dataset.side = side;
        leaguePicker.setAttribute('aria-label', 'Saring liga untuk ' + SIDE_NAMES[side]);
        const reset = button('HAPUS FILTER', 'squad-filter-reset', () => {
          clubQueries[side] = '';
          clubFilters[side].country = '';
          clubFilters[side].league = '';
          search.value = '';
          refresh();
        });
        const status = element('p', 'squad-club-result-count');
        status.setAttribute('role', 'status');
        const results = element('div', 'squad-club-directory');
        filters.append(countryPicker, leaguePicker, reset);

        const setOptions = (select, values, label, emptyLabel, current) => {
          select.replaceChildren();
          const all = element('option', '', values.length ? label : emptyLabel);
          all.value = '';
          select.append(all);
          for (const name of values) {
            const option = element('option', '', name);
            option.value = name;
            select.append(option);
          }
          select.value = values.includes(current) ? current : '';
          select.disabled = values.length === 0;
        };

        const refresh = () => {
          const state = clubFilters[side];
          const facets = clubFacets(catalog, {country:state.country});
          if (state.country && !facets.countries.includes(state.country)) state.country = '';
          const validLeagues = clubFacets(catalog, {country:state.country}).leagues;
          if (state.league && !validLeagues.includes(state.league)) state.league = '';
          setOptions(countryPicker, facets.countries, 'SEMUA NEGARA', 'NEGARA BELUM TERSEDIA', state.country);
          setOptions(leaguePicker, validLeagues, 'SEMUA LIGA', 'LIGA BELUM TERSEDIA', state.league);
          reset.disabled = !clubQueries[side] && !state.country && !state.league;
          const matches = discoverClubs(catalog, {
            query: clubQueries[side], country: state.country, league: state.league,
          });
          status.textContent = matches.length + ' dari ' + catalog.clubs.length + ' klub tersedia';
          results.replaceChildren();
          for (const club of matches) {
            const item = button('', 'squad-club-choice', () => changeClub(side, club.id));
            item.dataset.clubId = club.id;
            item.setAttribute('aria-pressed', String(selection[side + 'ClubId'] === club.id));
            item.setAttribute('aria-label', 'Pilih ' + club.name + ' untuk ' + SIDE_NAMES[side]);
            const crest = element('span', 'squad-directory-crest',
              (club.shortName || club.name).split(/\s+/).map(word => word[0]).join('').slice(0,2).toUpperCase());
            crest.setAttribute('aria-hidden','true');
            const info = element('span', 'squad-directory-club');
            info.append(element('strong', '', club.name),
              element('span', '', describeClubCategory(club)),
              element('span', 'squad-directory-source', club.source?.label || 'Sumber belum diketahui'));
            const badge = element('span', 'squad-directory-badge',
              club.identityKind === 'fictional' ? 'DEMO' : 'SKUAD');
            item.append(crest, info, badge);
            results.append(item);
          }
          if (!matches.length) results.append(element('p', 'squad-context-note',
            'Tidak ada klub yang sesuai. Ubah filter atau hapus pencarian.'));
        };
        search.addEventListener('input', () => {clubQueries[side] = search.value;refresh();});
        countryPicker.addEventListener('change', () => {
          clubFilters[side].country = countryPicker.value;
          clubFilters[side].league = '';
          refresh();
        });
        leaguePicker.addEventListener('change', () => {
          clubFilters[side].league = leaguePicker.value;
          refresh();
        });
        section.append(title, search, filters, status, results);
        directories.append(section);
        refresh();
      }
      panel.append(directories);
      return;
    }

    if (activeMenu === 'formation') {
      panel.append(element('p', 'squad-context-note',
        'Tiga formasi 5v5 yang dapat dimainkan. Hanya tim yang tampil sebagai editor dapat diatur; bentuk tim lawan CPU tetap disimpan terpisah.'));
      const choices = element('div', 'squad-formation-grid');
      for (const side of editableTeamSides(editorMode)) {
        const club = clubFor(side);
        const group = element('section', 'squad-formation-team');
        group.append(element('strong', '', (club?.name || SIDE_NAMES[side]).toUpperCase()));
        const options = element('div', 'squad-formation-options');
        for (const id of FORMATION_IDS) {
          const shape = resolveFormation(id);
          const pick = button('', 'squad-formation-preset', () => {
            if (!opened || importing || applying) return;
            selection[side + 'Formation'] = id;
            renderBoard(side, clubFor(side));
            renderMenu();
            notify('info', (club?.name || SIDE_NAMES[side]) + ': formasi ' + shape.name + ' diterapkan.');
          });
          pick.dataset.side = side;
          pick.dataset.formation = id;
          pick.setAttribute('aria-pressed', String((selection[side + 'Formation'] || 'diamond') === id));
          const miniature = element('span', 'squad-mini-pitch');
          miniature.setAttribute('aria-hidden', 'true');
          for (const spot of shape.spots.filter(spot => spot.slot !== 'GK')) {
            const dot = element('span', 'squad-mini-dot');
            dot.style.left = spot.x + '%';
            dot.style.top = spot.y + '%';
            miniature.append(dot);
          }
          pick.append(miniature, element('strong', '', shape.name),
            element('span', '', shape.subtitle));
          options.append(pick);
        }
        group.append(options,
          button('RESET STARTING FIVE', 'squad-context-action', () => resetTeamLineup(side)));
        choices.append(group);
      }
      panel.append(choices, element('p', 'squad-context-note',
        'Formasi 11v11 seperti 4-2-2-2 akan tersedia setelah mesin pertandingan 11v11 siap.')); 
      return;
    }

    if (activeMenu === 'tactics') {
      panel.append(element('p', 'squad-context-note',
        'Pendekatan tim memengaruhi pergerakan umum. Instruksi per posisi berlaku bagi pemain yang menempati posisi tersebut, termasuk setelah pergantian. Kiper diatur AI penjaga gawang.'));
      const controls = element('div', 'squad-context-sides');
      const options = [['defensive', 'BERTAHAN'], ['balanced', 'SEIMBANG'], ['attacking', 'MENYERANG']];
      const attackLabels = { balanced: 'Seimbang', forward: 'Naik menyerang', hold: 'Tetap di belakang' };
      const defenseLabels = { balanced: 'Seimbang', press: 'Tekan bola', hold: 'Jaga posisi' };
      for (const side of editableTeamSides(editorMode)) {
        const group = element('section', 'squad-tactic-team');
        group.append(element('strong', '', (clubFor(side)?.name || SIDE_NAMES[side]).toUpperCase()));
        const buttons = element('div', 'squad-tactic-options');
        for (const [value, label] of options) {
          const item = button(label, 'squad-tactic-option', () => {
            if (!opened || importing || applying) return;
            selection[side + 'Style'] = value;
            renderMenu();
            notify('info', 'Pendekatan ' + (clubFor(side)?.name || side) + ': ' + label.toLowerCase() + '.');
          });
          item.setAttribute('aria-pressed', String((selection[side + 'Style'] || 'balanced') === value));
          item.dataset.side = side;
          item.dataset.style = value;
          buttons.append(item);
        }
        group.append(buttons);
        group.append(element('span', 'squad-tactical-caption', 'INSTRUKSI PER POSISI'));
        const rows = element('div', 'squad-instruction-grid');
        for (const slot of INSTRUCTION_SLOTS) {
          const player = clubFor(side)?.players.find(item => item.id === selection[side + 'Lineup']?.[slot]);
          const row = element('div', 'squad-instruction-row');
          row.append(element('span', 'squad-instruction-player', slot + ' · ' + (player?.name || '—')));
          for (const [phase, values, labels] of [
            ['attack', ATTACK_INSTRUCTIONS, attackLabels],
            ['defense', DEFENSE_INSTRUCTIONS, defenseLabels],
          ]) {
            const control = element('select', 'squad-instruction-select');
            control.dataset.side = side;
            control.dataset.slot = slot;
            control.dataset.phase = phase;
            control.setAttribute('aria-label', (phase === 'attack' ? 'Menyerang' : 'Bertahan')
              + ' ' + slot + ' ' + SIDE_NAMES[side]);
            for (const value of values) {
              const option = element('option', '', (phase === 'attack' ? 'SERANG · ' : 'BERTAHAN · ') + labels[value]);
              option.value = value;
              control.append(option);
            }
            control.value = selection[side + 'Instructions']?.[slot]?.[phase] || 'balanced';
            control.disabled = importing || applying;
            control.addEventListener('change', () => {
              if (!opened || importing || applying) return;
              const instructions = structuredClone(selection[side + 'Instructions'] || {});
              const rule = { attack: instructions[slot]?.attack || 'balanced',
                defense: instructions[slot]?.defense || 'balanced' };
              rule[phase] = control.value;
              if (rule.attack === 'balanced' && rule.defense === 'balanced') delete instructions[slot];
              else instructions[slot] = rule;
              selection[side + 'Instructions'] = normalizeInstructions(instructions);
              updatePhasePreview();
              notify('info', 'Instruksi posisi ' + slot + ' diperbarui dan akan berlaku setelah susunan diterapkan.');
            });
            row.append(control);
          }
          rows.append(row);
        }
        group.append(rows);
        controls.append(group);
      }
      panel.append(controls);
      return;
    }

    if (activeMenu === 'roles') {
      panel.append(element('p', 'squad-context-note',
        'Tentukan kapten dan eksekutor bola mati untuk tim yang sedang diatur. Pilihan ini dipakai saat pertandingan berlangsung.'));
      const controls = element('div', 'squad-context-sides');
      for (const side of editableTeamSides(editorMode)) {
        const club = clubFor(side);
        const group = element('section', 'squad-role-team');
        group.append(element('strong', '', (club?.name || SIDE_NAMES[side]).toUpperCase()));
        group.append(element('span', 'squad-tactical-caption', 'KAPTEN'));
        for (const slot of LINEUP_SLOTS) {
          const player = club?.players.find(item => item.id === selection[side + 'Lineup']?.[slot]);
          if (!player) continue;
          const item = button(slot + ' · ' + player.name, 'squad-role-option', () => {
            if (!opened || importing || applying) return;
            selection[side + 'CaptainId'] = player.id;
            renderTeam(side);
            renderMenu();
            notify('info', player.name + ' dipilih sebagai kapten ' + club.name + '.');
          });
          item.setAttribute('aria-pressed', String(selection[side + 'CaptainId'] === player.id));
          group.append(item);
        }
        const setPieces = element('div', 'squad-setpiece-roles');
        for (const [key, label] of [
          ['CornerTakerId', 'SEPAK POJOK'], ['KickinTakerId', 'TENDANGAN KE DALAM'],
        ]) {
          const field = element('label', 'squad-setpiece-field');
          const title = element('span', '', label);
          const chooser = element('select', 'squad-setpiece-select');
          chooser.dataset.side = side;
          chooser.dataset.kind = key;
          chooser.setAttribute('aria-label', label + ' ' + SIDE_NAMES[side]);
          const automatic = element('option', '', 'OTOMATIS · TERDEKAT');
          automatic.value = '';
          chooser.append(automatic);
          for (const slot of INSTRUCTION_SLOTS) {
            const player = club?.players.find(item => item.id === selection[side + 'Lineup']?.[slot]);
            if (!player) continue;
            const option = element('option', '', slot + ' · ' + player.name);
            option.value = player.id;
            chooser.append(option);
          }
          chooser.value = selection[side + key] || '';
          chooser.disabled = importing || applying;
          chooser.addEventListener('change', () => {
            if (!opened || importing || applying) return;
            selection[side + key] = chooser.value || null;
            notify('info', label + ': ' + (chooser.selectedOptions[0]?.textContent || 'otomatis') + '.');
          });
          field.append(title, chooser);
          setPieces.append(field);
        }
        group.append(setPieces);
        controls.append(group);
      }
      panel.append(controls);
      return;
    }

    if (activeMenu === 'players') {
      const controls = element('div', 'squad-context-sides');
      for (const side of editableTeamSides(editorMode)) {
        const club = clubFor(side);
        const slot = selectedSlots[side] || 'ST';
        const playerId = selection[side + 'Lineup']?.[slot];
        const player = club?.players.find(item => item.id === playerId);
        const group = element('div', 'squad-profile-team');
        group.append(element('strong', '', (club?.name || SIDE_NAMES[side]).toUpperCase()));
        const chooser = element('div', 'squad-profile-slots');
        for (const code of LINEUP_SLOTS) {
          const item = button(code, 'squad-profile-slot', () => {
            selectedSlots[side] = code;
            renderBoard(side, club);
            renderCandidates(side, club);
            renderMenu();
          });
          item.setAttribute('aria-pressed', String(code === slot));
          chooser.append(item);
        }
        group.append(chooser);
        if (player) {
          group.append(element('h3', 'squad-profile-name', player.name),
            element('p', 'squad-context-note', 'Nomor ' + shirtNumber(player)
              + ' · ' + (player.primaryPosition || slot) + ' · OVR ' + rating(player)));
          const attributes = Object.entries(player.profile?.attributes || {})
            .filter(([,value]) => Number.isFinite(value)).slice(0, 8);
          const stats = element('div', 'squad-profile-attributes');
          for (const [key, value] of attributes) {
            const row = element('div', 'squad-profile-attribute');
            row.append(element('span', '', key.replace(/([A-Z])/g, ' $1').toUpperCase()),
              element('strong', '', String(value)));
            stats.append(row);
          }
          group.append(stats);
        }
        controls.append(group);
      }
      panel.append(controls);
      return;
    }

    if (activeMenu === 'data') {
      panel.append(element('p', 'squad-context-note',
        'Data klub diperoleh dari katalog demo atau impor/API-Football. OVR tanpa penilaian ditandai —; tidak ada rating resmi EA Sports/PES yang dikarang.'));
      const details = elements.utilities;
      if (details) details.open = true;
      const action = button('BUKA SUMBER, IMPOR & EKSPOR', 'squad-context-action', () => {
        details?.scrollIntoView({ block: 'nearest' });
        details.open = true;
      });
      panel.append(action);
    }
  }

  // Both teams remain visible together. The quick navigation only identifies
  // which team's menus to operate on, never hides the other formation.

  // Previewing a second HUMAN workspace never activates two-human gameplay.
  // The match continues to run with a single human and an AI opponent.
  function setEditorMode(nextMode) {
    if (!opened) return;
    editorMode = normalizeEditorMode(nextMode);
    if (editorMode === EDITOR_MODES.SINGLE) {
      activeSide = 'home';
      selectedSlots.away = null;
      pendingBench.away = null;
    }
    container.dataset.editorMode = editorMode;
    elements.columns.dataset.editorMode = editorMode;
    for (const [mode, action] of elements.editorModeButtons) {
      action.setAttribute('aria-pressed', String(mode === editorMode));
    }
    elements.opponentBar.hidden = editorMode !== EDITOR_MODES.SINGLE;
    elements.sideShortcut.hidden = editorMode === EDITOR_MODES.SINGLE;
    elements.previewWarning.hidden = editorMode === EDITOR_MODES.SINGLE;
    renderTeams();
  }

  function renderOpponentSelector() {
    if (!elements.opponentSelect) return;
    const picker = elements.opponentSelect;
    const currentHome = selection?.homeClubId;
    const options = (catalog?.clubs || [])
      .filter(club => club.id !== currentHome)
      .map(club => {
        const option = element('option', '', club.name);
        option.value = club.id;
        return option;
      });
    picker.replaceChildren(...options);
    picker.value = selection?.awayClubId || '';
    picker.disabled = importing || applying || !options.length;
    const club = clubFor('away');
    elements.opponentName.textContent = club
      ? club.name + ' · dikendalikan komputer'
      : 'Pilih tim lawan CPU';
  }

  function showSide(side, focus = false) {
    if (!teamElements.has(side) || !isEditableTeam(side, editorMode)) return;
    activeSide = side;
    for (const key of ['home', 'away']) {
      const card = teamElements.get(key);
      const visible = isEditableTeam(key, editorMode);
      card.card.hidden = !visible;
      card.card.setAttribute('aria-hidden', String(!visible));
      card.card.classList.toggle('squad-focused-team', visible && key === side);
      const shortcut = elements.teamTabs?.get(key);
      if (shortcut) {
        shortcut.hidden = !visible;
        const club = clubFor(key);
        shortcut.textContent = (editorMode === EDITOR_MODES.SINGLE
          ? 'TIM KAMU' : key === 'home' ? 'PEMAIN 1' : 'PEMAIN 2')
          + (club ? ' · ' + (club.shortName || club.name) : '');
        shortcut.setAttribute('aria-pressed', String(visible && key === side));
        shortcut.tabIndex = visible ? 0 : -1;
      }
    }
    if (focus) {
      const card = teamElements.get(side).card;
      card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      elements.teamTabs?.get(side)?.focus({ preventScroll: true });
    }
    renderMenu?.();
  }

  function renderTeams() {
    // Both match teams retain their own validated state, even while only
    // the human-controlled editor is visible in Single Player.
    for (const side of ['home', 'away']) renderTeam(side);
    renderOpponentSelector();
    showSide(isEditableTeam(activeSide, editorMode) ? activeSide : 'home');
    updateValidation();
  }

  async function refreshSource() {
    if (!opened) return;
    controller?.abort();
    clearTimeout(requestTimer);
    const currentGeneration = generation;
    const currentRequest = ++requestNumber;
    const requestController = new AbortController();
    controller = requestController;
    let timedOut = false;
    requestTimer = setTimeout(() => { timedOut = true; requestController.abort(); }, 22000);
    remote = { state: 'loading', message: 'Skuad yang sedang kamu susun tetap tersedia.' };
    updateRemote();
    try {
      const response = await fetch('/api/squads', { signal: requestController.signal, headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!response.ok) throw new Error('source-unavailable');
      const advertisedSize = Number(response.headers.get('Content-Length'));
      if (Number.isFinite(advertisedSize) && advertisedSize > MAX_SOURCE_BYTES) throw new Error('source-too-large');
      const raw = await response.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_SOURCE_BYTES) throw new Error('source-too-large');
      const data = JSON.parse(raw);
      if (!opened || generation !== currentGeneration || currentRequest !== requestNumber) return;
      const state = ['ready', 'partial', 'unconfigured', 'unavailable'].includes(data.status) ? data.status : 'unavailable';
      if (state === 'ready' || state === 'partial') {
        if (!data.catalog) throw new Error('source-invalid');
        // Server snapshots contain expanded profiles, so their transport bound
        // differs from a file upload. mergeCatalog still validates the complete
        // schema, identities, profile data, and club/player limits atomically.
        catalog = mergeCatalog(catalog, data.catalog);
        const repaired = repairSelection(selection);
        renderTeams();
        if (repaired) notify('info', 'Susunan disesuaikan karena ada pemain yang tidak lagi tersedia di skuad. Periksa pemain inti sebelum menerapkan.');
      }
      remote = {
        state,
        message: safeMessage(data.message, state === 'unconfigured'
          ? 'Gunakan skuad prototipe atau impor data. Klub asli tersedia setelah sumber data dihubungkan.'
          : state === 'ready' ? 'Daftar klub sudah tersedia. Perubahan digunakan setelah kamu menerapkan susunan.'
            : 'Skuad lokal tetap dapat digunakan. Kamu bisa memeriksa sumber lagi nanti.'),
      };
    } catch (error) {
      if (!opened || generation !== currentGeneration || currentRequest !== requestNumber) return;
      if (requestController.signal.aborted && !timedOut) return;
      remote = {
        state: 'unavailable',
        message: timedOut ? 'Sumber belum merespons. Susunan dan skuad lokal tetap tersedia.'
          : error?.message === 'source-too-large' ? 'Data sumber melebihi batas 2 MB. Susunanmu tetap tersedia; sumber belum diterapkan.'
            : 'Data sumber belum dapat dimuat. Susunan dan skuad lokal tetap tersedia.',
      };
    } finally {
      if (currentRequest === requestNumber && currentGeneration === generation) {
        clearTimeout(requestTimer);
        requestTimer = null;
        controller = null;
        if (opened) updateRemote();
      }
    }
  }

  async function importFile(file) {
    if (!file || !opened || importing) return;
    if (file.size > MAX_IMPORT_BYTES) { notify('error', 'Ukuran file melebihi 1 MB. Impor file skuad yang lebih kecil.'); return; }
    const currentGeneration = generation;
    importing = true;
    elements.import.textContent = 'Membaca file…';
    updateValidation();
    updateRemote();
    try {
      const text = await file.text();
      if (!opened || generation !== currentGeneration) return;
      if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) throw new Error('Ukuran file melebihi 1 MB.');
      const incoming = parseRosterImport(text);
      const nextCatalog = mergeCatalog(catalog, incoming);
      catalog = nextCatalog;
      const repaired = repairSelection(selection);
      renderTeams();
      notify('success', `${incoming.clubs.length} klub berhasil diimpor. Pilih klub pada Tim kamu atau Lawan.${repaired ? ' Susunan yang kehilangan pemain sudah disesuaikan.' : ''} Data diterapkan setelah kamu memilih Gunakan susunan.`);
    } catch (error) {
      if (opened && generation === currentGeneration) notify('error', safeMessage(error?.message, 'File belum dapat dibaca sebagai data skuad. Periksa format JSON dan coba lagi.'));
    } finally {
      if (opened && generation === currentGeneration) {
        importing = false;
        elements.import.textContent = 'Impor skuad';
        updateValidation();
        updateRemote();
      }
    }
  }

  function exportSelected() {
    if (!opened || !clubFor('home') || !clubFor('away')) return;
    const selected = [...new Map(['home', 'away'].map(side => [clubFor(side).id, clubFor(side)])).values()];
    const exported = { ...catalog, clubs: selected };
    const text = JSON.stringify(exported, null, 2);
    if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) {
      notify('error', 'Data kedua tim melebihi batas 1 MB untuk impor. Kurangi jumlah pemain sebelum mengekspor.');
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = element('a', 'hidden');
    link.href = url;
    link.download = 'hyperfootball-skuad.json';
    container.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('success', 'Data kedua tim disiapkan sebagai hyperfootball-skuad.json. File ini dapat diimpor kembali.');
  }

  async function applySelection() {
    if (!opened || importing || applying || validation().length) return;
    const currentGeneration = generation;
    try {
      const setup = createMatchSetup(catalog, selection);
      applying = true;
      updateValidation();
      const accepted = await onApply?.({ catalog: copy(catalog), selection: copy(selection), setup });
      if (accepted === false) {
        if (opened && generation === currentGeneration) notify('error', 'Susunan belum dapat diterapkan. Periksa pilihan tim lalu coba lagi.');
      } else if (opened && generation === currentGeneration) close();
    } catch (error) {
      if (opened && generation === currentGeneration) notify('error', safeMessage(error?.message, 'Susunan belum dapat diterapkan. Periksa kembali lima pemain inti.'));
    } finally {
      if (opened && generation === currentGeneration) { applying = false; updateValidation(); }
    }
  }

  // Keyboard remains the primary PC input: arrow keys move focus without
  // changing the lineup. Enter/Space activates the focused player normally.
  // All field-to-field swaps still happen ONLY between pitch markers.
  function movePlayerFocus(target, key) {
    const team = target.closest?.('.squad-team');
    const pitch = target.matches?.('.squad-pitch-player');
    const bench = target.matches?.('.squad-candidate');
    if (!team || (!pitch && !bench)) return false;
    const peers = [...team.querySelectorAll(pitch
      ? '.squad-pitch-player:not(:disabled)' : '.squad-candidate:not(:disabled)')];
    const index = peers.indexOf(target);
    if (index < 0) return false;
    let next = null;
    if (key === 'arrowup' || key === 'arrowdown') {
      next = peers[(index + (key === 'arrowdown' ? 1 : -1) + peers.length) % peers.length];
    } else if (key === 'arrowright' && pitch) {
      next = team.querySelector('.squad-candidate:not(:disabled)');
    } else if (key === 'arrowleft' && bench) {
      next = team.querySelector('.squad-pitch-player[aria-pressed="true"]')
        || team.querySelector('.squad-pitch-player:not(:disabled)');
    }
    if (!next) return false;
    next.focus({ preventScroll: true });
    return true;
  }

  function build() {
    teamElements.clear();
    const header = element('header', 'squad-header');
    const titleBar = element('div', 'squad-title-bar');
    const brand = element('div', 'squad-brand-mark', 'HF');
    brand.setAttribute('aria-label', 'Hyperfootball');
    const heading = element('div', 'squad-title-copy');
    heading.append(element('span', 'squad-eyebrow', 'HYPERFOOTBALL / MATCHDAY'));
    const title = element('h2', '', 'TEAM MANAGEMENT');
    title.id = 'squad-title';
    heading.append(title);
    const dismiss = button('KEMBALI  ✕', 'squad-close', requestClose);
    dismiss.setAttribute('aria-label', 'Kembali dari manajemen tim');
    titleBar.append(brand, heading, dismiss);
    const nav = element('div', 'squad-navigation');
    const label = element('span', 'squad-nav-label', 'SQUAD');
    const tabs = element('div', 'squad-team-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Navigasi editor untuk pemain manusia yang dipilih');
    const teamTabs = new Map();
    for (const side of ['home', 'away']) {
      const tab = button(side === 'home' ? 'TIM KAMU' : 'LAWAN', 'squad-team-tab', () => showSide(side, true));
      tab.id = 'squad-team-tab-' + side;
      tab.dataset.side = side;
      tab.setAttribute('aria-controls', 'squad-team-panel-' + side);
      tab.setAttribute('aria-pressed', 'false');
      tabs.append(tab);
      teamTabs.set(side, tab);
    }
    tabs.addEventListener('keydown', event => {
      if (editorMode !== EDITOR_MODES.LOCAL_PREVIEW
        || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      showSide(activeSide === 'home' ? 'away' : 'home', true);
    });
    nav.append(label, tabs, element('span', 'squad-nav-format', '5V5 · 1 PEMAIN VS CPU'));
    const modeBar = element('nav', 'squad-mode-bar');
    modeBar.setAttribute('aria-label', 'Menu pengaturan tim');
    const modeButtons = new Map();
    for (const [id, text] of MENU_ITEMS) {
      const action = button(text, 'squad-mode-option', () => setMenu(id));
      action.dataset.menu = id;
      action.setAttribute('aria-controls', 'squad-menu-context');
      action.setAttribute('aria-pressed', String(id === activeMenu));
      modeBar.append(action);
      modeButtons.set(id, action);
    }
    header.append(titleBar, nav, modeBar);
    const scroll = element('div', 'squad-scroll');
    const source = element('section', 'squad-source-status');
    source.setAttribute('aria-label', 'Status sumber skuad');
    const sourceText = element('div');
    const sourceTitle = element('strong', 'squad-source-title');
    const sourceMessage = element('p', 'squad-source-message');
    sourceText.append(sourceTitle, sourceMessage);
    const refresh = button('Periksa sumber', 'squad-small-button', refreshSource);
    source.append(sourceText, refresh);

    const toolbar = element('div', 'squad-data-tools');
    const importButton = button('Impor skuad', 'squad-tool-button', () => fileInput.click());
    const exportButton = button('Ekspor kedua tim', 'squad-tool-button', exportSelected);
    const fileInput = element('input', 'hidden');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.setAttribute('aria-label', 'Pilih file skuad JSON');
    fileInput.addEventListener('change', event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      importFile(file);
    });
    const toolsButtons = element('div', 'squad-data-buttons');
    toolsButtons.append(importButton, exportButton, fileInput);
    toolbar.append(toolsButtons, element('p', '', 'JSON · maksimal 1 MB · format Hyperfootball atau data skuad API-Football'));
    const message = element('div', 'squad-message hidden');
    message.setAttribute('aria-live', 'polite');
    const utilities = element('details', 'squad-utilities');
    utilities.append(element('summary', '', 'DATA SKUAD · SUMBER & IMPOR'), source, toolbar);
    const menuContext = element('section', 'squad-menu-context');
    menuContext.id = 'squad-menu-context';
    menuContext.setAttribute('aria-label', 'Pengaturan tim yang dipilih');
    scroll.append(message);
    const editorModeToolbar = element('section', 'squad-editor-mode-toolbar');
    editorModeToolbar.setAttribute('aria-label', 'Jumlah editor tim pada layar');
    const editorModeTitle = element('strong', 'squad-editor-mode-title', 'PENGATURAN PEMAIN');
    const editorModeButtons = new Map();
    const editorModeChoices = element('div', 'squad-editor-mode-choices');
    for (const [mode, text] of [
      [EDITOR_MODES.SINGLE, '1 PEMAIN'],
      [EDITOR_MODES.LOCAL_PREVIEW, '2 PEMAIN · PRATINJAU'],
    ]) {
      const action = button(text, 'squad-editor-mode-option', () => setEditorMode(mode));
      action.dataset.editorMode = mode;
      action.setAttribute('aria-pressed', String(mode === editorMode));
      editorModeChoices.append(action);
      editorModeButtons.set(mode, action);
    }
    const previewWarning = element('p', 'squad-editor-preview-warning',
      'Pratinjau dua pengaturan tim. Ini BELUM multiplayer playable: pertandingan tetap 1 pemain melawan CPU.');
    previewWarning.hidden = editorMode === EDITOR_MODES.SINGLE;
    editorModeToolbar.append(editorModeTitle, editorModeChoices, previewWarning);
    scroll.append(editorModeToolbar);

    const opponentBar = element('section', 'squad-solo-opponent');
    opponentBar.setAttribute('aria-label', 'Pilih lawan CPU tanpa editor tim kedua');
    const opponentCopy = element('div', 'squad-opponent-copy');
    opponentCopy.append(element('strong', '', 'LAWAN CPU'));
    const opponentName = element('span', 'squad-opponent-name');
    opponentCopy.append(opponentName);
    const opponentSelect = element('select', 'squad-opponent-select');
    opponentSelect.setAttribute('aria-label', 'Pilih klub yang dikendalikan komputer');
    opponentSelect.addEventListener('change', event => changeClub('away', event.target.value));
    opponentBar.append(opponentCopy, opponentSelect);
    opponentBar.hidden = editorMode !== EDITOR_MODES.SINGLE;
    scroll.append(opponentBar);
    const phaseToolbar = element('section', 'squad-phase-toolbar');
    phaseToolbar.setAttribute('aria-label', 'Pratinjau instruksi taktik kedua tim');
    phaseToolbar.append(element('strong', 'squad-phase-label', 'FASE TAKTIK · 5V5'));
    const phaseControls = element('div', 'squad-phase-controls');
    const phaseButtons = new Map();
    for (const [phase, label] of [['attack', 'SAAT MENYERANG'], ['defense', 'SAAT BERTAHAN']]) {
      const switcher = button(label, 'squad-phase-option', () => setPreviewPhase(phase));
      switcher.dataset.phase = phase;
      switcher.setAttribute('aria-pressed', String(previewPhase === phase));
      switcher.setAttribute('aria-label', label + ' untuk kedua tim');
      phaseControls.append(switcher);
      phaseButtons.set(phase, switcher);
    }
    const phaseNote = element('p', 'squad-phase-note',
      'Marker adalah posisi dasar formasi, bukan prediksi lokasi pemain dalam pertandingan.');
    phaseToolbar.append(phaseControls, phaseNote);
    scroll.append(phaseToolbar);
    const columns = element('div', 'squad-columns');
    columns.dataset.editorMode = editorMode;
    for (const side of ['home', 'away']) {
      const card = element('section', `squad-team squad-team-${side}`);
      card.id = 'squad-team-panel-' + side;
      card.setAttribute('role', 'region');
      card.setAttribute('aria-labelledby', 'squad-team-tab-' + side);
      const teamHeader = element('div', 'squad-team-heading');
      const crest = element('span', 'squad-club-crest', side === 'home' ? 'H' : 'A');
      crest.setAttribute('aria-hidden', 'true');
      const brandCopy = element('div', 'squad-team-brand-copy');
      const label = element('label', 'squad-club-label', SIDE_NAMES[side]);
      const clubName = element('strong', 'squad-club-name');
      const clubSelect = element('select', 'squad-select squad-club-select');
      clubSelect.id = `squad-${side}-club`;
      label.htmlFor = clubSelect.id;
      brandCopy.append(label, clubName);
      const power = element('div', 'squad-team-power');
      power.append(element('span', '', 'OVR XI'), element('strong', '', '—'));
      teamHeader.append(crest, brandCopy, power);
      clubSelect.addEventListener('change', event => changeClub(side, event.target.value));
      const identity = element('p', 'squad-team-identity');
      const board = element('div', 'squad-board');
      const slotList = element('div', 'squad-slot-list');
      const manual = element('details', 'squad-manual');
      manual.append(element('summary', '', 'PILIHAN POSISI MANUAL · LANJUTAN'));
      const reserves = element('section', 'squad-candidates');
      reserves.id = 'squad-' + side + '-candidates';
      const ratingNote = element('p', 'squad-rating-note');
      const provenance = element('div', 'squad-provenance');
      const sourceLabel = element('p');
      const freshness = element('p');
      provenance.append(sourceLabel, freshness);
      manual.append(slotList);
      card.append(teamHeader, clubSelect, identity, board, reserves, manual, ratingNote, provenance);
      columns.append(card);
      teamElements.set(side, { card, clubSelect, crest, clubName, power, identity, board, slotList, reserves, ratingNote, source: sourceLabel, freshness, slots: new Map(), markers: new Map(), boardHint: null });
    }
    // Keep mobile pane controls OUTSIDE the scroll viewport so they are
    // always reachable while the formation and bench scroll vertically.
    // Both team cards remain mounted; each bench stays to the RIGHT.
    const mobilePanes = element('nav', 'squad-mobile-panes');
    mobilePanes.setAttribute('aria-label', 'Navigasi lapangan dan daftar pemain pada layar kecil');
    const pitchPane = button('◀ LAPANGAN', 'squad-mobile-pane', () => {
      columns.scrollLeft = 0;
      syncMobilePane();
    });
    const playersPane = button('DAFTAR PEMAIN ▶', 'squad-mobile-pane', () => {
      columns.scrollLeft = Math.max(0, columns.scrollWidth - columns.clientWidth);
      syncMobilePane();
    });
    pitchPane.dataset.view = 'pitch';
    playersPane.dataset.view = 'roster';
    const mobileHint = element('span', 'squad-mobile-pane-hint', 'Setiap tim: lapangan + daftar pemain');
    mobilePanes.append(pitchPane, playersPane, mobileHint);
    const syncMobilePane = () => {
      const limit = Math.max(0, columns.scrollWidth - columns.clientWidth);
      const rosterVisible = limit > 2 && columns.scrollLeft > limit * .5;
      pitchPane.setAttribute('aria-pressed', String(!rosterVisible));
      playersPane.setAttribute('aria-pressed', String(rosterVisible));
    };
    columns.addEventListener('scroll', syncMobilePane, {passive:true});
    syncMobilePane();
    const validationBox = element('div', 'squad-validation hidden');
    validationBox.setAttribute('aria-live', 'polite');
    scroll.append(columns, validationBox, utilities);

    const footer = element('footer', 'squad-footer');
    const summary = element('p', 'squad-footer-summary');
    const shortcuts = element('div', 'squad-controller-help');
    const padHint = element('strong', 'squad-pad-status', 'KEYBOARD / MOUSE');
    const sideShortcut = element('span', '', 'Q / E · GANTI TIM');
    sideShortcut.hidden = editorMode === EDITOR_MODES.SINGLE;
    const padShortcuts = element('span', 'squad-pad-shortcuts');
    padShortcuts.append(
      element('span', '', 'L1 / R1 · MENU'),
      element('span', '', '✕ · PILIH  ○ · KEMBALI'),
      element('span', '', 'D-PAD · PEMAIN / TIM'));
    shortcuts.append(
      padHint,
      padShortcuts,
      sideShortcut,
      element('span', '', '1–7 · MENU'),
      element('span', '', 'PANAH · NAVIGASI'),
      element('span', '', 'V · FASE TAKTIK'),
      element('span', '', 'ENTER · PILIH'),
      element('span', '', 'ESC · KEMBALI'));
    const actions = element('div', 'squad-footer-actions');
    const cancel = button('KEMBALI', 'squad-cancel', requestClose);
    const apply = button('TERAPKAN SUSUNAN', 'squad-apply', applySelection);
    actions.append(cancel, apply);
    footer.append(shortcuts, summary, actions);
    // The context drawer sits above the pitches instead of pushing both
    // formations off screen when Roles, Tactics or Clubs is opened.
    const editorViewport = element('div', 'squad-editor-viewport');
    editorViewport.append(scroll, menuContext);
    container.replaceChildren(header, mobilePanes, editorViewport, footer);
    container.dataset.editorMode = editorMode;
    container.onkeydown = event => {
      if (!opened || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target?.closest?.('input,select,textarea,[contenteditable="true"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'v') {
        event.preventDefault();
        event.stopPropagation();
        setPreviewPhase(previewPhase === 'attack' ? 'defense' : 'attack');
      } else if (key === 'escape') {
        event.preventDefault();
        event.stopPropagation();
        if (activeMenu !== 'lineup') setMenu('lineup');
        else requestClose();
      } else if (key === 'q' || key === 'e') {
        if (editorMode === EDITOR_MODES.LOCAL_PREVIEW) {
          event.preventDefault(); event.stopPropagation();
          showSide(key === 'q' ? 'home' : 'away', false);
        }
      } else if (/^[1-7]$/.test(key)) {
        event.preventDefault(); event.stopPropagation();
        setMenu(MENU_ITEMS[Number(key) - 1][0]);
        elements.modeButtons?.get(activeMenu)?.focus({ preventScroll:true });
      } else if ((key === 'arrowleft' || key === 'arrowright') && event.target.closest('.squad-mode-bar')) {
        event.preventDefault();
        const index = MENU_ITEMS.findIndex(item => item[0] === activeMenu);
        const next = (index + (key === 'arrowright' ? 1 : -1) + MENU_ITEMS.length) % MENU_ITEMS.length;
        setMenu(MENU_ITEMS[next][0]);
        elements.modeButtons?.get(activeMenu)?.focus({ preventScroll:true });
      } else if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)
        && movePlayerFocus(event.target, key)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    elements = { message, validation: validationBox, apply, summary, export: exportButton, import: importButton, remote: source, remoteTitle: sourceTitle, remoteMessage: sourceMessage, refresh, teamTabs, modeButtons, menuContext, utilities, padHint, padShortcuts, phaseButtons, phaseNote, columns, editorModeButtons, previewWarning, opponentBar, opponentName, opponentSelect, sideShortcut };
    renderTeams();
    updatePhasePreview();
    updateRemote();
  }

  return {
    open({ catalog: initialCatalog, selection: initialSelection, editorMode: initialEditorMode = EDITOR_MODES.SINGLE } = {}) {
      close();
      opened = true;
      editorMode = normalizeEditorMode(initialEditorMode);
      catalog = copy(initialCatalog?.clubs?.length ? initialCatalog : createDemoCatalog());
      repairSelection(copy(initialSelection || {}));
      remote = { state: 'loading', message: 'Skuad yang sedang kamu susun tetap tersedia.' };
      build();
      padStatus = false;
      padFrame = requestAnimationFrame(pollManagementPad);
      refreshSource();
    },
    close,
  };
}
