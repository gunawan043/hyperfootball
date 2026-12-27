import test from 'node:test';
import assert from 'node:assert/strict';
import {refereeReviewEligibility} from '../src/full-match-referee-review.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

test('IFAB 2026/27: goal, penalty, direct red and mistaken identity are review categories',()=>{
  for(const incident of ['goal','penalty','direct-red','mistaken-identity']){
    const verdict=refereeReviewEligibility({incident});
    assert.equal(verdict.eligible,true,incident);
    assert.equal(verdict.mayCorrect,false,'eligibility is not proof of error');
    assert.equal(refereeReviewEligibility({
      incident,clearError:true,
    }).mayCorrect,true);
  }
});

test('IFAB 2026/27: clearly incorrect second caution is the only reviewable second yellow',()=>{
  assert.deepEqual(refereeReviewEligibility({incident:'second-caution'}),{
    eligible:false,mayCorrect:false,reason:'second-caution-not-clearly-incorrect',
  });
  assert.equal(refereeReviewEligibility({
    incident:'second-caution',clearError:true,
  }).eligible,true);
  assert.equal(refereeReviewEligibility({
    incident:'yellow-card',clearError:true,
  }).eligible,false);
});

test('IFAB 2026/27: optional clearly wrong corner correction must be immediate',()=>{
  assert.equal(refereeReviewEligibility({
    incident:'corner',clearError:true,
  }).eligible,false);
  assert.equal(refereeReviewEligibility({
    incident:'corner',cornerReviewEnabled:true,
  }).eligible,false);
  assert.equal(refereeReviewEligibility({
    incident:'corner',cornerReviewEnabled:true,clearError:true,
  }).mayCorrect,true);
  assert.equal(refereeReviewEligibility({
    incident:'corner',cornerReviewEnabled:true,clearError:true,beforeRestart:false,
  }).eligible,false);
  assert.equal(refereeReviewEligibility({
    incident:'goal',beforeRestart:false,clearError:true,
  }).mayCorrect,false);
});

function penaltyScene({yellow=0}={}){
  const sim=new FullMatchSimulation({localMultiplayer:true});sim.start();
  const victim=sim._outfield('home').find(p=>p.slot==='ST');
  const offender=sim._outfield('away')[0];
  victim.x=0;victim.z=44;victim.vx=0;victim.vz=3;
  offender.x=.35;offender.z=44;offender.vx=5;offender.vz=0;
  offender.discipline.yellow=yellow;
  for(const p of sim.activePlayers.filter(p=>p.team==='away'&&p.id!==offender.id)){
    p.x=5;p.z=36;p.vx=0;p.vz=0;
  }
  sim.activePlayers.find(p=>p.team==='away'&&p.role==='keeper').z=52;
  sim.state.ball.owner=victim.id;
  sim.state.ball.lastTouched=victim.id;
  sim.state.ball.x=0;sim.state.ball.z=44;
  return {sim,offender};
}

test('match: penalty and second-yellow become stoppage review candidates',()=>{
  const {sim,offender}=penaltyScene({yellow:1});
  sim._tackle(offender);
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(sim.state.refereeReviewCandidate.incident,'penalty');
  assert.equal(sim.state.refereeReviewCandidate.cardIncident,'second-caution');
  const before=sim.snapshot();
  assert.equal(sim.reviewRefereeDecision().eligible,true);
  assert.equal(sim.reviewRefereeDecision({
    incident:'second-caution',clearError:false,
  }).eligible,false);
  assert.equal(sim.reviewRefereeDecision({
    incident:'second-caution',clearError:true,
  }).mayCorrect,true);
  assert.equal(sim.reviewRefereeDecision({
    incident:'goal',clearError:true,
  }).reason,'incident-not-pending');
  assert.deepEqual(sim.state,before,'checking reviewability cannot amend a live result');
  assert.equal(sim.continuePlay(),true);
  assert.equal(sim.state.refereeReviewCandidate,null);
  assert.equal(sim.reviewRefereeDecision({clearError:true}).eligible,false);
});

test('match: non-card contact foul carries no VAR review candidate',()=>{
  const sim=new FullMatchSimulation({localMultiplayer:true});sim.start();
  const victim=sim._outfield('home').find(p=>p.slot==='ST');
  const offender=sim._outfield('away')[0];
  victim.x=0;victim.z=8;victim.vx=0;victim.vz=0;
  offender.x=.3;offender.z=8;offender.vx=5;offender.vz=0;
  sim.state.ball.owner=victim.id;sim.state.ball.x=0;sim.state.ball.z=8;
  sim._tackle(offender);
  assert.equal(sim.state.restart.type,'direct-free-kick');
  assert.equal(sim.state.refereeReviewCandidate,null);
  assert.equal(sim.reviewRefereeDecision({incident:'goal',clearError:true}).eligible,false);
});
