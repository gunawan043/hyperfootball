import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_FIELD } from '../src/full-match-formations.js';
import { shouldPlayAdvantage } from '../src/full-match-rules.js';
import { FullMatchSimulation } from '../src/full-match-simulation.js';

const STEP=1/60;
const start=(options={})=>{const sim=new FullMatchSimulation(options);sim.start();return sim;};

function tackleInAttack(sim,{z=29,x=0,force=.55,fromBehind=false}={}){
  const victim=sim._outfield('home').find(p=>p.slot==='ST') || sim._outfield('home').at(-1);
  const tackler=sim._outfield('away')[0];
  victim.x=x;victim.z=z;victim.vx=0;victim.vz=0;
  tackler.x=x+.35;tackler.z=z+(fromBehind?.45:0);tackler.vx=force*9;tackler.vz=0;
  sim.state.ball.owner=victim.id;sim.state.ball.lastTouched=victim.id;
  sim.state.ball.x=x;sim.state.ball.z=z;
  sim.state.ball.vx=0;sim.state.ball.vz=0;
  sim._kickLock=0;
  sim._tackle(tackler);
  return {victim,tackler};
}

function fairSteal(sim,victim){
  const opponent=sim._outfield('away')[1];
  opponent.x=victim.x+.25;opponent.z=victim.z;
  opponent.vx=victim.vx;opponent.vz=victim.vz;
  sim.state.ball.x=victim.x;sim.state.ball.z=victim.z;
  sim._tackle(opponent);
  return opponent;
}

test('Law 5/12: advantage only for non-card foul, victim still in possession with useful attack',()=>{
  const victim={id:'h10',team:'home',x:0,z:29};
  const decision={foul:true,card:null,type:'direct-free-kick',awardedTo:'home'};
  const options={decision,victim,ballOwnerId:'h10',field:FULL_FIELD,direction:1};
  assert.equal(shouldPlayAdvantage(options),true);
  assert.equal(shouldPlayAdvantage({...options,ballOwnerId:'a9'}),false);
  assert.equal(shouldPlayAdvantage({...options,decision:{...decision,card:'yellow'}}),false);
  assert.equal(shouldPlayAdvantage({...options,decision:{...decision,card:'red'}}),false);
  assert.equal(shouldPlayAdvantage({...options,decision:{...decision,type:'penalty'}}),false);
  assert.equal(shouldPlayAdvantage({...options,victim:{...victim,z:5}}),false);
  assert.equal(shouldPlayAdvantage({...options,direction:-1}),false);
  assert.equal(shouldPlayAdvantage({...options,decision:{...decision,foul:false}}),false);
});

test('A minor attack-side contact foul plays on, and original position is restored if possession lost',()=>{
  const sim=start({localMultiplayer:true});
  const {victim}=tackleInAttack(sim);
  assert.equal(sim.state.phase,'playing');
  assert.equal(sim.state.stats.away.fouls,1);
  assert.equal(sim.state.ball.owner,victim.id);
  assert.equal(sim.state.advantage.side,'home');
  assert.deepEqual(sim.state.advantage.spot,{x:0,z:29});
  assert.equal(sim.state.lastEvent.type,'advantage');
  fairSteal(sim,victim);
  assert.equal(sim.state.phase,'stoppage');
  assert.equal(sim.state.restart.type,'direct-free-kick');
  assert.equal(sim.state.restart.side,'home');
  assert.deepEqual(sim.state.restart.spot,{x:0,z:29});
  assert.equal(sim.state.advantage,null);
  assert.equal(sim.state.stats.away.fouls,1,'the foul is not counted twice on recall');
});

test('Advantage expires after 2.5 simulation seconds if the attack retains possession',()=>{
  const sim=start({localMultiplayer:true});
  const {victim}=tackleInAttack(sim);
  for(let i=0;i<154;i++)sim.step(STEP,{});
  assert.equal(sim.state.advantage,null);
  assert.equal(sim.state.phase,'playing');
  assert.ok(sim.state.events.some(e=>e.type==='advantage-realised'));
  fairSteal(sim,victim);
  assert.equal(sim.state.phase,'playing','expired advantage cannot recall old offence');
  assert.equal(sim.state.stats.away.fouls,1);
});

test('A real shot completes advantage so a later save cannot roll back the shooting chance',()=>{
  const sim=start({localMultiplayer:true});
  const {victim}=tackleInAttack(sim);
  assert.equal(sim._shoot(victim,0),true);
  assert.equal(sim.state.advantage,null);
  assert.equal(sim.state.stats.home.shots,1);
  sim._stop('goal-kick','away',{x:0,z:47},'Save and out');
  assert.equal(sim.state.restart.type,'goal-kick');
});

test('Penalty-area fouls, red cards and non-promising fouls are whistled immediately',()=>{
  for(const [z,force,reason] of [[44,.55,'penalty'],[29,.9,'dangerous'],[8,.55,'own-half']]){
    const sim=start({localMultiplayer:true});
    const {tackler}=tackleInAttack(sim,{z,force,fromBehind:reason==='dangerous'});
    assert.equal(sim.state.phase,'stoppage',reason);
    assert.equal(sim.state.advantage,null,reason);
    assert.equal(sim.state.restart.side,'home');
    if(reason==='penalty')assert.equal(sim.state.restart.type,'penalty');
    else assert.equal(sim.state.restart.type,'direct-free-kick');
    if(reason==='dangerous')assert.equal(tackler.discipline.red,true);
  }
});

test('An early lost opportunity may recall the earlier foul when the ball goes out',()=>{
  const sim=start({localMultiplayer:true});
  tackleInAttack(sim);
  sim._stop('throw-in','away',{x:FULL_FIELD.width/2-.6,z:18},'Out');
  assert.equal(sim.state.restart.type,'direct-free-kick');
  assert.equal(sim.state.restart.side,'home');
  assert.deepEqual(sim.state.restart.spot,{x:0,z:29});
  assert.equal(sim.state.advantage,null);
  const second=start({localMultiplayer:true});
  tackleInAttack(second);
  second._stop('kickoff','away',{x:0,z:0},'Goal for home');
  assert.equal(second.state.restart.type,'kickoff',
    'a goal scored during advantage must stand');
});

test('Advantage, recall and referee events are fixed-step deterministic at 30 vs 60 Hz',()=>{
  const a=start({localMultiplayer:true}),b=start({localMultiplayer:true});
  tackleInAttack(a);
  tackleInAttack(b);
  for(let i=0;i<42;i++){
    a.step(STEP*2,{});
    b.step(STEP,{});
    b.step(STEP,{});
  }
  assert.deepEqual(a.state,b.state);
  const leftVictim=a._actor(a.state.ball.owner),rightVictim=b._actor(b.state.ball.owner);
  assert.ok(leftVictim&&rightVictim);
  fairSteal(a,leftVictim);
  fairSteal(b,rightVictim);
  assert.deepEqual(a.state,b.state);
  assert.equal(a.state.phase,'stoppage');
});
