import test from 'node:test';
import assert from 'node:assert/strict';
import { describeTacticalPreview, PREVIEW_PHASES } from '../src/tactical-preview.js';
import { applyPlayerInstruction } from '../src/player-instructions.js';

test('tactical preview only shows genuine non-default per-slot instructions', () => {
  assert.deepEqual(PREVIEW_PHASES, ['attack', 'defense']);
  const instructions = {
    CB: { attack: 'forward', defense: 'hold' },
    RM: { attack: 'hold', defense: 'press' },
  };
  assert.deepEqual(describeTacticalPreview('CB', instructions, 'attack'), {
    label: 'MAJU', detail: 'Mendukung serangan ketika AI bebas bergerak.', tone: 'advance',
  });
  assert.deepEqual(describeTacticalPreview('CB', instructions, 'defense'), {
    label: 'JAGA', detail: 'Mempertahankan bentuk pertahanan.', tone: 'hold',
  });
  assert.deepEqual(describeTacticalPreview('RM', instructions, 'defense'), {
    label: 'TEKAN', detail: 'Menekan lawan ketika AI bertahan.', tone: 'press',
  });
  assert.equal(describeTacticalPreview('LM', instructions, 'attack'), null);
  assert.equal(describeTacticalPreview('ST', instructions, 'defense'), null);
  assert.equal(describeTacticalPreview('GK', instructions, 'attack'), null);
  assert.equal(describeTacticalPreview('GK', instructions, 'defense'), null);
  assert.equal(describeTacticalPreview('CB', {}, 'attack'), null);
  assert.equal(describeTacticalPreview('CB', null, 'defense'), null);
  assert.equal(describeTacticalPreview('CB', { CB: { attack: 'fake' } }, 'attack'), null);
  assert.equal(describeTacticalPreview('CB', { CB: { attack: 'toString' } }, 'attack'), null);
  assert.equal(describeTacticalPreview('CB', { CB: { defense: 'constructor' } }, 'defense'), null);
  assert.throws(() => describeTacticalPreview('CB', {}, 'unknown'), RangeError);
});

test('preview labels map to behaviors already present in the match AI', () => {
  const player = { team:'home', x:0, z:0 };
  const ball = { x:3, z:11 };
  const attacking = { id:'home:cb', type:'support', mode:'offer', target:{ x:0, z:0 }, urgency:.5 };
  const defending = { id:'home:rm', type:'defend', mode:'hold-shape', target:{ x:0, z:0 }, urgency:.5 };
  assert.equal(applyPlayerInstruction(attacking, { attack:'forward' },
    { player, ball, possessionTeam:'home', direction:1 }).mode, 'individual-forward');
  assert.equal(applyPlayerInstruction(attacking, { attack:'hold' },
    { player, ball, possessionTeam:'home', direction:1 }).mode, 'individual-hold');
  assert.equal(applyPlayerInstruction(defending, { defense:'press' },
    { player, ball, possessionTeam:'away', direction:1 }).mode, 'press');
  assert.equal(applyPlayerInstruction(defending, { defense:'hold' },
    { player, ball, possessionTeam:'away', direction:1 }).mode, 'instruction-hold');
});
