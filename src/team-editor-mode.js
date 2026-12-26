/**
 * One human edits one team. Two local humans edit both teams in one screen.
 * This is independent of the fixed FIVE on-pitch athletes per team.
 */
export const EDITOR_MODES = Object.freeze({
  SINGLE: 'single',
  LOCAL: 'local',
});

const SINGLE_SIDES = Object.freeze(['home']);
const LOCAL_SIDES = Object.freeze(['home', 'away']);

export function normalizeEditorMode(mode) {
  return mode === EDITOR_MODES.LOCAL ? EDITOR_MODES.LOCAL : EDITOR_MODES.SINGLE;
}

export function editableTeamSides(mode) {
  return normalizeEditorMode(mode) === EDITOR_MODES.LOCAL ? LOCAL_SIDES : SINGLE_SIDES;
}

export function isEditableTeam(side, mode) {
  return editableTeamSides(mode).includes(side);
}
