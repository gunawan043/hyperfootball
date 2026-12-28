import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRealMadridAppearance, REAL_MADRID_API_TEAM_ID } from '../src/real-madrid-appearance.js';

test('Real Madrid appearance requires a verified club ID, never a shirt number alone', () => {
  assert.equal(REAL_MADRID_API_TEAM_ID, 541);
  for (const clubId of [undefined, null, '', 0, 529, 'Real Madrid']) {
    assert.equal(resolveRealMadridAppearance({ clubId, name: 'Kylian Mbappé' }), null);
  }
  assert.equal(resolveRealMadridAppearance({ clubId: 541, name: 'Unknown Player' }), null);
  assert.equal(resolveRealMadridAppearance({ clubId: 541, name: 'Ardi' }), null);
});

test('Mbappé and known teammates resolve reproducible visuals without player rating claims', () => {
  const first = resolveRealMadridAppearance({ clubId: '541', name: 'Kylian Mbappé' });
  const second = resolveRealMadridAppearance({ clubId: 541, name: 'Mbappe' });
  assert.deepEqual(first, second);
  assert.equal(first.status, 'unverified-visual-prototype');
  assert.equal(first.kit.shirt, '#eeeae3');
  assert.deepEqual(resolveRealMadridAppearance({
    clubId: 'api-football:team:541', name: 'Kylian Mbappé',
  }), first);
  assert.equal(resolveRealMadridAppearance({
    clubId: 'api-football:team:0541', name: 'Kylian Mbappé',
  }), null);
  assert.equal(resolveRealMadridAppearance({ clubId: 541, name: 'Thibaut Courtois', isKeeper: true }).kit.shirt, '#2d704b');
  assert.ok(resolveRealMadridAppearance({ clubId: 541, name: 'Vinícius Júnior' }));
  assert.ok(resolveRealMadridAppearance({ clubId: 541, name: 'Jude Bellingham' }));
  assert.ok(resolveRealMadridAppearance({ clubId: 541, name: 'Federico Valverde' }));
  assert.ok(resolveRealMadridAppearance({ clubId: 541, name: 'Arda Güler' }));
});
