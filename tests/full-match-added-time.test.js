import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFullMatchClock,normaliseAddedTime,
} from '../src/full-match-clock.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const STEP=1/60;
const boot=(addedTimeSeconds={})=>{
  const sim=new FullMatchSimulation({duration:60,localMultiplayer:true,addedTimeSeconds});
  sim.start();
  return sim;
};

test('Law 7 computes separate whistle thresholds and 45+/90+ display without altering nominal 90 minutes',()=>{
  const cases=[
    [{elapsed:0,duration:60,period:1,addedTime:{}},'00\'',0,30,60],
    [{elapsed:30,duration:60,period:1,addedTime:{}},'45\'',45,30,60],
    [{elapsed:31,duration:60,period:1,addedTime:{first:6,second:4}},'45+1\'',46,36,70],
    [{elapsed:36,duration:60,period:1,addedTime:{first:6,second:4}},'45+9\'',54,36,70],
    [{elapsed:36,duration:60,period:2,addedTime:{first:6,second:4}},'45\'',45,36,70],
    [{elapsed:66,duration:60,period:2,addedTime:{first:6,second:4}},'90\'',90,36,70],
    [{elapsed:68,duration:60,period:2,addedTime:{first:6,second:4}},'90+3\'',93,36,70],
    [{elapsed:70,duration:60,period:2,addedTime:{first:6,second:4}},'90+6\'',96,36,70],
  ];
  for(const [input,displayClock,minute,halftimeWhistle,fulltimeWhistle] of cases) {
    const c=computeFullMatchClock(input);
    assert.equal(c.displayClock,displayClock);
    assert.equal(c.minute,minute);
    assert.equal(c.halftimeWhistle,halftimeWhistle);
    assert.equal(c.fulltimeWhistle,fulltimeWhistle);
    assert.equal(c.remaining,Math.max(0,fulltimeWhistle-input.elapsed));
  }
  assert.deepEqual(normaliseAddedTime({first:0,second:3}),{first:0,second:3});
});

test('Law 7 rejects non-finite, negative, unreasonable additional time',()=>{
  for(const value of [-1,NaN,Infinity,3601,'3']) {
    assert.throws(()=>normaliseAddedTime({first:value}),RangeError);
    assert.throws(()=>normaliseAddedTime({second:value}),RangeError);
  }
  assert.throws(()=>normaliseAddedTime(null),TypeError);
  assert.throws(()=>computeFullMatchClock({elapsed:-1,duration:60}),RangeError);
  assert.throws(()=>computeFullMatchClock({elapsed:5,duration:0}),RangeError);
  assert.throws(()=>computeFullMatchClock({elapsed:5,duration:60,period:3}),RangeError);
});

test('First-half announced minimum extends actual play, freezes at halftime then switches direction',()=>{
  const sim=boot();
  assert.equal(sim.announceAddedTime(6),true);
  assert.deepEqual(sim.state.match.addedTime,{first:6,second:0});
  assert.equal(sim.state.match.remaining,66);
  sim.state.elapsed=30-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'playing','nominal 45:00 cannot whistle before +6 seconds');
  sim.state.elapsed=31-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.match.displayClock,"45+1'");
  assert.equal(sim.state.minute,46);
  sim.state.elapsed=36-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'halftime');
  assert.equal(sim.state.match.displayClock,"45+9'");
  const stopped=sim.state.elapsed;
  sim.step(1,{});
  assert.equal(sim.state.elapsed,stopped,'halftime interval must not consume on-field time');
  assert.equal(sim.continuePlay(),true);
  assert.equal(sim.state.period,2);
  assert.equal(sim.state.minute,45);
  assert.equal(sim.state.match.displayClock,"45'");
  assert.equal(sim.state.phase,'playing');
});

test('Second-half added time is separate and match ends exactly on final whistle',()=>{
  const sim=boot({first:6,second:3});
  sim.state.elapsed=36-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'halftime');
  sim.continuePlay();
  assert.equal(sim.announceAddedTime(4),true,'minimum extra time may be increased');
  sim.state.elapsed=66-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'playing');
  assert.equal(sim.state.minute,90);
  assert.equal(sim.state.match.displayClock,"90'");
  sim.state.elapsed=69-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'playing');
  assert.equal(sim.state.match.remaining,1);
  sim.state.elapsed=70-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'finished');
  assert.equal(sim.state.match.remaining,0);
  assert.equal(sim.state.match.finished,true);
  assert.equal(sim.state.match.displayClock,"90+6'");
  sim.step(1,{});
  assert.equal(sim.state.phase,'finished');
});

test('Minimum added time may increase but NEVER decrease or move between halves',()=>{
  const sim=new FullMatchSimulation({duration:60,addedTimeSeconds:{first:5,second:7}});
  assert.equal(sim.announceAddedTime(6),false,'the referee cannot announce time before kickoff');
  sim.start();
  assert.equal(sim.announceAddedTime(5),true);
  assert.equal(sim.announceAddedTime(4),false,'announced minimum cannot be reduced');
  assert.equal(sim.announceAddedTime(9),true);
  assert.equal(sim.state.match.addedTime.first,9);
  sim.state.elapsed=39-STEP;
  sim.step(STEP,{});
  assert.equal(sim.state.phase,'halftime');
  assert.equal(sim.announceAddedTime(10),false,'cannot raise first-half time after final whistle');
  sim.continuePlay();
  assert.equal(sim.announceAddedTime(6),false,'cannot reduce second-half minimum');
  assert.equal(sim.announceAddedTime(8),true);
  assert.deepEqual(sim.state.match.addedTime,{first:9,second:8});
  assert.throws(()=>sim.announceAddedTime(-1),RangeError);
  sim.reset();
  assert.deepEqual(sim.state.match.addedTime,{first:5,second:7},
    'reset must restore configured minima, not carry previous match modifications');
});

test('Stop-and-restart does not incorrectly spend on-field added time while ball is dead',()=>{
  const sim=boot({first:4,second:0});
  sim.state.elapsed=29;
  sim._stop('throw-in','away',{x:33,z:0},'Throw in');
  const before=sim.state.elapsed;
  sim.step(.6,{});
  assert.equal(sim.state.elapsed,before);
  assert.equal(sim.announceAddedTime(7),true);
  assert.equal(sim.state.match.addedTime.first,7);
  assert.equal(sim.continuePlay(),true);
  sim.step(STEP,{});
  assert.ok(sim.state.elapsed>before);
  assert.equal(sim.state.match.remaining,67-sim.state.elapsed);
});

test('Additional-time thresholds preserve exact state parity at 30 and 60 Hz',()=>{
  const a=boot({first:5,second:6}),b=boot({first:5,second:6});
  a.state.elapsed=35-2;
  b.state.elapsed=35-2;
  for(let n=0;n<100;n++){
    a.step(2*STEP,{});
    b.step(STEP,{});
    b.step(STEP,{});
    if(a.state.phase!=='playing')break;
  }
  assert.deepEqual(a.state,b.state);
  assert.equal(a.state.phase,'halftime');
  a.continuePlay();b.continuePlay();
  a.state.elapsed=71-2;
  b.state.elapsed=71-2;
  for(let n=0;n<100;n++){
    a.step(2*STEP,{});
    b.step(STEP,{});
    b.step(STEP,{});
    if(a.state.phase!=='playing')break;
  }
  assert.deepEqual(a.state,b.state);
  assert.equal(a.state.phase,'finished');
});
