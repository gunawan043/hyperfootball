/**
 * Human player count is distinct from the five athletes in each squad.
 * "local-preview" deliberately changes ONLY Team Management presentation:
 * the current match simulation is still one human against CPU.
 */
export const EDITOR_MODES = Object.freeze({
  SINGLE: 'single',
  LOCAL_PREVIEW: 'local-preview',
});

const SINGLE_SIDES = Object.freeze(['home']);
const LOCAL_SIDES = Object.freeze(['home', 'away']);

export function normalizeEditorMode(mode) {
  return mode === EDITOR_MODES.LOCAL_PREVIEW ? EDITOR_MODES.LOCAL_PREVIEW : EDITOR_MODES.SINGLE;
}

export function editableTeamSides(mode) {
  return normalizeEditorMode(mode) === EDITOR_MODES.LOCAL_PREVIEW ? LOCAL_SIDES : SINGLE_SIDES;
}

export function isEditableTeam(side, mode) {
  return editableTeamSides(mode).includes(side);
}
