import test from 'node:test';
import assert from 'node:assert/strict';
import {FULL_FIELD,FULL_FORMATIONS,FULL_FORMATION_IDS,fullFormation,
  fullFormationPosition,canOccupyFullSlot,chooseFullLineup,validateFullLineup,
  fullMatchSetup,demoFullMatchSetup} from '../src/full-match-formations.js';
import {MatchSimulation} from '../src/match-simulation.js';

test('E1 supports five real 11-player tactical shapes, not fake 5v5 slots',()=>{
  assert.deepEqual(FULL_FORMATION_IDS,['4-3-3','4-4-2','4-2-3-1','4-2-2-2','3-5-2']);
  for(const id of FULL_FORMATION_IDS){
    const preset=fullFormation(id);
    assert.equal(preset.spots.length,11,id);
    assert.equal(new Set(preset.spots.map(p=>p.slot)).size,11,id);
    assert.equal(preset.spots.filter(p=>p.slot==='GK').length,1,id);
    for(const p of preset.spots){
      const first=fullFormationPosition(p.slot,id,1);
      const other=fullFormationPosition(p.slot,id,-1);
      assert.equal(first.z,-other.z);
      assert.equal(first.x,other.x);
      assert.ok(Math.abs(first.x)<FULL_FIELD.width/2 && Math.abs(first.z)<FULL_FIELD.length/2);
    }
  }
  assert.throws(()=>fullFormation('diamond'),RangeError);
  assert.throws(()=>fullFormationPosition('GK','4-3-3',0),RangeError);
  assert.ok(Object.isFrozen(FULL_FORMATIONS['4-3-3'].spots));
});

test('E1 creates a validated 11v11 snapshot with separate bench and no invented OVR',()=>{
  const setup=demoFullMatchSetup();
  assert.equal(setup.schemaVersion,2);
  assert.equal(setup.format,'11v11');
  assert.equal(setup.field.length,105);
  assert.equal(setup.field.width,68);
  assert.notEqual(setup.teams.home.id,setup.teams.away.id);
  for(const side of ['home','away']){
    const team=setup.teams[side];
    assert.equal(team.starters.length,11);
    assert.equal(team.bench.length,6);
    assert.equal(team.starters.filter(p=>p.slot==='GK').length,1);
    assert.equal(new Set(team.starters.map(p=>p.id)).size,11);
    assert.ok(team.starters.every(p=>!Object.hasOwn(p,'overall')));
    assert.ok(team.bench.every(p=>!team.starters.some(p2=>p2.id===p.id)));
  }
  assert.equal(Object.isFrozen(setup.teams.home.starters),true);
  assert.equal(Object.isFrozen(setup.teams.away.bench),true);
});

test('E1 each formation yields eleven eligible unique athletes',()=>{
  const demo=demoFullMatchSetup();
  const club={
    id:'prototype:abc',name:'FOOTBALL TEST',
    players:[...demo.teams.home.starters,...demo.teams.home.bench].map(p=>({
      id:p.id,primaryPosition:p.primaryPosition,positionGroup:p.primaryPosition==='GK'?'goalkeeper':undefined,
    })),
  };
  for(const preset of FULL_FORMATION_IDS){
    const picked=chooseFullLineup(club,preset);
    assert.equal(new Set(Object.values(picked)).size,11);
    assert.deepEqual(validateFullLineup(club,picked,preset),{valid:true,errors:[]});
  }
  assert.equal(canOccupyFullSlot(club.players[0],'GK'),true);
  assert.equal(canOccupyFullSlot(club.players[0],'ST'),false);
});

test('E1 rejects duplicate, goalie shortage, forged player and overlapping club IDs',()=>{
  const setup=demoFullMatchSetup();
  const home={id:setup.teams.home.id,name:'home',players:setup.teams.home.starters.map(p=>({...p}))};
  const away={id:setup.teams.away.id,name:'away',players:setup.teams.away.starters.map(p=>({...p}))};
  assert.throws(()=>fullMatchSetup({home,away,homeLineup:{GK:'forged'}}),TypeError);
  const noKeeper={...home,players:home.players.filter(p=>p.primaryPosition!=='GK')};
  assert.throws(()=>chooseFullLineup(noKeeper),RangeError);
  const duplicate={...home,players:[home.players[0],home.players[0],...home.players.slice(1)]};
  assert.equal(validateFullLineup(duplicate,chooseFullLineup(home),'4-3-3').valid,false);
  assert.throws(()=>fullMatchSetup({home,away:{...away,id:home.id}}),TypeError);
  const stolen={...away,players:away.players.map((p,i)=>i===0?{...p,id:home.players[0].id}:p)};
  assert.throws(()=>fullMatchSetup({home,away:stolen}),TypeError);
});

test('E1 blocks duplicate IDs anywhere on either 11v11 bench before kickoff',()=>{
  const setup=demoFullMatchSetup();
  const home={id:setup.teams.home.id,name:'home',
    players:[...setup.teams.home.starters,...setup.teams.home.bench].map(p=>({...p}))};
  const away={id:setup.teams.away.id,name:'away',
    players:[...setup.teams.away.starters,...setup.teams.away.bench].map(p=>({...p}))};
  const unaffected=fullMatchSetup({home,away});
  assert.equal(unaffected.teams.home.starters.length,11);
  assert.equal(unaffected.teams.away.starters.length,11);
  const source=JSON.stringify({home,away});
  const overlap={...away,players:away.players.map((p,i)=>
    i===away.players.length-1?{...p,id:home.players.at(-1).id}:p)};
  assert.throws(()=>fullMatchSetup({home,away:overlap}),
    /Duplicate or invalid player ID/);
  const intra={...home,players:home.players.map((p,i)=>
    i===home.players.length-1?{...p,id:home.players[0].id}:p)};
  assert.throws(()=>fullMatchSetup({home:intra,away}),
    /Duplicate or invalid player ID/);
  assert.equal(JSON.stringify({home,away}),source,
    'rejected match setup must never alter original teams');
});

test('E1 never mutates or replaces the existing 5v5 match simulator',()=>{
  const sim=new MatchSimulation();
  sim.start();
  assert.equal(sim.state.players.length,10);
  assert.equal(sim.state.field.width,48);
  assert.equal(sim.state.field.length,72);
  assert.equal(sim.state.mode,'match');
  assert.equal(sim.state.players.filter(p=>p.team==='home').length,5);
});
