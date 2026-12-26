import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_FIELD } from '../src/full-match-formations.js';
import { assessFoulOpportunity } from '../src/full-match-rules.js';
import { FullMatchSimulation } from '../src/full-match-simulation.js';

const athlete=(id,team,x,z)=>({id,team,x,z,vz:team==='home'?3:0,active:true,discipline:{red:false}});
const scene=(z=34,defenderCount=1)=>({
  victim:athlete('h9','home',0,z),
  offender:athlete('a4','away',.3,z),
  defenders:[
    ...Array.from({length:defenderCount},(_,i)=>athlete('a'+(i+10),'away',i*3,z+4)),
    athlete('a3','away',5,z-6),
  ],
  field:FULL_FIELD,attackDirection:1,controlled:true,
});

test('DOGSO: central attacker near goal with no more than one other defender ahead',()=>{
  assert.equal(assessFoulOpportunity(scene()).kind,'dogso');
  assert.equal(assessFoulOpportunity({...scene(),controlled:false}).kind,null);
  assert.equal(assessFoulOpportunity({...scene(),defenders:[]}).kind,null);
  assert.equal(assessFoulOpportunity(scene(34,4)).kind,null);
  assert.equal(assessFoulOpportunity({...scene(),victim:athlete('h9','home',28,34)}).kind,null);
});

test('SPA: promising attack only when offence location and covering opponents support it',()=>{
  assert.equal(assessFoulOpportunity(scene(15,2)).kind,'spa');
  assert.equal(assessFoulOpportunity(scene(0,2)).kind,null);
  assert.equal(assessFoulOpportunity(scene(15,5)).kind,null);
  assert.equal(assessFoulOpportunity({...scene(15,2),attackDirection:-1}).kind,null);
});

function arrange(sim,z){
  const victim=sim._outfield('home').find(p=>p.slot==='ST');
  const offender=sim._outfield('away')[0];
  victim.x=0;victim.z=z;victim.vx=0;victim.vz=3;
  offender.x=.35;offender.z=z;offender.vx=5;offender.vz=0;
  for(const p of sim.activePlayers.filter(p=>p.team==='away'&&p.id!==offender.id)){
    p.x=5;p.z=z-8;p.vx=0;p.vz=0;
  }
  const keeper=sim.activePlayers.find(p=>p.team==='away'&&p.role==='keeper');
  keeper.z=z+8;
  sim.state.ball.owner=victim.id;
  sim.state.ball.lastTouched=victim.id;
  sim.state.ball.x=victim.x;sim.state.ball.z=victim.z;
  sim.state.ball.vx=0;sim.state.ball.vz=0;
  return {victim,offender};
}

test('11v11: foul denying clear outside-area chance dismisses offender',()=>{
  const sim=new FullMatchSimulation({localMultiplayer:true});sim.start();
  const {offender}=arrange(sim,34);
  sim._tackle(offender);
  assert.equal(offender.discipline.red,true);
  assert.equal(offender.active,false);
  assert.equal(sim.state.stats.away.reds,1);
  assert.equal(sim.state.phase,'stoppage');
  assert.equal(sim.state.restart.type,'direct-free-kick');
});

test('11v11: promising-attack foul cautions and stops play',()=>{
  const sim=new FullMatchSimulation({localMultiplayer:true});sim.start();
  const {offender}=arrange(sim,15);
  sim._tackle(offender);
  assert.equal(offender.discipline.yellow,1);
  assert.equal(offender.discipline.red,false);
  assert.equal(sim.state.stats.away.yellows,1);
  assert.equal(sim.state.phase,'stoppage');
});
