import {
  LINEUP_SLOTS, createDemoCatalog, createDefaultLineup,
  validateLineup, createMatchSetup,
} from './roster.js';
import { formationBoard } from './formation-board.js';
import { FORMATION_IDS, resolveFormation } from './formation-presets.js';
import { eligibleForPosition } from './formation-lineup.js';
import { createSquadUI as createAdvancedSquadUI } from './squad-ui.js';
import { fetchRosterSource } from './roster-source-client.js';
import { describeTeamProfile } from './api-club-profile.js';

/*
 * A compact, original Team Management interface informed by FC 26's layout:
 * header tabs, centered 2D pitch, substitutes immediately below, tiny footer.
 * User roster data is never inserted into HTML strings.
 * The existing comprehensive editor is retained under Advanced for sync/import.
 */
const SIDES = ['home', 'away'];
const TABS = [['squad', 'SQUAD'], ['tactics', 'TACTICS'], ['assignments', 'ASSIGNMENTS']];
const STYLES = [['balanced', 'SEIMBANG'], ['attacking', 'MENYERANG'], ['defensive', 'BERTAHAN']];
const create = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
};
const button = (label, className, onClick) => {
  const node = create('button', className, label);
  node.type = 'button';
  if (onClick) node.addEventListener('click', onClick);
  return node;
};
const title = side => side === 'home' ? 'PEMAIN 1' : 'PEMAIN 2';
const score = player => Number.isFinite(player?.profile?.overall) ? String(player.profile.overall) : '—';
const number = player => Number.isInteger(player?.number) ? String(player.number) : '—';
const ageDetail = player => Number.isInteger(player?.age) ? ' · ' + player.age + ' tahun' : '';
const clubs = (catalog, selection, side) => catalog.clubs.find(club => club.id === selection[side + 'ClubId']) || null;
const initials = text => String(text || 'HF').trim().split(/\s+/).slice(0, 2).map(word => word[0] || '').join('').toUpperCase();

function portrait(player, side) {
  const node = create('span', 'fc-portrait fc-portrait-' + side);
  node.setAttribute('aria-hidden', 'true');
  const face = create('span', 'fc-face');
  const kit = create('span', 'fc-kit');
  const shirt = create('span', 'fc-shirt-number', number(player));
  node.append(face, kit, shirt);
  return node;
}
function pitchLines() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 500 420');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'fc-pitch-lines');
  svg.setAttribute('aria-hidden', 'true');
  // Static original geometry; no external stadium or game art.
  const paths = [
    'M 25 16 H 475 V 404 H 25 Z',
    'M 25 210 H 475',
    'M 175 16 V 78 H 325 V 16',
    'M 208 16 V 45 H 292 V 16',
    'M 175 404 V 342 H 325 V 404',
    'M 208 404 V 375 H 292 V 404',
    'M 218 78 A 65 65 0 0 0 282 78',
    'M 218 342 A 65 65 0 0 1 282 342',
  ];
  for (const path of paths) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('d', path);
    svg.append(line);
  }
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', '250');
  circle.setAttribute('cy', '210');
  circle.setAttribute('r', '43');
  svg.append(circle);
  const spot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  spot.setAttribute('cx', '250');
  spot.setAttribute('cy', '210');
  spot.setAttribute('r', '2');
  svg.append(spot);
  return svg;
}

