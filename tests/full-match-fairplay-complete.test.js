import test from 'node:test';
import assert from 'node:assert/strict';
import {FULL_FIELD} from '../src/full-match-formations.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';
import {evaluateHandball,handballDisciplinaryDecision}
  from '../src/full-match-rules.js';
import {captureRefereeEvidence} from '../src/full-match-referee-review.js';

const H=FULL_FIELD.length/2;
const start=()=>{const sim=new FullMatchSimulation({localMultiplayer:true});sim.start();return sim;};
const owner=(sim,side='home')=>sim._outfield(side)[0];
function atHandball(sim,{side='home',period=1,inside=true,yellows=0}={}){
  sim.state.period=period;
  const player=owner(sim,side);
  const dir=(side==='home'?1:-1)*(period===2?-1:1);
  player.x=0;
  player.z=inside?-dir*(H-7):0;
  player.discipline.yellow=yellows;
  sim.state.ball.owner=player.id;
  sim.state.ball.lastTouched=player.id;
  sim.state.ball.x=player.x;sim.state.ball.z=player.z;
  sim.state.ball.vx=0;sim.state.ball.vz=0;
  return player;
}

test('2026/27 handball DOGSO: deliberate contact is red inside or outside penalty area',()=>{
  for(const penalty of [false,true]){
    assert.deepEqual(handballDisciplinaryDecision({
      deliberate:true,opportunity:'dogso',penalty,
    }),{card:'red',reason:'deliberate-handball-dogso'});
  }
  assert.equal(handballDisciplinaryDecision({
    deliberate:true,deniesGoal:true,penalty:true,
  }).card,'red');
});

test('2026/27 handball DOGSO: non-deliberate penalty = yellow, non-penalty = red',()=>{
  assert.deepEqual(handballDisciplinaryDecision({
    deliberate:false,opportunity:'dogso',penalty:true,
  }),{card:'yellow',reason:'non-deliberate-handball-dogso-penalty'});
  assert.equal(handballDisciplinaryDecision({
    deliberate:false,opportunity:'dogso',penalty:false,
  }).card,'red');
  assert.equal(handballDisciplinaryDecision({
    deliberate:false,deniesGoal:true,penalty:true,
  }).card,'yellow');
});

test('2026/27 handball SPA: non-deliberate penalty is exempt, deliberate is cautioned',()=>{
  assert.equal(handballDisciplinaryDecision({
    deliberate:false,opportunity:'spa',penalty:true,
  }).card,null);
  for(const args of [
    {deliberate:true,opportunity:'spa',penalty:true},
    {deliberate:false,opportunity:'spa',penalty:false},
    {deliberate:true,opportunity:'spa',penalty:false},
  ])assert.equal(handballDisciplinaryDecision(args).card,'yellow');
  assert.equal(handballDisciplinaryDecision({}).card,null);
  assert.throws(()=>handballDisciplinaryDecision({opportunity:'bananas'}),TypeError);
  assert.throws(()=>handballDisciplinaryDecision({penalty:'yes'}),TypeError);
});

test('natural accidental contact remains legal even with a user-supplied DOGSO flag',()=>{
  const player={id:'h4',team:'home',role:'outfield',x:0,z:-44};
  assert.equal(evaluateHandball({
    player,field:FULL_FIELD,opportunity:'dogso',deniesGoal:true,
  }).foul,false);
  assert.equal(evaluateHandball({
    player,field:FULL_FIELD,immediateScorer:true,
  }).card,null);
  assert.equal(evaluateHandball({
    player,field:FULL_FIELD,unnaturalArm:true,opportunity:'dogso',
  }).card,'yellow');
  assert.equal(evaluateHandball({
    player:{...player,role:'keeper'},field:FULL_FIELD,
    deliberate:true,deniesGoal:true,
  }).foul,false);
});

test('penalty area and correct penalty mark work for both teams in both halves',()=>{
  for(const side of ['home','away'])for(const period of [1,2]){
    const sim=start();
    const p=atHandball(sim,{side,period});
    const dir=(side==='home'?1:-1)*(period===2?-1:1);
    const result=sim.observeHandContact(p.id,{
      deliberate:true,opportunity:'dogso',
    });
    assert.equal(result.offence,true);
    assert.equal(result.type,'penalty');
    assert.equal(result.card,'red');
    assert.equal(sim.state.restart.spot.x,0);
    assert.equal(sim.state.restart.spot.z,-dir*(H-11));
    assert.equal(sim.state.refereeReviewCandidate.foulSpot.z,-dir*(H-7));
    assert.equal(sim.state.refereeReviewCandidate.evidence.spot.z,-dir*(H-7));
    assert.equal(sim.state.stats[side].fouls,1);
    assert.equal(sim.state.stats[side].reds,1);
    assert.equal(sim.state.refereeReviewCandidate.cardIncident,'direct-red');
    assert.equal(sim.state.refereeReviewCandidate.incident,'penalty');
  }
});

