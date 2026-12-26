import test from 'node:test';
import assert from 'node:assert/strict';
import {FullMatchSimulation} from '../src/full-match-simulation.js';
import {ReplayBuffer,ReplayPlayback} from '../src/replay.js';
import {demoFullMatchSetup} from '../src/full-match-formations.js';

const boot=(options={})=>{const match=new FullMatchSimulation(options);match.start();return match;};
const frame=1/60;

test('E2 creates 22 real active footballers with six reserves each and correct pitch size',()=>{
  const game=boot({localMultiplayer:true});
  assert.equal(game.activePlayers.length,22);
  assert.equal(game.state.players.length,34);
  assert.equal(game._team('home').length,11);
  assert.equal(game._team('away').length,11);
  assert.equal(game.state.field.width,68);
  assert.equal(game.state.field.length,105);
  assert.equal(game.state.mode,'full-match');
  assert.equal(game.state.playerMode,'local');
  assert.equal(game.controlled.team,'home');
  assert.equal(game.awayControlled.team,'away');
  assert.ok(game.controlled.id!==game.awayControlled.id);
  assert.ok(game.activePlayers.every(player=>Number.isFinite(player.x)&&Number.isFinite(player.z)));
});

test('E2 independent humans move opposite directions and cannot select rival club athletes',()=>{
  const sim=boot({localMultiplayer:true});
  const home=sim.controlled,away=sim.awayControlled;
  sim.step(frame,{home:{moveX:1,sprint:true},away:{moveX:-1}});
  assert.ok(home.vx>0);
  assert.ok(away.vx<0);
  assert.ok(home.stamina<1);
  const from=sim.awayControlled.id;
  sim.step(frame,{away:{switchPressed:true}});
  assert.notEqual(sim.awayControlled.id,from);
  assert.equal(sim.awayControlled.team,'away');
  assert.equal(sim.awayControlled.role,'outfield');
  const from2=sim.awayControlled.id;
  sim.step(frame,{home:{switchPressed:true}});
  assert.equal(sim.awayControlled.id,from2);
  assert.equal(sim.controlled.team,'home');
});

test('E2 passes preserve ball physics and record possible offside before receiver touches',()=>{
  const sim=boot();
  const passer=sim.controlled,receiver=sim._outfield('home').find(p=>p.id!==passer.id);
  passer.x=0;passer.z=0;receiver.x=0;receiver.z=20;
  for(const defender of sim._team('away'))defender.z=-6;
  const ball=sim.state.ball;
  ball.x=0;ball.z=0;ball.owner=passer.id;
  assert.equal(sim._pass(passer,receiver.id),true);
  assert.equal(sim.state.stats.home.passes,1);
  assert.equal(sim.state.ball.owner,null);
  assert.equal(sim.state.offsidePending.receiverId,receiver.id);
  sim._kickLock=0;
  // Only active involvement triggers the whistle, not mere offside position.
  receiver.x=ball.x;receiver.z=ball.z;
  sim._claimBall();
  assert.equal(sim.state.phase,'stoppage');
  assert.equal(sim.state.restart.type,'offside');
  assert.equal(sim.state.restart.side,'away');
  assert.equal(sim.state.stats.home.offsides,1);
});

test('E2 supports full-size goals and proper opposition kickoff after scoring',()=>{
  const sim=boot();
  const striker=sim.controlled;
  striker.x=0;striker.z=FULL_GOAL_Z-5;
  sim.state.ball.owner=striker.id;
  sim.state.ball.x=0;sim.state.ball.z=striker.z;
  assert.equal(sim._shoot(striker,0),true);
  sim._ball(1);
  assert.equal(sim.state.score.home,1);
  assert.equal(sim.state.score.away,0);
  assert.equal(sim.state.restart.type,'kickoff');
  assert.equal(sim.state.restart.side,'away');
  assert.equal(sim.continuePlay(),true);
  assert.equal(sim.state.phase,'playing');
  assert.equal(sim.state.possessionTeam,'away');
  assert.equal(sim.state.ball.owner?.startsWith('away-'),true);
});
const FULL_GOAL_Z=105/2;

test('E2 halftime flips attack direction and full-time closes match exactly',()=>{
  const sim=boot({duration:60});
  sim.state.elapsed=30-frame;
  sim.step(frame,{});
  assert.equal(sim.state.phase,'halftime');
  assert.equal(sim.state.period,1);
  assert.equal(sim.continuePlay(),true);
  assert.equal(sim.state.period,2);
  const p=sim._team('home').find(x=>x.slot==='LB');
  assert.ok(p.z>0,'Home defensive half is reversed after halftime');
  sim.state.elapsed=60-frame;
  sim.step(frame,{});
  assert.equal(sim.state.phase,'finished');
  assert.equal(sim.state.match.remaining,0);
  assert.equal(sim.state.match.finished,true);
  assert.equal(sim.state.minute,90);
});

