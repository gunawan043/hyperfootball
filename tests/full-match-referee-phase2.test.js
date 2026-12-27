import test from 'node:test';
import assert from 'node:assert/strict';
import {FULL_FIELD} from '../src/full-match-formations.js';
import {assessFoulOpportunity,decideOpportunityCard}
  from '../src/full-match-rules.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const foul=(type='penalty',card=null)=>({foul:true,type,card});
const dogso={kind:'dogso'};
const spa={kind:'spa'};

test('Law 12: DOGSO penalty ball attempt is yellow, but deliberate non-ball offence is red',()=>{
  assert.deepEqual(decideOpportunityCard({
    decision:foul(),opportunity:dogso,attemptToPlayBall:true,
  }),{card:'yellow',reason:'dogso-penalty-genuine-ball-challenge'});
  assert.equal(decideOpportunityCard({
    decision:foul(),opportunity:dogso,attemptToPlayBall:false,
  }).card,'red');
  assert.equal(decideOpportunityCard({
    decision:foul('direct-free-kick'),opportunity:dogso,attemptToPlayBall:true,
  }).card,'red','the penalty-area exception must not affect outside fouls');
});

test('Law 12: SPA penalty exception applies only to a genuine ball challenge',()=>{
  assert.equal(decideOpportunityCard({
    decision:foul(),opportunity:spa,attemptToPlayBall:true,
  }).card,null);
  assert.equal(decideOpportunityCard({
    decision:foul(),opportunity:spa,attemptToPlayBall:false,
  }).card,'yellow');
  assert.equal(decideOpportunityCard({
    decision:foul('direct-free-kick'),opportunity:spa,attemptToPlayBall:true,
  }).card,'yellow');
});

test('independent reckless and excessive-force sanctions are never downgraded',()=>{
  assert.equal(decideOpportunityCard({
    decision:foul('penalty','yellow'),opportunity:spa,attemptToPlayBall:true,
  }).card,'yellow');
  assert.equal(decideOpportunityCard({
    decision:foul('penalty','red'),opportunity:dogso,attemptToPlayBall:true,
  }).card,'red');
  assert.equal(decideOpportunityCard({
    decision:foul('penalty','red'),opportunity:spa,attemptToPlayBall:true,
  }).card,'red');
  assert.equal(decideOpportunityCard({
    decision:{foul:false,card:null},opportunity:dogso,attemptToPlayBall:false,
  }).card,null);
  assert.equal(decideOpportunityCard({
    decision:foul('penalty'),opportunity:{kind:null},attemptToPlayBall:false,
  }).card,null);
  assert.throws(()=>decideOpportunityCard({
    decision:{foul:true,card:'blue'},opportunity:dogso,
  }),TypeError);
});

function createScene(z,{coveringDefenders=1,offenderYellow=0}={}){
  const sim=new FullMatchSimulation({localMultiplayer:true});sim.start();
  const victim=sim._outfield('home').find(p=>p.slot==='ST');
  const offender=sim._outfield('away')[0];
  victim.x=0;victim.z=z;victim.vx=0;victim.vz=3;
  offender.x=.35;offender.z=z;offender.vx=5;offender.vz=0;
  offender.discipline.yellow=offenderYellow;
  for(const p of sim.activePlayers.filter(p=>p.team==='away'&&p.id!==offender.id)){
    p.x=5;p.z=z-8;p.vx=0;p.vz=0;
  }
  const remaining=sim.activePlayers.filter(p=>p.team==='away'&&p.id!==offender.id);
  const keeper=remaining.find(p=>p.role==='keeper');
  keeper.z=z+8;
  if(coveringDefenders>=2){
    const helper=remaining.find(p=>p.role!=='keeper');
    helper.z=z+4;helper.x=3;
  }
  sim.state.ball.owner=victim.id;
  sim.state.ball.lastTouched=victim.id;
  sim.state.ball.x=victim.x;sim.state.ball.z=victim.z;
  sim.state.ball.vx=0;sim.state.ball.vz=0;
  return {sim,victim,offender};
}

test('11v11: genuine DOGSO penalty challenge cautions and preserves 11 on field',()=>{
  const {sim,offender}=createScene(44);
  sim._tackle(offender,{attemptToPlayBall:true});
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(sim.state.restart.side,'home');
  assert.equal(sim.state.stats.away.yellows,1);
  assert.equal(sim.state.stats.away.reds,0);
  assert.equal(offender.discipline.yellow,1);
  assert.equal(offender.active,true);
  assert.equal(sim.state.lastEvent.type,'penalty');
});

test('11v11: non-ball DOGSO penalty foul dismisses the offender',()=>{
  const {sim,offender}=createScene(44);
  sim._tackle(offender,{attemptToPlayBall:false});
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(sim.state.stats.away.reds,1);
  assert.equal(sim.state.stats.away.yellows,0);
  assert.equal(offender.discipline.red,true);
  assert.equal(offender.active,false);
});

test('11v11: second yellow for DOGSO penalty attempt still causes dismissal',()=>{
  const {sim,offender}=createScene(44,{offenderYellow:1});
  sim._tackle(offender,{attemptToPlayBall:true});
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(offender.discipline.yellow,2);
  assert.equal(offender.discipline.red,true);
  assert.equal(sim.state.stats.away.yellows,1);
  assert.equal(sim.state.stats.away.reds,1);
});

test('11v11: inside-box SPA challenge for ball has a penalty but no tactical caution',()=>{
  const {sim,offender}=createScene(39,{coveringDefenders:2});
  assert.equal(assessFoulOpportunity({
    victim:sim._actor(sim.state.ball.owner),offender,
    defenders:sim.activePlayers,field:FULL_FIELD,
    attackDirection:1,controlled:true,
  }).kind,'spa');
  sim._tackle(offender,{attemptToPlayBall:true});
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(offender.discipline.yellow,0);
  assert.equal(sim.state.stats.away.yellows,0);
});

test('11v11: inside-box SPA non-ball foul results in yellow and penalty',()=>{
  const {sim,offender}=createScene(39,{coveringDefenders:2});
  sim._tackle(offender,{attemptToPlayBall:false});
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(offender.discipline.yellow,1);
  assert.equal(sim.state.stats.away.yellows,1);
  assert.equal(sim.state.stats.away.reds,0);
});

test('11v11: outside-box DOGSO still gives straight red for a ball challenge',()=>{
  const {sim,offender}=createScene(34);
  sim._tackle(offender,{attemptToPlayBall:true});
  assert.equal(sim.state.restart.type,'direct-free-kick');
  assert.equal(sim.state.stats.away.reds,1);
  assert.equal(offender.discipline.red,true);
});
