import test from 'node:test';
import assert from 'node:assert/strict';
import {FULL_FIELD} from '../src/full-match-formations.js';
import {
  goalkeeperHandDecision,evaluateHandball,indirectKickSpot,
} from '../src/full-match-rules.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const F=FULL_FIELD, STEP=1/60;
const other=side=>side==='home'?'away':'home';
const dir=(side,half)=>(side==='home'?1:-1)*(half===2?-1:1);
const boot=(localMultiplayer=true)=>{const s=new FullMatchSimulation({localMultiplayer});s.start();return s;};
const keeperOf=(s,side)=>s._team(side).find(p=>p.role==='keeper');
function placeKeeperInBox(sim,side){
  const gk=keeperOf(sim,side);
  gk.x=0;gk.z=-dir(side,sim.state.period)*(F.length/2-3);
  return gk;
}
function positionBallOn(sim,p){
  sim.state.ball.owner=null;
  sim.state.ball.x=p.x;sim.state.ball.z=p.z;sim.state.ball.y=F.ballRadius;
  sim.state.ball.vx=sim.state.ball.vz=0;sim._kickLock=0;
}
function teamPassToKeeper(sim,side,{throwIn=false,intendedKeeper=true}={}){
  const keeper=placeKeeperInBox(sim,side);
  let passer=sim._outfield(side).find(p=>p.id!==sim._selected(side)?.id)
    ||sim._outfield(side)[0];
  if(throwIn){
    sim._stop('throw-in',side,{x:side==='home'?F.width/2-1:-F.width/2+1,z:0},'Throw-in');
    assert.equal(sim.continuePlay(),true);
    passer=sim._actor(sim.state.ball.owner);
  }else{
    sim.state.ball.owner=passer.id;
    sim.state.ball.x=passer.x;sim.state.ball.z=passer.z;
    sim.state.ball.lastTouched=passer.id;
  }
  const receiver=intendedKeeper?keeper:sim._outfield(side).find(p=>p.id!==passer.id);
  assert.equal(sim._pass(passer,receiver.id),true);
  assert.equal(sim.state.ballDelivery.team,side);
  positionBallOn(sim,keeper);
  sim._claimBall();
  assert.equal(sim.state.ball.owner,keeper.id);
  return keeper;
}

test('Law 13 puts keeper indirect free kicks on the goal-area line, respecting second-half orientation',()=>{
  for(const side of ['home','away']){
    for(const half of [1,2]){
      const d=dir(side,half);
      assert.deepEqual(indirectKickSpot({
        spot:{x:2,z:-d*(F.length/2-2)},defendingSide:side,period:half,field:F,
      }),{x:2,z:-d*(F.length/2-F.goalAreaDepth)});
      assert.deepEqual(indirectKickSpot({
        spot:{x:15,z:-d*(F.length/2-2)},defendingSide:side,period:half,field:F,
      }),{x:15,z:-d*(F.length/2-2)},'outside goal area width: keep actual location');
    }
  }
});

test('Law 12: back-pass is about deliberate kick TO keeper; untargeted team passes remain legal',()=>{
  for(const side of ['home','away']){
    const gk={id:'keeper-'+side,role:'keeper',team:side,
      x:0,z:-dir(side,1)*(F.length/2-3)};
    const base={keeper:gk,period:1,field:F};
    assert.equal(goalkeeperHandDecision(base).allowed,true);
    let v=goalkeeperHandDecision({...base,delivery:{
      kind:'deliberate-kick',team:side,intendedKeeperId:gk.id,
    }});
    assert.equal(v.allowed,false);
    assert.equal(v.reason,'deliberate-teammate-kick');
    assert.equal(v.type,'indirect-free-kick');
    assert.equal(v.awardedTo,other(side));
    assert.equal(v.spot.z,-dir(side,1)*(F.length/2-F.goalAreaDepth));
    assert.equal(goalkeeperHandDecision({...base,delivery:{
      kind:'deliberate-kick',team:side,intendedKeeperId:'another-player',
    }}).allowed,true);
    assert.equal(goalkeeperHandDecision({...base,delivery:{
      kind:'deliberate-kick',team:other(side),intendedKeeperId:gk.id,
    }}).allowed,true);
    assert.equal(goalkeeperHandDecision({...base,delivery:{
      kind:'throw-in',team:side,
    }}).reason,'direct-teammate-throw-in');
    assert.equal(goalkeeperHandDecision({...base,releasedOwnHands:true}).reason,
      'second-hand-touch-after-release');
    const outside=goalkeeperHandDecision({...base,keeper:{...gk,z:0}});
    assert.equal(outside.type,'direct-free-kick');
    assert.equal(outside.awardedTo,other(side));
  }
});

test('A deliberately kicked pass to either keeper is trapped by FEET; a later hand touch awards IFK without card',()=>{
  for(const side of ['home','away'])for(const localMultiplayer of [false,true]){
    const sim=boot(localMultiplayer);
    const keeper=teamPassToKeeper(sim,side);
    assert.equal(sim.state.keeperControl.hands,false);
    assert.equal(sim.state.keeperFootRestriction.reason,'deliberate-teammate-kick');
    const outcome=sim.observeHandContact(keeper.id);
    assert.equal(outcome.offence,true);
    assert.equal(outcome.type,'indirect-free-kick');
    assert.equal(sim.state.restart.side,other(side));
    assert.equal(sim.state.restart.spot.z,
      -dir(side,1)*(F.length/2-F.goalAreaDepth));
    assert.equal(sim.state.stats[side].yellows,0);
    assert.equal(keeper.discipline.yellow,0);
    assert.equal(sim.state.ball.owner,null);
    assert.equal(sim.state.keeperFootRestriction,null);
  }
});

