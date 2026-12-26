import test from 'node:test';
import assert from 'node:assert/strict';
import { FullMatchSimulation } from '../src/full-match-simulation.js';

function start() {
  const sim = new FullMatchSimulation({localMultiplayer:true});
  sim.start();
  return sim;
}

function prepareChallenge(sim, challenger) {
  const victim = sim._outfield('home').find(p=>p.slot==='ST');
  victim.x=0;victim.z=29;victim.vx=0;victim.vz=0;
  challenger.x=.25;challenger.z=29;challenger.vx=7;challenger.vz=0;
  sim.state.ball.owner=victim.id;
  sim.state.ball.lastTouched=victim.id;
  sim.state.ball.x=victim.x;sim.state.ball.z=victim.z;
  sim.state.ball.vx=0;sim.state.ball.vz=0;
  return victim;
}

test('referee: substitute cannot challenge or change match state',()=>{
  const sim=start();
  const reserve=sim.state.players.find(p=>p.team==='away'&&p.bench);
  assert.ok(reserve);
  prepareChallenge(sim,reserve);
  const before=sim.snapshot();
  sim._tackle(reserve);
  assert.deepEqual(sim.state,before);
});

test('referee: dismissed player cannot challenge or alter discipline',()=>{
  const sim=start();
  const challenger=sim._outfield('away')[0];
  prepareChallenge(sim,challenger);
  challenger.discipline.red=true;
  challenger.active=false;
  const before=sim.snapshot();
  sim._tackle(challenger);
  assert.deepEqual(sim.state,before);
});

test('referee: no challenges at stoppages, even by an active player',()=>{
  const sim=start();
  const challenger=sim._outfield('away')[0];
  prepareChallenge(sim,challenger);
  sim.state.phase='stoppage';
  const before=sim.snapshot();
  sim._tackle(challenger);
  assert.deepEqual(sim.state,before);
});

test('referee: active eligible challenge still applies normal foul rules',()=>{
  const sim=start();
  const challenger=sim._outfield('away')[0];
  prepareChallenge(sim,challenger);
  sim._tackle(challenger);
  assert.equal(sim.state.stats.away.fouls,1);
  assert.equal(sim.state.lastEvent.type,'advantage');
});
