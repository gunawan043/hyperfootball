import test from 'node:test';
import assert from 'node:assert/strict';
import { createFootballer } from '../src/footballer.js';
import { auditAthleteRig } from '../src/athlete-rig-audit.js';
import { resolveRealMadridAppearance, resolveRealMadridKit } from '../src/real-madrid-appearance.js';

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
      assert.equal(actor.group.userData.visualPresetStatus, 'unverified-visual-prototype');
      assert.equal(actor.group.userData.faceStyle, preset.face.style);
      const hairDetail = actor.group.getObjectByName('Real Madrid hair silhouette');
      assert.ok(hairDetail, 'each player gets an authored silhouette tier');
      let jersey;
      actor.group.traverse(part => {
        if (part.material?.name === 'Jersey fabric') jersey = part.material;
      });
      assert.ok(jersey);
      assert.equal(jersey.color.getHexString(), preset.kit.shirt.slice(1).toLowerCase());
      for (const quality of ['high', 'medium', 'low']) {
        actor.setDetail(quality, 3);
        assert.equal(auditAthleteRig(actor.group).ok, true);
        assert.equal(hairDetail.visible, quality !== 'low');
      }
    } finally { actor.dispose(); }
  }
});

test('Real Madrid kit stays consistent for an unrecognized teammate', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { createElement: () => ({ width: 0, height: 0,
    getContext: () => ({ clearRect(){}, beginPath(){}, moveTo(){}, lineTo(){},
      closePath(){}, stroke(){}, fillText(){} }),
  }) };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  const actor = createFootballer({
    clubId: 'api-football:team:541', name: 'Unknown Squad Member', number: 44,
  });
  try {
    let shirt;
    actor.group.traverse(mesh => {
      if(mesh.material?.name === 'Jersey fabric') shirt = mesh.material;
    });
    assert.ok(shirt);
    assert.equal(shirt.color.getHexString(), resolveRealMadridKit({
      clubId: 'api-football:team:541',
    }).shirt.slice(1));
    assert.equal(actor.group.userData.faceStyle, null);
    assert.equal(actor.group.userData.visualPresetStatus, 'unverified-team-uniform-prototype');
  } finally { actor.dispose(); }
});