test('Direct teammate throw-in similarly prohibits keeper hands, even when the throw targeted an outfielder',()=>{
  for(const intendedKeeper of [false,true]){
    const sim=boot(),side='home';
    const keeper=teamPassToKeeper(sim,side,{throwIn:true,intendedKeeper});
    assert.equal(sim.state.keeperControl.hands,false);
    assert.equal(sim.state.keeperFootRestriction.reason,'direct-teammate-throw-in');
    assert.equal(sim.observeHandContact(keeper.id).type,'indirect-free-kick');
  }
});

test('Goalkeeper may catch a teammate pass mistakenly arriving to keeper when aimed at someone else',()=>{
  for(const side of ['home','away']){
    const sim=boot(),keeper=teamPassToKeeper(sim,side,{intendedKeeper:false});
    assert.equal(sim.state.keeperControl.hands,true);
    assert.equal(sim.state.keeperFootRestriction,null);
    assert.equal(sim.state.phase,'playing');
    assert.equal(sim.state.stats[side].fouls,0);
  }
});

test('Keeper releasing from hands cannot immediately catch again until another athlete touches ball',()=>{
  const sim=boot();
  const keeper=placeKeeperInBox(sim,'home');
  positionBallOn(sim,keeper);
  sim._claimBall();
  assert.equal(sim.state.keeperControl.hands,true);
  const teammate=sim._outfield('home')[0];
  assert.equal(sim._pass(keeper,teammate.id),true);
  assert.equal(sim.state.keeperHandsReleased,keeper.id);
  positionBallOn(sim,keeper);sim._claimBall();
  assert.equal(sim.state.keeperControl.hands,false);
  assert.equal(sim.state.keeperFootRestriction.reason,'second-hand-touch-after-release');
  assert.equal(sim.observeHandContact(keeper.id).type,'indirect-free-kick');

  const next=boot();
  const nextKeeper=placeKeeperInBox(next,'home');
  positionBallOn(next,nextKeeper);next._claimBall();
  const teammate2=next._outfield('home')[0];
  next._pass(nextKeeper,teammate2.id);
  positionBallOn(next,teammate2);next._claimBall();
  assert.equal(next.state.keeperHandsReleased,null,'another athlete touch ends re-handling prohibition');
  positionBallOn(next,nextKeeper);next._claimBall();
  assert.equal(next.state.keeperControl.hands,true);
});

test('A keeper may control ball with feet OUTSIDE own area then catch after entering own box if no team back-pass',()=>{
  const sim=boot(),keeper=keeperOf(sim,'home');
  keeper.x=0;keeper.z=0;
  positionBallOn(sim,keeper);sim._claimBall();
  assert.equal(sim.state.keeperControl.hands,false);
  assert.equal(sim.state.keeperFootRestriction,null);
  keeper.z=-F.length/2+6;
  const r=sim.observeHandContact(keeper.id);
  assert.equal(r.offence,false);
  assert.equal(sim.state.keeperControl.hands,true);
  assert.equal(sim.state.phase,'playing');
});

test('Keeper attempting hands OUTSIDE own penalty area concedes direct free kick',()=>{
  const sim=boot(),keeper=keeperOf(sim,'home');
  keeper.x=0;keeper.z=0;positionBallOn(sim,keeper);
  const r=sim.observeHandContact(keeper.id);
  assert.equal(r.offence,true);
  assert.equal(r.type,'direct-free-kick');
  assert.equal(sim.state.restart.side,'away');
  assert.equal(sim.state.stats.home.fouls,1);
});

test('Outfield: natural accidental arm contact is ignored, unnatural arms and deliberate contact are fouls',()=>{
  for(const side of ['home','away'])for(const half of [1,2]){
    const attacker={id:'p',team:side,role:'outfield',x:0,z:-dir(side,half)*(F.length/2-7)};
    const base={player:attacker,field:F,period:half};
    assert.equal(evaluateHandball(base).foul,false);
    assert.equal(evaluateHandball({...base,unnaturalArm:true}).type,'penalty');
    assert.equal(evaluateHandball({...base,deliberate:true}).awardedTo,other(side));
    assert.equal(evaluateHandball({...base,immediateScorer:true}).foul,true);
    assert.equal(evaluateHandball({...base,player:{...attacker,z:0},deliberate:true}).type,
      'direct-free-kick');
    assert.equal(evaluateHandball({...base,player:{...attacker,role:'keeper'}}).foul,false);
  }
  const sim=boot(),defender=sim._outfield('home')[0];
  defender.x=0;defender.z=-F.length/2+7;
  sim.state.ball.owner=defender.id;sim.state.ball.x=defender.x;sim.state.ball.z=defender.z;
  const ignored=sim.observeHandContact(defender.id);
  assert.equal(ignored.offence,false);
  assert.equal(sim.state.phase,'playing');
  const penalty=sim.observeHandContact(defender.id,{unnaturalArm:true});
  assert.equal(penalty.offence,true);
  assert.equal(penalty.type,'penalty');
  assert.equal(sim.state.restart.side,'away');
  assert.equal(sim.state.stats.home.fouls,1);
  assert.equal(sim.state.stats.home.yellows,0);
});

test('Law 12 hand contact decisions preserve fixed-step determinism at 30 and 60 Hz',()=>{
  const a=boot(),b=boot();
  const ga=teamPassToKeeper(a,'home'),gb=teamPassToKeeper(b,'home');
  assert.equal(ga.id,gb.id);
  for(let n=0;n<32;n++){
    a.step(1/30,{});
    b.step(STEP,{});
    b.step(STEP,{});
  }
  assert.deepEqual(a.state,b.state);
  assert.equal(a.state.stats.home.passes,b.state.stats.home.passes);
});
