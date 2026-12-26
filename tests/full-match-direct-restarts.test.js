import test from 'node:test';
import assert from 'node:assert/strict';
import {FULL_FIELD} from '../src/full-match-formations.js';
import {directRestartGoalDecision} from '../src/full-match-rules.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const H=FULL_FIELD.length/2;
const other=side=>side==='home'?'away':'home';
const dir=side=>side==='home'?1:-1;
const boot=()=>{const s=new FullMatchSimulation({localMultiplayer:true});s.start();return s;};

function begin(sim,type,side){
  sim._stop(type,side,{x:0,z:dir(side)*(H-3)},'Testing '+type);
  assert.equal(sim.continuePlay(),true);
  return sim._actor(sim.state.ball.owner);
}
function sendBallStraightThroughGoal(sim,side,{own=false}={}){
  // Use the actual ball integration, not a fabricated score or event, while
  // placing a kicked ball close enough to cross the goal line in this step.
  const sign=dir(side)*(own?-1:1);
  sim.state.ball.owner=null;
  sim.state.ball.x=0;sim.state.ball.z=sign*(H-3);
  sim.state.ball.vx=0;sim.state.ball.vz=sign*27;
  sim._ball(.25);
}
const types=['direct-free-kick','goal-kick','corner','throw-in','offside','indirect-free-kick'];

test('Law 13/15/16/17: direct scoring eligibility and own-goal corner rules',()=>{
  for(const type of types){
    for(const side of ['home','away']){
      const toOther=directRestartGoalDecision({type,side,goalFor:side});
      assert.equal(toOther.outcome,
        ['throw-in','offside','indirect-free-kick'].includes(type)?'goal-kick':'goal');
      const own=directRestartGoalDecision({type,side,goalFor:other(side)});
      assert.equal(own.outcome,'corner');
      assert.equal(own.awardedTo,other(side));
    }
  }
  assert.throws(()=>directRestartGoalDecision({type:'penalty',side:'home',goalFor:'home'}),TypeError);
  assert.throws(()=>directRestartGoalDecision({type:'corner',side:'unknown',goalFor:'away'}),TypeError);
});

test('E2 direct goals from throw-in and indirect/offside restarts award a GOAL KICK, not a goal',()=>{
  for(const type of ['throw-in','offside','indirect-free-kick']){
    for(const side of ['home','away']){
      const sim=boot(),taker=begin(sim,type,side);
      assert.equal(sim._shoot(taker),true);
      assert.equal(sim.state.directRestart.type,type);
      sendBallStraightThroughGoal(sim,side);
      assert.deepEqual(sim.state.score,{home:0,away:0});
      assert.equal(sim.state.phase,'stoppage');
      assert.equal(sim.state.restart.type,'goal-kick');
      assert.equal(sim.state.restart.side,other(side));
      assert.equal(sim.state.directRestart,null);
    }
  }
});

test('E2 a direct corner or direct free kick is a valid goal against opponents',()=>{
  for(const type of ['corner','direct-free-kick','goal-kick']){
    for(const side of ['home','away']){
      const sim=boot(),taker=begin(sim,type,side);
      assert.equal(sim._shoot(taker),true);
      sendBallStraightThroughGoal(sim,side);
      assert.equal(sim.state.score[side],1);
      assert.equal(sim.state.score[other(side)],0);
      assert.equal(sim.state.restart.type,'kickoff');
      assert.equal(sim.state.restart.side,other(side));
    }
  }
});

test('E2 a direct OWN GOAL from any of the six restarts becomes a corner for opponents',()=>{
  for(const type of types){
    const sim=boot(),taker=begin(sim,type,'home');
    assert.equal(sim._shoot(taker),true);
    sendBallStraightThroughGoal(sim,'home',{own:true});
    assert.deepEqual(sim.state.score,{home:0,away:0});
    assert.equal(sim.state.restart.type,'corner');
    assert.equal(sim.state.restart.side,'away');
    assert.ok(sim.state.restart.spot.z < 0);
  }
});

test('A genuine teammate touch clears the direct-restart restriction before scoring',()=>{
  for(const type of ['throw-in','offside']){
    const sim=boot(),taker=begin(sim,type,'home');
    const receiver=sim._outfield('home').find(p=>p.id!==taker.id);
    assert.equal(sim._pass(taker,receiver.id),true);
    assert.equal(sim.state.directRestart.type,type);
    sim.state.ball.x=receiver.x;sim.state.ball.z=receiver.z;
    sim._kickLock=0;
    sim._claimBall();
    assert.equal(sim.state.ball.owner,receiver.id);
    assert.equal(sim.state.directRestart,null);
    assert.equal(sim._shoot(receiver),true);
    sendBallStraightThroughGoal(sim,'home');
    assert.equal(sim.state.score.home,1,
      'a teammate touch allows ordinary scoring even after an indirect restart');
  }
});

test('Restart taker touching the ball a second time first is an indirect free-kick foul',()=>{
  for(const type of ['corner','throw-in','goal-kick','offside']){
    const sim=boot(),taker=begin(sim,type,'home');
    const receiver=sim._outfield('home').find(p=>p.id!==taker.id);
    assert.equal(sim._pass(taker,receiver.id),true);
    sim.state.ball.x=taker.x;sim.state.ball.z=taker.z;
    sim._kickLock=0;
    sim._claimBall();
    assert.equal(sim.state.phase,'stoppage');
    assert.equal(sim.state.restart.type,'indirect-free-kick');
    assert.equal(sim.state.restart.side,'away');
    assert.equal(sim.state.directRestart,null);
  }
});

test('Direct-goal and illegal-second-touch outcomes remain fixed-step deterministic',()=>{
  const a=boot(),b=boot();
  const ownerA=begin(a,'corner','home'),ownerB=begin(b,'corner','home');
  a._pass(ownerA,a._outfield('home').find(x=>x.id!==ownerA.id).id);
  b._pass(ownerB,b._outfield('home').find(x=>x.id!==ownerB.id).id);
  for(let t=0;t<35;t++){
    a.step(1/30,{});
    b.step(1/60,{});
    b.step(1/60,{});
    if(a.state.phase!=='playing')break;
  }
  assert.deepEqual(a.state,b.state);
});