test('E2 performs real 5 substitutions with 3 non-halftime windows, preserving 11v11',()=>{
  const sim=boot();
  sim._stop('throw-in','away',{x:33,z:5},'Throw-in');
  const starters=sim._outfield('home').map(p=>p.id);
  const bench=sim.state.players.filter(p=>p.team==='home'&&p.bench&&p.position!=='GK');
  for(let i=0;i<2;i++){
    const result=sim.substitute('home',starters[i],bench[i].id);
    assert.equal(result.allowed,true);
    assert.equal(result.consumesWindow,i===0);
  }
  assert.equal(sim.state.substitutions.home,2);
  assert.equal(sim.state.windows.home,1);
  assert.equal(sim._team('home').length,11);
  assert.equal(sim._actor(starters[0]).active,false);
  assert.equal(sim._actor(bench[0].id).active,true);
  sim.continuePlay();
  assert.equal(sim.substitute('home',starters[2],bench[2].id).reason,'not-a-stoppage');
  sim._stop('throw-in','away',{x:33,z:6},'Throw-in');
  assert.equal(sim.substitute('home',starters[2],bench[2].id).allowed,true);
  sim.continuePlay();
  sim._stop('throw-in','away',{x:33,z:7},'Throw-in');
  assert.equal(sim.substitute('home',starters[3],bench[3].id).allowed,true);
  sim.continuePlay();
  sim._stop('throw-in','away',{x:33,z:8},'Throw-in');
  assert.equal(sim.substitute('home',starters[4],bench[4].id).reason,'window-limit');
  assert.equal(sim.state.windows.home,3);
  sim.state.phase='halftime';
  assert.equal(sim.substitute('home',starters[4],bench[4].id).allowed,true);
  assert.equal(sim.state.substitutions.home,5);
  const activeKeeper=sim._team('home').find(p=>p.role==='keeper');
  const backupKeeper=sim.state.players.find(p=>p.team==='home'&&p.bench&&p.position==='GK');
  assert.equal(sim.substitute('home',activeKeeper.id,backupKeeper.id).reason,'substitution-limit');
});

test('E2 simulation is deterministic at 30 and 60 input Hz and replay snapshots are separate',()=>{
  const a=boot({localMultiplayer:true}),b=boot({localMultiplayer:true});
  const buffer=new ReplayBuffer({seconds:7,sampleRate:30});
  for(let i=0;i<105;i++){
    const move={home:{moveX:Math.sin(i*.02),moveZ:.4,sprint:i%3===0},
      away:{moveX:-.3,moveZ:Math.cos(i*.02)}};
    a.step(frame*2,move);
    b.step(frame,move);
    b.step(frame,move);
    buffer.capture(a.state,frame*2);
  }
  assert.deepEqual(a.state,b.state);
  const clip=buffer.createClip();
  assert.ok(clip?.frames?.length>2);
  const sample=new ReplayPlayback(clip).sample();
  assert.equal(sample.mode,'full-match');
  assert.equal(sample.players.filter(p=>p.active).length,22);
  assert.equal(sample.phase,'replay');
  const copy=a.snapshot();
  copy.players[0].x+=100;
  assert.notEqual(copy.players[0].x,a.state.players[0].x);
});

test('E2 match resets without changing original formation or team identity',()=>{
  const setup=demoFullMatchSetup();
  const sim=boot({setup});
  sim.state.score.home=4;
  sim.reset();
  assert.equal(sim.state.score.home,0);
  assert.equal(sim.state.players.filter(p=>p.active).length,22);
  assert.equal(sim.setup.teams.home.formation,'4-3-3');
  assert.equal(setup.teams.home.name,sim.state.teams.home.name);
});


test('E2 never puts a midfielder in goal or a substitute goalkeeper outfield',()=>{
  const sim=boot();
  sim._stop('throw-in','away',{x:33,z:0},'Throw-in');
  const gk=sim._team('home').find(p=>p.slot==='GK');
  const midfielder=sim.state.players.find(p=>p.team==='home'&&p.bench&&p.position!=='GK');
  const striker=sim._outfield('home').find(p=>p.slot==='ST');
  const reserveGK=sim.state.players.find(p=>p.team==='home'&&p.bench&&p.position==='GK');
  assert.equal(sim.substitute('home',gk.id,midfielder.id).reason,'ineligible-player');
  assert.equal(sim.substitute('home',striker.id,reserveGK.id).reason,'ineligible-player');
  assert.equal(sim.substitute('home',gk.id,reserveGK.id).allowed,true);
  assert.equal(sim._team('home').filter(p=>p.role==='keeper').length,1);
  assert.equal(sim.activePlayers.length,22);
});