test('non-deliberate DOGSO penalty causes caution and second caution can dismiss',()=>{
  for(const yellows of [0,1]){
    const sim=start();
    const p=atHandball(sim,{yellows});
    const r=sim.observeHandContact(p.id,{
      unnaturalArm:true,opportunity:'dogso',
    });
    assert.equal(r.card,'yellow');
    assert.equal(sim.state.stats.home.yellows,1);
    assert.equal(sim.state.stats.home.reds,yellows===1?1:0);
    assert.equal(p.discipline.yellow,yellows+1);
    assert.equal(p.discipline.red,yellows===1);
    assert.equal(sim.state.refereeReviewCandidate.cardIncident,
      yellows===1?'second-caution':null);
  }
});

test('non-deliberate SPA handball penalty has no tactical yellow',()=>{
  const sim=start(),player=atHandball(sim);
  const r=sim.observeHandContact(player.id,{
    unnaturalArm:true,opportunity:'spa',
  });
  assert.equal(r.card,null);
  assert.equal(sim.state.restart.type,'penalty');
  assert.equal(player.discipline.yellow,0);
  assert.equal(sim.state.refereeReviewCandidate.incident,'penalty');
});

test('outside the penalty area, non-deliberate DOGSO handball is a direct-red free kick',()=>{
  const sim=start(),player=atHandball(sim,{inside:false});
  const r=sim.observeHandContact(player.id,{
    unnaturalArm:true,opportunity:'dogso',
  });
  assert.equal(r.type,'direct-free-kick');
  assert.equal(r.card,'red');
  assert.equal(sim.state.stats.home.reds,1);
  assert.equal(sim.state.refereeReviewCandidate.incident,'direct-red');
  assert.equal(sim.state.refereeReviewCandidate.evidence.offenderId,player.id);
  assert.equal(sim.state.restart.side,'away');
});

test('outside-box SPA handball first cautions; the next caution becomes VAR-eligible only with evidence',()=>{
  const sim=start(),player=atHandball(sim,{inside:false,yellows:1});
  const r=sim.observeHandContact(player.id,{
    deliberate:true,opportunity:'spa',
  });
  assert.equal(r.card,'yellow');
  assert.equal(r.cardIncident,'second-caution');
  assert.equal(sim.state.refereeReviewCandidate.incident,'second-caution');
  assert.equal(sim.reviewRefereeDecision().eligible,false);
  assert.equal(sim.reviewRefereeDecision({clearError:true}).mayCorrect,true);
  assert.equal(sim.state.stats.home.yellows,1);
  assert.equal(sim.state.stats.home.reds,1);
});

test('keeper handling outside their own box may be sent off for observed DOGSO',()=>{
  const sim=start(),keeper=sim._team('home').find(p=>p.role==='keeper');
  keeper.x=0;keeper.z=0;
  sim.state.ball.owner=keeper.id;
  sim.state.ball.x=keeper.x;sim.state.ball.z=keeper.z;
  const result=sim.observeHandContact(keeper.id,{opportunity:'dogso'});
  assert.equal(result.type,'direct-free-kick');
  assert.equal(result.card,'red');
  assert.equal(keeper.discipline.red,true);
  assert.equal(keeper.active,false);
  assert.equal(sim.state.refereeReviewCandidate.incident,'direct-red');
  assert.equal(sim.state.stats.home.fouls,1);
});

test('keeper illegal teammate backpass inside the box still receives IFK without a card',()=>{
  const sim=start(),keeper=sim._team('home').find(p=>p.role==='keeper');
  keeper.x=0;keeper.z=-H+4;
  sim.state.ball.owner=keeper.id;
  sim.state.ball.x=keeper.x;sim.state.ball.z=keeper.z;
  sim.state.ballDelivery={
    kind:'deliberate-kick',team:'home',intendedKeeperId:keeper.id,
  };
  const result=sim.observeHandContact(keeper.id,{opportunity:'dogso'});
  assert.equal(result.type,'indirect-free-kick');
  assert.equal(result.card,null);
  assert.equal(sim.state.stats.home.reds,0);
  assert.equal(sim.state.refereeReviewCandidate,null);
});

