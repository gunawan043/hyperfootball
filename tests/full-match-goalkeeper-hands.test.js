import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_FIELD } from '../src/full-match-formations.js';
import { keeperInsideOwnPenaltyArea, goalkeeperEightSecondCorner }
  from '../src/full-match-rules.js';
import { FullMatchSimulation } from '../src/full-match-simulation.js';

const STEP=1/60;
const other=side=>side==='home'?'away':'home';
const teamDir=(side,period)=>(side==='home'?1:-1)*(period===2?-1:1);
const boot=(options={})=>{
  const sim=new FullMatchSimulation(options);
  sim.start();
  return sim;
};
function catchInBox(sim,side){
  const keeper=sim._team(side).find(p=>p.role==='keeper');
  const dir=teamDir(side,sim.state.period);
  keeper.x=-5;
  keeper.z=-dir*(FULL_FIELD.length/2-7);
  sim.state.ball.owner=null;
  sim.state.ball.x=keeper.x;
  sim.state.ball.z=keeper.z;
  sim.state.ball.y=FULL_FIELD.ballRadius;
  sim.state.ball.vx=0;
  sim.state.ball.vz=0;
  sim._kickLock=0;
  sim._claimBall();
  assert.equal(sim.state.ball.owner,keeper.id);
  return keeper;
}

test('IFAB 2026/27 Law 12: own penalty-area geometry honours both ends and both halves',()=>{
  for(const side of ['home','away']){
    for(const period of [1,2]){
      const dir=teamDir(side,period), z=-dir*(FULL_FIELD.length/2-7);
      const keeper={team:side,role:'keeper',x:0,z};
      const base={keeper,period,field:FULL_FIELD};
      assert.equal(keeperInsideOwnPenaltyArea(base),true);
      assert.equal(keeperInsideOwnPenaltyArea({...base,
        keeper:{...keeper,x:FULL_FIELD.penaltyWidth/2+1}}),false);
      assert.equal(keeperInsideOwnPenaltyArea({...base,
        keeper:{...keeper,z:-dir*(FULL_FIELD.length/2-18)}}),false);
      assert.equal(keeperInsideOwnPenaltyArea({...base,
        keeper:{...keeper,z:dir*(FULL_FIELD.length/2-7)}}),false);
      assert.equal(goalkeeperEightSecondCorner({...base,seconds:8,hands:true}),null,
        'at exactly eight seconds there is no infringement');
      assert.equal(goalkeeperEightSecondCorner({...base,seconds:8.02,hands:false}),null,
        'goal kicks and keeper foot control are not penalised');
      const corner=goalkeeperEightSecondCorner({...base,seconds:8.02,hands:true});
      assert.equal(corner.type,'corner');
      assert.equal(corner.side,other(side));
      assert.equal(corner.spot.z,-dir*(FULL_FIELD.length/2-.5));
      assert.equal(corner.spot.x,FULL_FIELD.width/2-.7);
      const left=goalkeeperEightSecondCorner({...base,
        keeper:{...keeper,x:-5},seconds:9,hands:true});
      assert.equal(left.spot.x,-FULL_FIELD.width/2+.7);
    }
  }
  assert.throws(()=>goalkeeperEightSecondCorner({seconds:-1,hands:true}),RangeError);
  assert.throws(()=>keeperInsideOwnPenaltyArea({keeper:{team:'home',x:NaN,z:0},
    field:FULL_FIELD}),TypeError);
});

test('Goalkeeper open-play catch automatically distributes before eight seconds, both teams and modes',()=>{
  for(const mode of [false,true]){
    for(const side of ['home','away']){
      const sim=boot({localMultiplayer:mode});
      const keeper=catchInBox(sim,side);
      assert.equal(sim.state.keeperControl.keeperId,keeper.id);
      assert.equal(sim.state.keeperControl.hands,true);
      const start={x:keeper.x,z:keeper.z};
      for(let n=0;n<18;n++)sim.step(STEP,{});
      assert.equal(sim.state.ball.owner,keeper.id);
      assert.equal(keeper.x,start.x,'hand-holding keeper must not run with the ball');
      assert.equal(keeper.z,start.z,'hand-holding keeper must not run with the ball');
      assert.equal(sim.state.keeperControl.hands,true);
      assert.equal(sim.state.ball.y,1.15,'held ball is visibly carried above ground');
      for(let n=0;n<150;n++)sim.step(STEP,{});
      assert.ok(sim.state.stats[side].passes>=1,'open-play keeper must distribute with a legal pass');
      assert.equal(sim.state.keeperControl,null,'keeper handling timer clears on release');
      assert.equal(sim.state.phase,'playing');
      assert.equal(sim.state.ball.y,FULL_FIELD.ballRadius);
    }
  }
});

