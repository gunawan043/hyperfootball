import test from 'node:test';
import assert from 'node:assert/strict';
import {createInputPacket} from '../src/full-match-sync.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';
import {FullMatchLockstepSession} from '../src/full-match-lockstep-session.js';

const packet=(frame,side,input={})=>createInputPacket({frame,side,sequence:frame,input});

test('E4 driver blocks gameplay until BOTH inputs are present for the current frame',()=>{
  const session=new FullMatchLockstepSession();
  assert.equal(session.simulation.state.phase,'ready');
  assert.equal(session.start(),true);
  const original=session.simulation.snapshot();
  assert.equal(session.submit(packet(0,'home',{moveX:1})).accepted,true);
  const incomplete=session.advance();
  assert.equal(incomplete.confirmed.length,0);
  assert.equal(incomplete.waitingForInputs,true);
  assert.deepEqual(session.simulation.state,original,
    'A lost away packet cannot silently inject a neutral opponent command');
  assert.equal(session.submit(packet(0,'away',{moveZ:-1})).accepted,true);
  const processed=session.advance();
  assert.equal(processed.confirmed.length,1);
  assert.equal(processed.confirmed[0].frame,0);
  assert.equal(typeof processed.confirmed[0].hash,'string');
  assert.equal(processed.nextFrame,1);
  assert.equal(session.report().lastConfirmedFrame,0);
  assert.ok(session.simulation.state.elapsed>0);
  assert.equal(session.submit(packet(0,'away')).reason,'already-confirmed');
});

test('E4 state fingerprints match despite unordered transport arrival and packet retransmission',()=>{
  const a=new FullMatchLockstepSession(),b=new FullMatchLockstepSession();
  a.start();b.start();
  const receivedA=[],receivedB=[];
  for(let frame=0;frame<55;frame++){
    const p1=packet(frame,'home',{moveX:Math.round(Math.sin(frame/5)*1000)/1000,
      sprint:frame%5===0,switchPressed:frame===12});
    const p2=packet(frame,'away',{moveZ:Math.round(Math.cos(frame/7)*1000)/1000,
      sprint:frame%6===0,switchPressed:frame===17});
    if(frame%2===0){
      a.submit(p1);a.submit(p2);
      b.submit(p2);b.submit(p1);
    }else{
      a.submit(p2);a.submit(p1);
      b.submit(p1);b.submit(p2);
    }
    assert.equal(b.submit(p1).reason,'duplicate');
    const aa=a.advance(),bb=b.advance();
    receivedA.push(...aa.confirmed);receivedB.push(...bb.confirmed);
  }
  assert.deepEqual(receivedA,receivedB);
  assert.deepEqual(a.simulation.state,b.simulation.state);
  assert.equal(a.report().confirmed,55);
  assert.equal(a.inspectPeer(54,receivedB.at(-1).hash).equal,true);
  const wrong=a.inspectPeer(54,receivedB.at(-1).hash==='00000000'?'ffffffff':'00000000');
  assert.equal(wrong.checked,true);
  assert.equal(wrong.equal,false);
  assert.equal(a.report().desync.frame,54);
});

test('E4 future packet bursts never skip a missing frame or bypass the configured budget',()=>{
  const s=new FullMatchLockstepSession({maxBufferedFrames:12});
  s.start();
  for(let frame=1;frame<=8;frame++){
    s.submit(packet(frame,'away',{moveZ:1}));
    s.submit(packet(frame,'home',{moveX:.2}));
  }
  assert.equal(s.advance(5).confirmed.length,0);
  assert.equal(s.report().nextFrame,0);
  s.submit(packet(0,'home'));
  s.submit(packet(0,'away'));
  assert.equal(s.advance(3).confirmed.length,3);
  assert.equal(s.report().nextFrame,3);
  assert.equal(s.advance(2).confirmed.length,2);
  assert.equal(s.report().nextFrame,5);
  assert.equal(s.advance().confirmed.length,4);
  assert.equal(s.report().nextFrame,9);
  assert.equal(s.submit(packet(30,'home')).reason,'outside-buffer-window');
  assert.throws(()=>s.advance(0),RangeError);
  assert.throws(()=>s.advance(241),RangeError);
});

test('E4 halftime pauses lockstep consumption until the match explicitly resumes',()=>{
  const game=new FullMatchSimulation({duration:60,localMultiplayer:true});
  const s=new FullMatchLockstepSession({simulation:game});
  s.start();
  game.state.elapsed=30-1/60;
  for(const frame of [0,1]){
    s.submit(packet(frame,'home'));
    s.submit(packet(frame,'away'));
  }
  const first=s.advance(4);
  assert.equal(first.confirmed.length,1);
  assert.equal(first.phase,'halftime');
  assert.equal(first.nextFrame,1);
  assert.equal(s.advance().confirmed.length,0,'prequeued commands must not cross halftime automatically');
  assert.equal(s.continuePlay(),true);
  const second=s.advance();
  assert.equal(second.confirmed.length,1);
  assert.equal(second.confirmed[0].frame,1);
  assert.equal(s.report().nextFrame,2);
});

test('E4 coordinator refuses a solo/ongoing match and never advertises network transport',()=>{
  assert.throws(()=>new FullMatchLockstepSession({
    simulation:new FullMatchSimulation({localMultiplayer:false}),
  }),TypeError);
  const running=new FullMatchSimulation({localMultiplayer:true});
  running.start();
  assert.throws(()=>new FullMatchLockstepSession({simulation:running}),/before kickoff/);
  const session=new FullMatchLockstepSession();
  assert.equal(typeof session.submit,'function');
  assert.equal(typeof session.advance,'function');
  assert.equal(session.report().phase,'ready');
});
