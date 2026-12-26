import test from 'node:test';
import assert from 'node:assert/strict';
import {checkOffside,evaluateTackle,applyCard,checkSubstitution,FULL_RULES}
  from '../src/full-match-rules.js';
const point=(id,z,team='home',x=0)=>({id,z,x,team});
const fixture=()=>{
  const passer=point('home-A',0),receiver=point('home-B',20);
  const defenders=[point('away-GK',36,'away'),point('away-CB',12,'away'),
    point('away-CB2',9,'away')];
  return {passer,receiver,defenders,ball:{x:0,z:0},direction:1};
};

test('E2 flags offside at moment of pass only when beyond ball and second-last opponent',()=>{
  const f=fixture();
  const decision=checkOffside(f);
  assert.equal(decision.offside,true);
  assert.equal(decision.line,12);
  assert.equal(decision.playerId,'home-B');
  assert.deepEqual(decision.spot,{x:0,z:20});
  assert.equal(checkOffside({...f,receiver:point('home-B',12)}).offside,false);
  assert.equal(checkOffside({...f,receiver:point('home-B',-5)}).offside,false);
  assert.equal(checkOffside({...f,ball:{x:0,z:21}}).offside,false);
  assert.equal(checkOffside({...f,receiver:point('home-B',0)}).reason,'own-half');
});

test('E2 applies no-offside restarts and correctly reverses second-half direction',()=>{
  for(const restart of ['throw-in','corner','goal-kick'])
    assert.deepEqual(checkOffside({...fixture(),restart}),
      {offside:false,reason:'restart-exemption'});
  const f=fixture(), reversed={
    passer:{...f.passer,z:-2},
    receiver:{...f.receiver,z:-20},
    ball:{x:0,z:-1},
    defenders:f.defenders.map(x=>({...x,z:-x.z})),
    direction:-1,
  };
  assert.equal(checkOffside(reversed).offside,true);
  assert.equal(checkOffside({...reversed,receiver:{...reversed.receiver,z:-12}}).offside,false);
  assert.throws(()=>checkOffside({...f,defenders:[f.defenders[0]]}),TypeError);
});

test('E2 distinguishes fair tackles, distant contact, and dangerous penalty foul',()=>{
  const base={tackler:point('defender',41,'away'),
    victim:point('attacker',41.6,'home'),ball:{x:0,z:41.6},
    attackDirection:1};
  assert.equal(evaluateTackle({...base,playedBall:true,force:.4}).foul,false);
  assert.equal(evaluateTackle({...base,tackler:{...base.tackler,x:10}}).foul,false);
  const clean=evaluateTackle({...base,force:.5,playedBall:false});
  assert.equal(clean.foul,true);
  assert.equal(clean.type,'penalty');
  assert.equal(clean.awardedTo,'home');
  const reckless=evaluateTackle({...base,force:.82,fromBehind:true});
  assert.equal(reckless.card,'red');
  const outside=evaluateTackle({...base,victim:{...base.victim,z:5},tackler:{...base.tackler,z:5},force:.5});
  assert.equal(outside.type,'direct-free-kick');
});

test('E2 a second caution sends the player off and straight red cannot be reversed',()=>{
  const first=applyCard({},'yellow');
  assert.deepEqual({yellow:first.yellow,red:first.red,sentOff:first.sentOff},{yellow:1,red:false,sentOff:false});
  const second=applyCard(first,'yellow');
  assert.equal(second.yellow,2);
  assert.equal(second.red,true);
  assert.equal(second.reason,'second-yellow');
  assert.equal(applyCard(second,null).red,true);
  assert.equal(applyCard({},'red').reason,'straight-red');
  assert.throws(()=>applyCard({},'blue'),TypeError);
});

test('E2 legal substitutions require stoppage and respect five subs and three windows',()=>{
  const args={phase:'stoppage',side:'home',offId:'h1',onId:'h12',
    active:['h1','h2'],bench:['h12'],sentOff:[],substitutions:0,windowsUsed:0};
  assert.deepEqual(checkSubstitution(args),
    {allowed:true,reason:'accepted',consumesWindow:true});
  assert.equal(checkSubstitution({...args,phase:'playing'}).reason,'not-a-stoppage');
  assert.equal(checkSubstitution({...args,substitutions:5}).reason,'substitution-limit');
  assert.equal(checkSubstitution({...args,windowsUsed:3}).reason,'window-limit');
  assert.equal(checkSubstitution({...args,windowsUsed:3,phase:'halftime'}).allowed,true);
  assert.equal(checkSubstitution({...args,windowsUsed:3,windowAlreadyOpen:true}).allowed,true);
  assert.equal(checkSubstitution({...args,sentOff:['h1']}).reason,'sent-off-player');
  assert.equal(checkSubstitution({...args,onId:'h2'}).reason,'not-on-field-and-bench');
  assert.equal(FULL_RULES.substitutionWindows,3);
});