export function createSquadUI({ container, onApply, onClose }) {
  if (!container) throw new TypeError('Team Management container is required');
  const advanced = createAdvancedSquadUI({ container, onApply, onClose });
  let catalog = null;
  let selection = null;
  let editorMode = 'single';
  let tab = 'squad';
  let open = false;
  let advancedActive = false;
  let notice = '';
  let source = { status: 'loading', message: 'Memeriksa data skuad…', importedClubs: 0 };
  let sourceController = null;
  let sourceTimeout = null;
  let sourceRequest = 0;
  const selectedSlot = { home: null, away: null };
  const chosenBench = { home: null, away: null };

  function club(side) { return clubs(catalog, selection, side); }
  function rosterPlayer(side, id) { return club(side)?.players.find(player => player.id === id) || null; }
  function validate(side) { return validateLineup(club(side), selection[side + 'Lineup']); }
  function setNotice(text) {
    notice = text;
    const node = container.querySelector('.fc-notice');
    if (node) node.textContent = notice;
  }
  function sourceBadge() {
    const text = source.status === 'ready' ? 'API TERSEDIA · ' + source.importedClubs + ' KLUB'
      : source.status === 'partial' ? 'DATA SEBAGIAN'
        : source.status === 'loading' ? 'MEMERIKSA DATA'
          : source.status === 'unconfigured' ? 'DATA DEMO' : 'DATA OFFLINE';
    const node = button(text, 'fc-source-badge', () => refreshSource());
    node.dataset.status = source.status;
    node.disabled = source.status === 'loading';
    const lastSourceDate = source.oldestRetrievedAt
      ? new Date(source.oldestRetrievedAt).toLocaleDateString('id-ID') : null;
    const freshness = source.staleClubs
      ? ' ' + source.staleClubs + ' klub menggunakan data cache lama.' : '';
    const age = lastSourceDate ? ' Pengambilan tertua: ' + lastSourceDate + '.' : '';
    node.title = source.message + freshness + age + ' Klik untuk memeriksa sumber lagi.';
    node.setAttribute('aria-label', text + '. ' + source.message + freshness + age
      + ' Tekan untuk memeriksa ulang.');
    return node;
  }

  function updateSourceBadge() {
    const node = container.querySelector('.fc-source-badge');
    if (!node) return;
    const replacement = sourceBadge();
    node.replaceWith(replacement);
  }

  async function refreshSource() {
    if (!open || advancedActive) return;
    sourceController?.abort();
    if (sourceTimeout !== null) clearTimeout(sourceTimeout);
    const requestId = ++sourceRequest;
    const controller = new AbortController();
    sourceController = controller;
    let timedOut = false;
    sourceTimeout = setTimeout(() => { timedOut = true; controller.abort(); }, 22000);
    source = { status: 'loading', message: 'Skuad yang sedang diedit tetap aman.', importedClubs: 0 };
    updateSourceBadge();
    try {
      const result = await fetchRosterSource(catalog, { signal: controller.signal });
      if (!open || advancedActive || requestId !== sourceRequest) return;
      if (result.status === 'ready' || result.status === 'partial') {
        const oldLineups = JSON.stringify([selection.homeLineup, selection.awayLineup]);
        catalog = result.catalog;
        repair();
        source = result;
        if (oldLineups !== JSON.stringify([selection.homeLineup, selection.awayLineup])) {
          notice = 'Skuad berubah: periksa pemain inti sebelum menyimpan.';
        }
        render();
      } else {
        source = result;
        updateSourceBadge();
      }
    } catch (error) {
      if (!open || advancedActive || requestId !== sourceRequest) return;
      if (controller.signal.aborted && !timedOut) return;
      source = {
        status: 'unavailable', importedClubs: 0,
        message: timedOut ? 'Sumber belum merespons. Skuad tersimpan tetap aman.'
          : error?.message === 'Respons sumber skuad melebihi 2 MB.'
            ? 'Data sumber terlalu besar. Skuad tersimpan tetap aman.'
            : 'Sumber belum dapat dibuka. Skuad demo dan data tersimpan tetap dapat digunakan.',
      };
      updateSourceBadge();
    } finally {
      if (requestId === sourceRequest) {
        clearTimeout(sourceTimeout);
        sourceTimeout = null;
        sourceController = null;
      }
    }
  }

  function repair() {
    for (const side of SIDES) {
      const chosen = club(side);
      if (!chosen) continue;
      const previous = selection[side + 'Lineup'] || {};
      const used = new Set();
      const lineup = {};
      for (const slot of LINEUP_SLOTS) {
        const player = chosen.players.find(row => row.id === previous[slot]);
        if (player && eligibleForPosition(player, slot) && !used.has(player.id)) {
          lineup[slot] = player.id;
          used.add(player.id);
        }
      }
      const defaults = createDefaultLineup(chosen);
      for (const slot of LINEUP_SLOTS) {
        if (lineup[slot]) continue;
        const next = chosen.players.find(row => row.id === defaults[slot] && !used.has(row.id) && eligibleForPosition(row, slot))
          || chosen.players.find(row => !used.has(row.id) && eligibleForPosition(row, slot));
        lineup[slot] = next?.id || null;
        if (next) used.add(next.id);
      }
      selection[side + 'Lineup'] = lineup;
      if (!FORMATION_IDS.includes(selection[side + 'Formation'])) selection[side + 'Formation'] = 'diamond';
      if (!STYLES.some(([key]) => key === selection[side + 'Style'])) selection[side + 'Style'] = 'balanced';
      for (const key of ['CaptainId', 'CornerTakerId', 'KickinTakerId']) {
        const valid = key === 'CaptainId' ? Object.values(lineup) : LINEUP_SLOTS.filter(slot => slot !== 'GK').map(slot => lineup[slot]);
        if (selection[side + key] && !valid.includes(selection[side + key])) selection[side + key] = null;
      }
    }
  }
  function changeClub(side, id) {
    const next = catalog.clubs.find(row => row.id === id);
    if (!next) return;
    const other = side === 'home' ? 'away' : 'home';
    if (selection[other + 'ClubId'] === id) {
      setNotice('Tim tuan rumah dan tim lawan tidak boleh sama.');
      return;
    }
    selection[side + 'ClubId'] = id;
    selection[side + 'Lineup'] = createDefaultLineup(next);
    selection[side + 'CaptainId'] = null;
    selection[side + 'CornerTakerId'] = null;
    selection[side + 'KickinTakerId'] = null;
    selectedSlot[side] = null;
    chosenBench[side] = null;
    notice = '';
    render();
  }
  function substitute(side, slot, playerId) {
    const target = rosterPlayer(side, playerId);
    if (!target || !eligibleForPosition(target, slot)) {
      setNotice('Pemain ini tidak dapat ditempatkan pada posisi ' + slot + '.');
      return;
    }
    const lineup = selection[side + 'Lineup'];
    if (Object.values(lineup).includes(playerId)) {
      setNotice('Pemain tersebut sudah berada di lapangan.');
      return;
    }
    lineup[slot] = playerId;
    selectedSlot[side] = null;
    chosenBench[side] = null;
    repair();
    notice = target.name + ' masuk ke posisi ' + slot + '.';
    render();
  }
  function fieldPress(side, slot) {
    const previous = selectedSlot[side];
    if (chosenBench[side]) return substitute(side, slot, chosenBench[side]);
    if (previous && previous !== slot) {
      const lineup = selection[side + 'Lineup'];
      const a = rosterPlayer(side, lineup[previous]);
      const b = rosterPlayer(side, lineup[slot]);
      if (!eligibleForPosition(a, slot) || !eligibleForPosition(b, previous)) {
        setNotice('Pertukaran posisi ini tidak sesuai. Kiper hanya di posisi GK.');
        return;
      }
      [lineup[previous], lineup[slot]] = [lineup[slot], lineup[previous]];
      selectedSlot[side] = null;
      notice = 'Posisi pemain berhasil ditukar.';
    } else {
      selectedSlot[side] = previous === slot ? null : slot;
      notice = selectedSlot[side] ? 'Pilih cadangan di bawah atau posisi lain di lapangan.' : '';
    }
    render();
  }
  function benchPress(side, id) {
    const slot = selectedSlot[side];
    if (slot) return substitute(side, slot, id);
    chosenBench[side] = chosenBench[side] === id ? null : id;
    notice = chosenBench[side] ? 'Sekarang pilih posisi pemain di lapangan.' : '';
    render();
  }
  function setTab(next) {
    if (!TABS.some(([id]) => id === next)) return;
    tab = next;
    notice = '';
    render();
  }
  function apply() {
    for (const side of SIDES) {
      const result = validate(side);
      if (!result.valid) {
        setNotice(result.errors[0] || 'Susunan tim belum valid.');
        return;
      }
    }
    try {
      createMatchSetup(catalog, selection);
      onApply({ catalog, selection: structuredClone(selection) });
    } catch (error) {
      setNotice(error?.message || 'Tidak bisa menyimpan tim.');
    }
  }

  function clubPicker(side) {
    const node = create('div', 'fc-club-picker');
    const crest = create('div', 'fc-crest fc-crest-' + side, initials(club(side)?.name));
    const text = create('div', 'fc-club-copy');
    const kicker = create('span', 'fc-club-kicker', editorMode === 'local' ? title(side) : side === 'home' ? 'TIM KAMU' : 'LAWAN CPU');
    const select = create('select', 'fc-club-select');
    select.setAttribute('aria-label', 'Pilih klub ' + side);
    select.dataset.side = side;
    // Use the supplied provenance, never guess leagues or official ratings.
    const groups = [
      ['KLUB API-FOOTBALL', catalog.clubs.filter(row => row.source?.provider === 'api-football')],
      ['KLUB LOKAL / DEMO', catalog.clubs.filter(row => row.source?.provider !== 'api-football')],
    ];
    for (const [label, rows] of groups) {
      if (!rows.length) continue;
      const group = create('optgroup');
      group.label = label;
      for (const row of rows) {
        const opt = create('option', '', row.country ? row.name + ' · ' + row.country : row.name);
        opt.value = row.id;
        group.append(opt);
      }
      select.append(group);
    }
    select.value = selection[side + 'ClubId'] || '';
    select.addEventListener('change', event => changeClub(side, event.target.value));
    text.append(kicker, select);
    const formation = create('span', 'fc-formation-pill', resolveFormation(selection[side + 'Formation']).name + ' · 5V5');
    node.append(crest, text, formation);
    return node;
  }

  function pitch(side) {
    const node = create('div', 'fc-pitch');
    node.dataset.side = side;
    node.append(pitchLines());
    const field = create('div', 'fc-field');
    const board = formationBoard(club(side), selection[side + 'Lineup'], selection[side + 'Formation']);
    for (const marker of board) {
      const player = rosterPlayer(side, marker.playerId);
      const card = button('', 'fc-player fc-player-' + side, () => fieldPress(side, marker.slot));
      card.dataset.slot = marker.slot;
      card.dataset.side = side;
      card.style.left = marker.x + '%';
      card.style.top = marker.y + '%';
      card.classList.toggle('is-selected', selectedSlot[side] === marker.slot);
      card.classList.toggle('out-of-position', marker.outOfPosition);
      card.setAttribute('aria-pressed', String(selectedSlot[side] === marker.slot));
      card.setAttribute('aria-label', marker.slot + ' ' + marker.name
        + ageDetail(player) + ' OVR ' + marker.overall);
      card.title = marker.name + ageDetail(player);
      const head = create('span', 'fc-player-face-wrap');
      head.append(portrait(player, side), create('span', 'fc-player-rating', score(player)));
      const line = create('span', 'fc-player-name', marker.name);
      const position = create('span', 'fc-player-position', marker.role);
      card.append(head, line, position);
      field.append(card);
    }
    node.append(field);
    // SwiftShader's software hit-test occasionally routes a visible player
    // marker click to its pitch parent. Recover the real pointer interaction
    // geometrically, without activating a different slot or double-firing.
    node.addEventListener('click', event => {
      if (event.target.closest?.('.fc-player')) return;
      for (const candidate of node.querySelectorAll('.fc-player')) {
        const bounds = candidate.getBoundingClientRect();
        if (event.clientX >= bounds.left && event.clientX <= bounds.right
          && event.clientY >= bounds.top && event.clientY <= bounds.bottom) {
          fieldPress(side, candidate.dataset.slot);
          return;
        }
      }
    });
    return node;
  }

  function bench(side) {
    const box = create('section', 'fc-bench');
    box.append(create('h3', 'fc-bench-title', 'SUBSTITUTES'));
    const grid = create('div', 'fc-bench-grid');
    const lineup = selection[side + 'Lineup'];
    const starters = new Set(Object.values(lineup));
    const reserves = club(side)?.players.filter(row => !starters.has(row.id)) || [];
    for (const reserve of reserves) {
      const tile = button('', 'fc-reserve', () => benchPress(side, reserve.id));
      tile.dataset.playerId = reserve.id;
      tile.dataset.side = side;
      tile.classList.toggle('is-selected', chosenBench[side] === reserve.id);
      tile.setAttribute('aria-pressed', String(chosenBench[side] === reserve.id));
      tile.setAttribute('aria-label', 'Cadangan ' + reserve.name
        + ageDetail(reserve) + ' OVR ' + score(reserve));
      tile.title = reserve.name + ageDetail(reserve);
      const body = create('span', 'fc-reserve-body');
      body.append(portrait(reserve, side));
      const meta = create('span', 'fc-reserve-meta');
      meta.append(create('span', 'fc-reserve-position', reserve.primaryPosition || '—'), create('strong', 'fc-reserve-name', reserve.name));
      const rank = create('strong', 'fc-reserve-rating', score(reserve));
      body.append(meta, rank);
      const bar = create('span', 'fc-reserve-bar');
      tile.append(body, bar);
      grid.append(tile);
    }
    if (!reserves.length) grid.append(create('p', 'fc-empty', 'Belum ada pemain cadangan.'));
    box.append(grid);
    return box;
  }

  function options(side) {
    const panel = create('section', 'fc-options');
    if (tab === 'tactics') {
      panel.append(create('div', 'fc-option-heading', 'ACTIVE TACTIC'));
      const styleLabel = create('h3', '', 'Pendekatan bermain');
      const group = create('div', 'fc-option-grid');
      for (const [value, label] of STYLES) {
        const item = button(label, 'fc-option-tile', () => {
          selection[side + 'Style'] = value;
          render();
        });
        item.classList.toggle('is-selected', selection[side + 'Style'] === value);
        item.setAttribute('aria-pressed', String(selection[side + 'Style'] === value));
        group.append(item);
      }
      panel.append(styleLabel, group, create('h3', '', 'Formasi'));
      const formations = create('div', 'fc-option-grid');
      for (const id of FORMATION_IDS) {
        const preset = resolveFormation(id);
        const item = button(preset.name, 'fc-option-tile', () => {
          selection[side + 'Formation'] = id;
          render();
        });
        item.classList.toggle('is-selected', selection[side + 'Formation'] === id);
        item.setAttribute('aria-pressed', String(selection[side + 'Formation'] === id));
        formations.append(item);
      }
      panel.append(formations);
    } else if (tab === 'assignments') {
      panel.append(create('div', 'fc-option-heading', 'ASSIGNMENTS'), create('h3', '', 'Tugaskan pemain inti'));
      const lineup = selection[side + 'Lineup'];
      for (const [key, label] of [['CaptainId', 'Kapten'], ['CornerTakerId', 'Tendangan sudut'], ['KickinTakerId', 'Bola keluar']]) {
        const row = create('label', 'fc-assign-row');
        row.append(create('span', '', label));
        const picker = create('select', 'fc-assign-select');
        picker.setAttribute('aria-label', label + ' ' + side);
        const players = LINEUP_SLOTS.filter(slot => key === 'CaptainId' || slot !== 'GK')
          .map(slot => rosterPlayer(side, lineup[slot])).filter(Boolean);
        for (const player of players) {
          const opt = create('option', '', player.name);
          opt.value = player.id;
          picker.append(opt);
        }
        picker.value = selection[side + key] && players.some(p => p.id === selection[side + key])
          ? selection[side + key] : (players[0]?.id || '');
        picker.addEventListener('change', event => { selection[side + key] = event.target.value; });
        row.append(picker);
        panel.append(row);
      }
    }
    return panel;
  }

  function teamPanel(side) {
    const node = create('article', 'fc-team');
    node.dataset.side = side;
    node.append(clubPicker(side));
    const current=club(side);
    if(current?.country||current?.teamDetails){
      const detail=create('p','fc-team-profile',describeTeamProfile(current));
      detail.title=describeTeamProfile(current);
      node.append(detail);
    }
    // Starters live only on the pitch. Reserves are a separate, side-by-side
    // bench to the RIGHT of that pitch for each human-controlled team.
    // Compact mode keeps one panel for solo and two for local multiplayer.
    const center = create('div', 'fc-team-body');
    const pitchColumn=create('div', 'fc-pitch-column');
    pitchColumn.append(pitch(side));
    if (tab === 'squad')
      pitchColumn.append(create('div', 'fc-pitch-view', 'WITHOUT BALL    ·    SWITCH VIEW  ↔'));
    center.append(pitchColumn);
    center.append(tab === 'squad' ? bench(side) : options(side));
    node.append(center);
    return node;
  }

  function render() {
    if (!open || advancedActive) return;
    container.replaceChildren();
    container.className = 'fc-editor-root';
    container.dataset.editorMode = editorMode;
    const shell = create('div', 'fc-shell');
    const top = create('header', 'fc-top');
    const logo = create('span', 'fc-logo', 'HF');
    const product = create('span', 'fc-head-title', 'TEAM MANAGEMENT');
    product.id = 'squad-title';
    const nav = create('nav', 'fc-tabs');
    nav.setAttribute('aria-label', 'Menu manajemen tim');
    for (const [id, label] of TABS) {
      const item = button(label, 'fc-tab', () => setTab(id));
      item.dataset.tab = id;
      item.classList.toggle('active', tab === id);
      item.setAttribute('aria-pressed', String(tab === id));
      nav.append(item);
    }
    const closeButton = button('×', 'fc-x', () => onClose());
    closeButton.setAttribute('aria-label', 'Tutup Team Management');
    top.append(logo, product, nav, sourceBadge(), closeButton);
    const main = create('main', 'fc-main');
    const teams = create('div', 'fc-teams');
    teams.append(teamPanel('home'));
    if (editorMode === 'local') teams.append(teamPanel('away'));
    else {
      const opposite = create('div', 'fc-cpu');
      opposite.append(create('span', '', 'CPU OPPONENT'));
      const current = club('away');
      const picker = create('select', 'fc-cpu-select');
      picker.setAttribute('aria-label', 'Klub lawan komputer');
      for (const other of catalog.clubs) {
        if (other.id === selection.homeClubId) continue;
        const option = create('option', '', other.name);
        option.value = other.id;
        picker.append(option);
      }
      picker.value = current?.id || '';
      picker.addEventListener('change', event => changeClub('away', event.target.value));
      opposite.append(picker);
      teams.append(opposite);
    }
    main.append(teams);
    const footer = create('footer', 'fc-footer');
    const left = create('div', 'fc-footer-hints');
    left.append(create('span', '', 'ESC  BACK'), create('span', '', 'ENTER  SELECT'), create('span', '', 'CLICK  SUBSTITUTION'));
    const status = create('span', 'fc-notice', notice);
    status.setAttribute('role', 'status');
    const actions = create('div', 'fc-footer-actions');
    const advancedButton = button('OPSI LAINNYA', 'fc-action fc-secondary', () => {
      sourceRequest++;
      sourceController?.abort();
      advancedActive = true;
      container.className = '';
      advanced.open({ catalog, selection, editorMode });
    });
    const backButton = button('KEMBALI', 'fc-action fc-secondary', () => onClose());
    const saveButton = button('SIMPAN & KEMBALI', 'fc-action fc-primary', apply);
    saveButton.classList.add('fc-apply');
    actions.append(advancedButton, backButton, saveButton);
    footer.append(left, status, actions);
    shell.append(top, main, footer);
    container.append(shell);
  }

  function clear() {
    sourceRequest++;
    sourceController?.abort();
    sourceController = null;
    clearTimeout(sourceTimeout);
    sourceTimeout = null;
    open = false;
    advancedActive = false;
    advanced.close();
    container.replaceChildren();
    container.removeAttribute('data-editor-mode');
    container.className = '';
    notice = '';
    source = { status: 'loading', message: 'Memeriksa data skuad…', importedClubs: 0 };
    selectedSlot.home = selectedSlot.away = null;
    chosenBench.home = chosenBench.away = null;
  }

  return {
    open({ catalog: initialCatalog, selection: initialSelection, editorMode: requestedMode = 'single' } = {}) {
      clear();
      catalog = structuredClone(initialCatalog?.clubs?.length ? initialCatalog : createDemoCatalog());
      selection = structuredClone(initialSelection || {});
      if (!catalog.clubs.some(row => row.id === selection.homeClubId)) selection.homeClubId = catalog.clubs[0]?.id;
      if (!catalog.clubs.some(row => row.id === selection.awayClubId)
        || selection.awayClubId === selection.homeClubId) {
        selection.awayClubId = catalog.clubs.find(row => row.id !== selection.homeClubId)?.id;
      }
      editorMode = requestedMode === 'local' ? 'local' : 'single';
      tab = 'squad';
      notice = '';
      repair();
      open = true;
      render();
      refreshSource();
    },
    close: clear,
  };
}
