import test from 'node:test';
import assert from 'node:assert/strict';
import { EDITOR_MODES, normalizeEditorMode, editableTeamSides, isEditableTeam } from '../src/team-editor-mode.js';

test('single human is the default and edits only their own team', () => {
  for (const value of [undefined, null, '', 0, 1, 2, 'two', 'multiplayer', 'invalid']) {
    assert.equal(normalizeEditorMode(value), EDITOR_MODES.SINGLE);
    assert.deepEqual(editableTeamSides(value), ['home']);
    assert.equal(isEditableTeam('away', value), false);
    assert.equal(isEditableTeam('home', value), true);
  }
});

test('explicit local match allows both human teams to edit independently', () => {
  assert.equal(normalizeEditorMode(EDITOR_MODES.LOCAL), EDITOR_MODES.LOCAL);
  assert.deepEqual(editableTeamSides(EDITOR_MODES.LOCAL), ['home', 'away']);
  assert.equal(isEditableTeam('away', EDITOR_MODES.LOCAL), true);
  assert.equal(isEditableTeam('home', EDITOR_MODES.LOCAL), true);
  assert.equal(isEditableTeam('opponent', EDITOR_MODES.LOCAL), false);
  assert.deepEqual(editableTeamSides('single'), ['home']);
  assert.deepEqual(editableTeamSides('local-preview'), ['home']);
});

test('caller cannot mutate shared editor team scope', () => {
  assert.equal(Object.isFrozen(editableTeamSides(EDITOR_MODES.SINGLE)), true);
  assert.equal(Object.isFrozen(editableTeamSides(EDITOR_MODES.LOCAL)), true);
  assert.throws(() => editableTeamSides('single').push('away'), TypeError);
  assert.deepEqual(editableTeamSides('single'), ['home']);
});
