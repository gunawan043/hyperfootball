import test from 'node:test';
import assert from 'node:assert/strict';
import { FullMatchSimulation } from '../src/full-match-simulation.js';

const frame=1/60;
const boot=(localMultiplayer=false)=>{
  const sim=new FullMatchSimulation({localMultiplayer});
  sim.start();
  return sim;
};

const placeAheadOfOffsideLine=(sim,taker,receiver)=>{
  const dir=(taker.team==='home'?1:-1)*(sim.state.period===2?-1:1);
  taker.x=0;taker.z=5*dir;
  receiver.x=0;receiver.z=38*dir;
  sim.state.ball.x=taker.x;sim.state.ball.z=taker.z;
  for(const opponent of sim._team(taker.team==='home'?'away':'home')){
    opponent.z=-9*dir;
  }
};

test('E2 throw-ins and corners exempt only the first direct pass from offside',()=>{
  for(const restartType of ['throw-in','corner']){
    for(const side of ['home','away']){
      const sim=boot(true);
      sim._stop(restartType,side,{x:0,z:0},'set piece');
      assert.equal(sim.continuePlay(),true);
      assert.equal(sim.state.restartOrigin,restartType);
      const taker=sim._actor(sim.state.ball.owner);
      assert.equal(taker.team,side);
      const receiver=sim._outfield(side).find(p=>p.id!==taker.id);
      placeAheadOfOffsideLine(sim,taker,receiver);
      assert.equal(sim._pass(taker,receiver.id),true);
      assert.equal(sim.state.offsidePending,null,side+' '+restartType+' must exempt direct receipt');
      assert.equal(sim.state.restartOrigin,null,'exemption is consumed by first kick');
      sim.state.ball.owner=receiver.id;
      const second=sim._outfield(side).find(p=>p.id!==receiver.id);
      placeAheadOfOffsideLine(sim,receiver,second);
      assert.equal(sim._pass(receiver,second.id),true);
      assert.equal(sim.state.offsidePending?.receiverId,second.id,
        'normal offside must apply after exempted direct receipt');
    }
  }
});

test('E2 goalkeeper actually releases goal kicks for CPU and local human teams',()=>{
  for(const localMultiplayer of [false,true]){
    for(const side of ['home','away']){
      const sim=boot(localMultiplayer);
      const dir=(side==='home'?1:-1);
      sim._stop('goal-kick',side,{x:0,z:-dir*47.5},'Goal kick');
      assert.equal(sim.continuePlay(),true);
      assert.equal(sim.state.phase,'playing');
      assert.equal(sim.state.restartOrigin,'goal-kick');
      const keeper=sim._actor(sim.state.ball.owner);
      assert.equal(keeper?.role,'keeper');
      assert.equal(keeper.team,side);
      const selected=side==='home'?sim.controlled:sim.awayControlled;
      if(localMultiplayer || side==='home')assert.notEqual(selected.id,keeper.id);
      const before={x:keeper.x,z:keeper.z};
      for(let i=0;i<18;i++)sim.step(frame,{});
      assert.equal(sim.state.ball.owner,keeper.id,'keeper retains ball before release');
      assert.equal(keeper.x,before.x,'keeper cannot walk while holding dead ball');
      assert.equal(keeper.z,before.z,'keeper cannot walk while holding dead ball');
      for(let i=0;i<25;i++)sim.step(frame,{});
      assert.equal(sim.state.stats[side].passes,1,'goal kick must leave foot automatically');
      assert.equal(sim.state.ball.owner,null,'ball is in play after goal kick');
      assert.equal(sim.state.restartOrigin,null,'exemption is consumed');
      assert.equal(sim.state.offsidePending,null,'goal kick receiver cannot be penalised for direct offside');
      assert.equal(sim.state.phase,'playing','goal kick cannot deadlock stoppage phase');
      assert.equal(sim.state.ball.lastTouched,keeper.id);
    }
  }
});

test('E2 a saved restart is cleared when a new foul, turnover or shot occurs',()=>{
  const sim=boot(true);
  sim._stop('corner','home',{x:30,z:50},'Corner kick');
  sim.continuePlay();
  assert.equal(sim.state.restartOrigin,'corner');
  const owner=sim._actor(sim.state.ball.owner);
  assert.equal(sim._shoot(owner,0),true);
  assert.equal(sim.state.restartOrigin,null);
  sim._stop('throw-in','away',{x:-33,z:10},'Throw in');
  sim.continuePlay();
  assert.equal(sim.state.restartOrigin,'throw-in');
  sim._stop('offside','home',{x:0,z:12},'Offside');
  assert.equal(sim.state.restartOrigin,null,'new stoppage cannot inherit an earlier exemption');
  sim.reset();
  assert.equal(sim.state.restartOrigin,null);
});

test('E2 the goalkeeper release remains deterministic at 30 and 60 Hz',()=>{
  const a=boot(true),b=boot(true);
  for(const sim of [a,b]){
    sim._stop('goal-kick','home',{x:0,z:-47},'Goal kick');
    sim.continuePlay();
  }
  for(let i=0;i<36;i++){
    a.step(frame*2,{});
    b.step(frame,{});
    b.step(frame,{});
  }
  assert.deepEqual(a.state,b.state);
  assert.equal(a.state.stats.home.passes,1);
  assert.equal(a.state.restartOrigin,null);
});