test('A deliberately slow hand-holding goalkeeper concedes a CORNER, not an indirect free kick',()=>{
  for(const side of ['home','away']){
    const sim=boot({localMultiplayer:true,keeperDistributionSeconds:10});
    const keeper=catchInBox(sim,side);
    for(let n=0;n<480;n++)sim.step(STEP,{});
    assert.equal(sim.state.phase,'playing','exactly eight seconds remains legal');
    assert.equal(sim.state.ball.owner,keeper.id);
    sim.step(STEP,{});
    assert.equal(sim.state.phase,'stoppage');
    assert.equal(sim.state.restart.type,'corner');
    assert.equal(sim.state.restart.side,other(side));
    assert.equal(sim.state.restart.spot.x,-FULL_FIELD.width/2+.7);
    assert.equal(sim.state.restart.spot.z,
      -teamDir(side,sim.state.period)*(FULL_FIELD.length/2-.5));
    assert.equal(sim.state.ball.owner,null);
    assert.equal(sim.state.keeperControl,null);
    assert.equal(sim.state.stats[side].fouls,0,'eight-second offence is not a tackle foul');
    assert.equal(sim.state.stats[side].yellows,0,
      'first eight-second offence is not an automatic caution');
    assert.equal(sim.continuePlay(),true);
    assert.equal(sim.state.possessionTeam,other(side));
  }
});

test('A keeper with possession by feet outside their own area cannot be punished by the eight-second hand rule',()=>{
  const sim=boot({localMultiplayer:true,keeperDistributionSeconds:10});
  const keeper=sim._team('home').find(p=>p.role==='keeper');
  keeper.x=0;keeper.z=0;
  sim.state.ball.owner=null;
  sim.state.ball.x=0;sim.state.ball.z=0;
  sim._kickLock=0;
  sim._claimBall();
  assert.equal(sim.state.ball.owner,keeper.id);
  assert.equal(sim.state.keeperControl?.hands,false);
  for(let n=0;n<505;n++)sim.step(STEP,{});
  assert.equal(sim.state.phase,'playing');
  assert.notEqual(sim.state.restart?.type,'corner',
    'a keeper playing with the feet cannot trigger a hand-control sanction');
});

test('Illegal contact on a goalkeeper holding the ball is a free kick for the keeper team',()=>{
  const sim=boot({localMultiplayer:true});
  const keeper=catchInBox(sim,'home');
  const opponent=sim._outfield('away')[0];
  opponent.x=keeper.x+.35;opponent.z=keeper.z+.15;
  sim._tackle(opponent);
  assert.equal(sim.state.phase,'stoppage');
  assert.equal(sim.state.restart.type,'direct-free-kick');
  assert.equal(sim.state.restart.side,'home');
  assert.equal(sim.state.stats.away.fouls,1);
  assert.equal(sim.state.keeperControl,null);
  assert.equal(sim.state.ball.owner,null);
});

test('Keeper distribution and eight-second sanction are identical at 30 Hz vs 60 Hz',()=>{
  for(const delay of [2.4,10]){
    const a=boot({localMultiplayer:true,keeperDistributionSeconds:delay});
    const b=boot({localMultiplayer:true,keeperDistributionSeconds:delay});
    catchInBox(a,'home');
    catchInBox(b,'home');
    for(let n=0;n<260;n++){
      a.step(STEP*2,{});
      b.step(STEP,{});
      b.step(STEP,{});
      if(a.state.phase!=='playing')break;
    }
    assert.deepEqual(a.state,b.state,'keeper decisions and event history must be fixed-step deterministic');
    assert.equal(a.state.phase,delay>8?'stoppage':'playing');
  }
});