test('captured pre-whistle evidence is stable, sortable, defensive to consumer mutation',()=>{
  const sim=start();
  const offender=atHandball(sim);
  const beforeIds=sim.activePlayers.map(p=>p.id);
  const r=sim.observeHandContact(offender.id,{deliberate:true,deniesGoal:true});
  assert.equal(r.card,'red');
  const ev=sim.getRefereeReviewEvidence();
  assert.equal(ev.schemaVersion,1);
  assert.equal(ev.source,'simulated-position-evidence-not-video');
  assert.equal(ev.incident,'handball');
  assert.equal(ev.players.length,beforeIds.length);
  assert.deepEqual(ev.players.map(p=>p.id).slice().sort(),ev.players.map(p=>p.id));
  assert.ok(ev.players.some(p=>p.id===offender.id),'offender remains visible in pre-card evidence');
  ev.players[0].x=999;
  assert.notEqual(sim.getRefereeReviewEvidence().players[0].x,999);
  const snapshot=sim.snapshot();
  assert.deepEqual(snapshot.refereeReviewCandidate.evidence,sim.getRefereeReviewEvidence());
  const original=sim.snapshot();
  assert.equal(sim.reviewRefereeDecision({clearError:true}).mayCorrect,true);
  assert.deepEqual(sim.state,original,'review inspection must never change a decision');
  assert.equal(sim.continuePlay(),true);
  assert.equal(sim.getRefereeReviewEvidence(),null,'restarting closes review window');
  assert.equal(sim.reviewRefereeDecision({clearError:true}).eligible,false);
});

test('goal and corner reviews record pre-restart ball and position evidence',()=>{
  for(const goal of [true,false]){
    const sim=start();
    const defending=sim._team('away')[0];
    const ball=sim.state.ball;
    ball.owner=null;
    ball.lastTouched=defending.id;
    ball.x=0;ball.z=H+FULL_FIELD.ballRadius-.09;
    ball.vx=0;ball.vz=16;
    if(!goal)ball.x=FULL_FIELD.goalWidth/2+2;
    sim._ball(1/60);
    assert.equal(sim.state.phase,'stoppage');
    assert.equal(sim.state.refereeReviewCandidate.incident,goal?'goal':'corner');
    const evidence=sim.getRefereeReviewEvidence();
    assert.ok(evidence.ball.z>H);
    assert.equal(evidence.players.length,22);
    assert.equal(sim.state.restart.type,goal?'kickoff':'corner');
    if(goal){
      assert.equal(sim.state.score.home,1);
      assert.equal(sim.reviewRefereeDecision().eligible,true);
      assert.equal(sim.reviewRefereeDecision({clearError:true}).mayCorrect,true);
    }else{
      assert.equal(sim.state.score.home,0);
      assert.equal(sim.reviewRefereeDecision({clearError:true}).eligible,false);
      assert.equal(sim.reviewRefereeDecision({
        clearError:true,cornerReviewEnabled:true,
      }).mayCorrect,true);
    }
    const original=sim.snapshot();
    sim.reviewRefereeDecision({clearError:true,cornerReviewEnabled:true});
    assert.deepEqual(sim.state,original);
    assert.equal(sim.continuePlay(),true);
    assert.equal(sim.state.refereeReviewCandidate,null);
  }
});

test('incident evidence remains fixed-step deterministic after 30 vs 60 Hz updates',()=>{
  const a=start(),b=start();
  const playerA=atHandball(a),playerB=atHandball(b);
  assert.equal(playerA.id,playerB.id);
  for(let i=0;i<20;i++){
    a.step(1/30,{home:{},away:{}});
    b.step(1/60,{home:{},away:{}});
    b.step(1/60,{home:{},away:{}});
  }
  assert.deepEqual(a.state,b.state);
  assert.equal(a.observeHandContact(playerA.id,{unnaturalArm:true,opportunity:'spa'}).card,null);
  assert.equal(b.observeHandContact(playerB.id,{unnaturalArm:true,opportunity:'spa'}).card,null);
  assert.deepEqual(a.state,b.state);
  assert.deepEqual(a.getRefereeReviewEvidence(),b.getRefereeReviewEvidence());
});

test('defective pitch evidence is rejected rather than inventing facts',()=>{
  assert.throws(()=>captureRefereeEvidence({state:{}}),TypeError);
  const sim=start();
  assert.throws(()=>captureRefereeEvidence({
    state:sim.state,incident:'handball',spot:{x:NaN,z:0},
  }),TypeError);
});
