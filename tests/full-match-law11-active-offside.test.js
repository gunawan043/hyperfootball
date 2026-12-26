import test from 'node:test';
import assert from 'node:assert/strict';
import {
  opponentTouchOffsideDecision,offsideInterferenceDecision,
} from '../src/full-match-rules.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const STEP=1/60;
const create=()=>{
  const sim=new FullMatchSimulation({localMultiplayer:true});
  sim.start();
  const passer=sim._outfield('home')[0];
  const receiver=sim._outfield('home').find(p=>p.id!==passer.id);
  const defender=sim._outfield('away')[0];
  passer.x=0;passer.z=6;receiver.x=0;receiver.z=35;
  for(const p of sim._team('away'))p.z=-12;
  sim.state.ball.owner=passer.id;
  sim.state.ball.x=passer.x;sim.state.ball.z=passer.z;
  assert.equal(sim._pass(passer,receiver.id),true);
  assert.equal(sim.state.offsidePending?.receiverId,receiver.id);
  sim._kickLock=0;
  defender.x=2;defender.z=17;
  sim.state.ball.x=defender.x;sim.state.ball.z=defender.z;
  return {sim,passer,receiver,defender};
};

test('Law 11 distinguishes deliberate play, accidental deflection and deliberate save',()=>{
  const pending={side:'home',receiverId:'h5'};
  const defender={team:'away'};
  assert.deepEqual(opponentTouchOffsideDecision({pending,defender,kind:'deliberate-play'}),
    {valid:true,reset:true,reason:'defender-deliberate-play'});
  for(const kind of ['deflection','deliberate-save'])
    assert.deepEqual(opponentTouchOffsideDecision({pending,defender,kind}),
      {valid:true,reset:false,reason:kind});
  assert.equal(opponentTouchOffsideDecision({pending:null,defender,kind:'deflection'}).valid,false);
  assert.equal(opponentTouchOffsideDecision({pending,defender:{team:'home'},kind:'deflection'}).valid,false);
  assert.throws(()=>opponentTouchOffsideDecision({pending,defender,kind:'guess'}),TypeError);
});

test('Defending deliberate play resets offside even if the ball reaches a formerly offside attacker',()=>{
  const {sim,receiver,defender}=create();
  const outcome=sim.observeDefenderContact(defender.id,{kind:'deliberate-play'});
  assert.deepEqual(outcome,{observed:true,reset:true,reason:'defender-deliberate-play'});
  assert.equal(sim.state.offsidePending,null);
  assert.equal(sim.state.ball.lastTouched,defender.id);
  sim.state.ball.x=receiver.x;sim.state.ball.z=receiver.z;
  sim._claimBall();
  assert.equal(sim.state.ball.owner,receiver.id);
  assert.equal(sim.state.phase,'playing');
  assert.equal(sim.state.stats.home.offsides,0);
});

test('Accidental defender deflection and deliberate SAVE do not erase active offside',()=>{
  for(const kind of ['deflection','deliberate-save']){
    const {sim,receiver,defender}=create();
    assert.equal(sim.observeDefenderContact(defender.id,{kind}).reset,false);
    assert.equal(sim.state.offsidePending.receiverId,receiver.id);
    sim.state.ball.x=receiver.x;sim.state.ball.z=receiver.z;
    sim._claimBall();
    assert.equal(sim.state.restart.type,'offside');
    assert.equal(sim.state.restart.side,'away');
    assert.equal(sim.state.stats.home.offsides,1);
    assert.deepEqual(sim.state.restart.spot,{x:receiver.x,z:receiver.z},
      'Law 11 free kick is taken where player became actively involved');
  }
});

test('Observing a mere nearby defender without contact does not invalidate a pass',()=>{
  const {sim,defender}=create();
  defender.x=30;defender.z=-40;
  const before=structuredClone(sim.state);
  assert.equal(sim.observeDefenderContact(defender.id,{kind:'deliberate-play'}).observed,false);
  assert.deepEqual(sim.state,before);
});

test('Offside player interfering with opponent can be penalised before touching the ball',()=>{
  const {sim,receiver,defender}=create();
  receiver.x=0;receiver.z=19;
  defender.x=.3;defender.z=19;
  sim.state.ball.x=0;sim.state.ball.z=19.5;
  assert.deepEqual(sim.observeOffsideInterference(receiver.id,{
    opponentId:defender.id,kind:'challenge',impacted:true,
  }),{offence:true,reason:'challenge'});
  assert.equal(sim.state.phase,'stoppage');
  assert.equal(sim.state.restart.type,'offside');
  assert.deepEqual(sim.state.restart.spot,{x:receiver.x,z:receiver.z});
  assert.equal(sim.state.stats.home.offsides,1);
});

test('Position alone, missed challenge and opponent-independent action are not offside offences',()=>{
  for(const change of [
    {impacted:false},
    {impacted:true,far:true},
    {impacted:true,wrong:true},
  ]){
    const {sim,receiver,defender}=create();
    receiver.x=0;receiver.z=19;
    defender.x=change.far?15:0.5;defender.z=19;
    sim.state.ball.x=receiver.x;sim.state.ball.z=receiver.z;
    const attempt=sim.observeOffsideInterference(change.wrong?defender.id:receiver.id,{
      opponentId:change.wrong?receiver.id:defender.id,kind:'challenge',impacted:change.impacted,
    });
    assert.equal(attempt.offence,false);
    assert.equal(sim.state.phase,'playing');
    assert.equal(sim.state.stats.home.offsides,0);
    assert.ok(sim.state.offsidePending);
  }
});

test('Defender touch and offside decisions remain deterministic at 30 Hz and 60 Hz',()=>{
  const a=create(),b=create();
  a.sim.observeDefenderContact(a.defender.id,{kind:'deflection'});
  b.sim.observeDefenderContact(b.defender.id,{kind:'deflection'});
  // Avoid incidental player claim while checking fixed-step state.
  a.sim._kickLock=2;b.sim._kickLock=2;
  for(let t=0;t<24;t++){
    a.sim.step(STEP*2,{});
    b.sim.step(STEP,{});
    b.sim.step(STEP,{});
  }
  assert.deepEqual(a.sim.state,b.sim.state);
});
