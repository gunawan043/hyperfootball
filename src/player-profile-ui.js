import { ATTRIBUTE_LABELS, ATTRIBUTE_GROUPS, SUMMARY_LABELS, calculateSummaries, calculateOverall } from './player-ratings.js';

const valueLabel = value => Number.isFinite(value) ? String(Math.round(value)) : '—';
const footLabels = { left: 'Kiri', right: 'Kanan', both: 'Keduanya' };
const create = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

/** Renders only on player/position changes. No ability calculation per frame. */
export function createPlayerProfileUI() {
  const byId = id => document.getElementById(id);
  const elements = Object.fromEntries(['overall', 'position', 'source', 'summary', 'foot', 'weak-foot', 'skills', 'details-content', 'toggle', 'toggle-rating', 'close'].map(key => [key, byId(`profile-${key}`)]));
  let selectedPlayer = null;
  let selectedProfile = null;

  function setOpen(open, moveFocus = false) {
    document.body.classList.toggle('is-ratings-open', open);
    elements.toggle.setAttribute('aria-expanded', String(open));
    if (moveFocus) (open ? elements.close : elements.toggle).focus({ preventScroll: true });
  }

  function renderSummary() {
    const attributes = selectedProfile?.attributes || {};
    const position = elements.position.value || selectedProfile?.primaryPosition || 'CM';
    const summaries = calculateSummaries(attributes, position);
    const overall = calculateOverall(attributes, position);
    elements.overall.textContent = valueLabel(overall);
    elements.overall.setAttribute('aria-label', Number.isFinite(overall) ? `Overall ${overall} pada posisi ${position}` : 'Kemampuan belum dinilai');
    const keys = position === 'GK' ? ['DIV', 'HAN', 'KIC', 'REF', 'SPD', 'POS'] : ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'];
    elements.summary.replaceChildren(...keys.map(key => {
      const value = summaries?.[key];
      const entry = create('div', `summary-attribute${Number.isFinite(value) ? '' : ' unrated'}`);
      const label = create('dt');
      const abbreviation = create('abbr', '', key);
      abbreviation.title = SUMMARY_LABELS[key] || key;
      label.append(abbreviation);
      const score = create('dd', '', valueLabel(value));
      const bar = create('span', 'attribute-bar');
      bar.setAttribute('aria-hidden', 'true');
      const fill = create('i');
      fill.style.width = `${Number.isFinite(value) ? value / 99 * 100 : 0}%`;
      bar.append(fill);
      entry.append(label, score, bar);
      entry.title = `${SUMMARY_LABELS[key] || key}: ${Number.isFinite(value) ? Math.round(value) : 'belum dinilai'}`;
      return entry;
    }));
  }

  function renderDetails() {
    const attributes = selectedProfile?.attributes || {};
    const isKeeper = selectedProfile?.primaryPosition === 'GK';
    const groups = ATTRIBUTE_GROUPS.filter(group => isKeeper || !group.attributes.some(key => key.startsWith('gk')));
    elements['details-content'].replaceChildren(...groups.map(group => {
      const section = create('section', 'detail-group');
      section.append(create('h3', '', group.label));
      const list = create('dl');
      for (const key of group.attributes) {
        const row = create('div');
        row.append(create('dt', '', ATTRIBUTE_LABELS[key] || key), create('dd', '', valueLabel(attributes[key])));
        list.append(row);
      }
      section.append(list);
      return section;
    }));
  }

  elements.position.addEventListener('change', renderSummary);
  elements.toggle.addEventListener('click', () => setOpen(!document.body.classList.contains('is-ratings-open'), true));
  elements.close.addEventListener('click', () => setOpen(false, true));

  return {
    setPlayer(player) {
      if (selectedPlayer === player && selectedProfile === player?.profile) return;
      selectedPlayer = player;
      selectedProfile = player?.profile || null;
      const primary = selectedProfile?.primaryPosition || player?.position || (player?.role === 'keeper' ? 'GK' : 'CM');
      const positions = [...new Set([primary, ...(selectedProfile?.alternatePositions || [])])];
      elements.position.replaceChildren(...positions.map(position => {
        const option = create('option', '', position === primary ? `${position} · utama` : `${position} · alternatif`);
        option.value = position;
        return option;
      }));
      elements.position.value = primary;
      elements.source.textContent = selectedProfile?.ratings?.sourceLabel || 'Belum dinilai';
      const note = byId('profile-data-note');
      if (note) note.textContent = selectedProfile?.identityKind === 'fictional'
        ? 'Pemain fiktif · kalibrasi prototipe. Model 3D prosedural; penilaian bukan rating resmi EA/Konami.'
        : 'Identitas mengikuti data skuad. Atribut yang belum dinilai ditandai —. Model 3D dan seragam masih generik.';
      elements.foot.textContent = footLabels[selectedProfile?.preferredFoot] || '—';
      elements['weak-foot'].textContent = selectedProfile?.weakFoot ? `${selectedProfile.weakFoot}/5` : '—';
      elements.skills.textContent = selectedProfile?.skillMoves ? `${selectedProfile.skillMoves}/5` : '—';
      elements['toggle-rating'].textContent = `${valueLabel(selectedProfile?.overall)} OVR`;
      renderSummary();
      renderDetails();
    },
    close() { setOpen(false); },
  };
}
