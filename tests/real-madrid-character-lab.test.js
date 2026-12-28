import test from 'node:test';
import assert from 'node:assert/strict';
import { createFootballer } from '../src/footballer.js';
import { auditAthleteRig } from '../src/athlete-rig-audit.js';
import { resolveRealMadridAppearance } from '../src/real-madrid-appearance.js';

test('Real Madrid character lab uses the actual rig across known player previews', t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = {
    createElement() {
      return { width: 0, height: 0, getContext() {
        return { clearRect(){}, beginPath(){}, moveTo(){}, lineTo(){}, closePath(){},
          stroke(){}, fillText(){} };
      } };
    },
  };
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'document', old);
    else delete globalThis.document;
  });
  const names = ['Kylian Mbappé', 'Vinícius Júnior', 'Jude Bellingham',
    'Federico Valverde', 'Arda Güler', 'Thibaut Courtois'];
  for (const name of names) {
    const keeper = name === 'Thibaut Courtois';
    const preset = resolveRealMadridAppearance({
      clubId: 'api-football:team:541', name, isKeeper: keeper,
    });
    assert.ok(preset);
    const actor = createFootballer({ name, number: keeper ? 1 : 10,
      isKeeper: keeper, clubId: 'api-football:team:541' });
    try {
      const report = auditAthleteRig(actor.group);
      assert.equal(report.ok, true, name + ': ' + report.issues.join(', '));
      let jersey;
      actor.group.traverse(part => {
        if (part.material?.name === 'Jersey fabric') jersey = part.material;
      });
      assert.ok(jersey);
      assert.equal(jersey.color.getHexString(), preset.kit.shirt.slice(1).toLowerCase());
      for (const quality of ['high', 'medium', 'low']) {
        actor.setDetail(quality, 3);
        assert.equal(auditAthleteRig(actor.group).ok, true);
      }
    } finally { actor.dispose(); }
  }
});
