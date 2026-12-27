import test from 'node:test';
import assert from 'node:assert/strict';
import {createInputPacket,verifyInputPacket,stateFingerprint,LockstepJournal,LOCKSTEP_RATE}
  from '../src/full-match-sync.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const packet=(frame,side,sequence,input={})=>createInputPacket({frame,side,sequence,input});

test('E4 canonical packets are bounded, typed and reject arbitrary keys or remote code',()=>{
  const p=packet(0,'home',0,{moveX:.45238,moveZ:-.5,sprint:true,passPressed:true});
  assert.equal(p.input.moveX,.452);
  assert.equal(p.input.moveZ,-.5);
  assert.equal(p.input.passPressed,true);
  assert.equal(p.input.shootPressed,false);
  assert.equal(p.schemaVersion,1);
  assert.deepEqual(verifyInputPacket(p),p);
  assert.equal(LOCKSTEP_RATE,60);
  assert.throws(()=>createInputPacket({frame:-1,side:'home',sequence:0,input:{}}),TypeError);
  assert.throws(()=>packet(0,'visitor',0),TypeError);
  assert.throws(()=>packet(0,'home',0,{moveX:2}),TypeError);
  assert.throws(()=>packet(0,'home',0,{eval:'alert(1)'}),TypeError);
  assert.throws(()=>packet(0,'away',0,{shootPressed:'true'}),TypeError);
  assert.throws(()=>verifyInputPacket({...p,input:{...p.input,extra:true}}),TypeError);
});

test('E4 ordered lockstep waits for BOTH human packets without inventing input',()=>{
  const journal=new LockstepJournal({startFrame:0,maxBufferedFrames:20});
  assert.equal(journal.submit(packet(0,'home',1,{moveX:1})).reason,'queued');
  assert.equal(journal.ready(),false);
  assert.equal(journal.next(),null);
  assert.equal(journal.submit(packet(0,'away',1,{moveZ:-1})).reason,'queued');
  assert.equal(journal.ready(),true);
  const commands=journal.next();
  assert.equal(commands.frame,0);
  assert.equal(commands.home.moveX,1);
  assert.equal(commands.away.moveZ,-1);
  assert.equal(journal.nextFrame,1);
  assert.equal(journal.submit(packet(0,'away',1)).reason,'already-confirmed');
});

test('E4 journal de-duplicates idempotent messages, rejects conflicts and sequence rollback',()=>{
  const journal=new LockstepJournal({maxBufferedFrames:3});
  const p=packet(0,'home',2,{moveZ:1});
  assert.equal(journal.submit(p).accepted,true);
  assert.equal(journal.submit(p).reason,'duplicate');
  assert.equal(journal.submit(packet(0,'home',2,{moveZ:-1})).reason,'conflicting-frame');
  assert.equal(journal.submit(packet(9,'away',1,{})).reason,'outside-buffer-window');
  assert.equal(journal.submit(packet(1,'home',1,{})).reason,'out-of-order-sequence');
  assert.equal(journal.submit(packet(0,'away',1,{})).reason,'queued');
  assert.equal(journal.ready(),true);
});

test('E4 packet delivery can be reordered without stalling a valid input timeline',()=>{
  const journal=new LockstepJournal();
  assert.equal(journal.submit(packet(1,'away',2,{moveZ:1})).accepted,true);
  assert.equal(journal.submit(packet(1,'home',2,{moveX:.2})).accepted,true);
  assert.equal(journal.ready(),false,'frame zero is not here yet');
  assert.equal(journal.submit(packet(0,'home',1,{moveX:-.5})).accepted,true);
  assert.equal(journal.submit(packet(0,'away',1,{moveZ:-1})).accepted,true);
  assert.equal(journal.ready(),true);
  const first=journal.next(),second=journal.next();
  assert.equal(first.frame,0);
  assert.equal(second.frame,1);
  assert.equal(second.home.moveX,.2);
  assert.equal(journal.nextFrame,2);
});

test('E4 fingerprint ignores object key order but detects state divergence',()=>{
  const a={ball:{x:1.23559,z:2},players:[{id:'A',x:1},{id:'B',x:-1}]};
  const b={players:[{x:1,id:'A'},{x:-1,id:'B'}],ball:{z:2,x:1.23559}};
  assert.equal(stateFingerprint(a),stateFingerprint(b));
  assert.notEqual(stateFingerprint(a),stateFingerprint({...a,ball:{x:1.35,z:2}}));
  assert.throws(()=>stateFingerprint({ball:{x:Infinity}}),TypeError);
});

test('E4 identical human packet streams drive identical 11v11 snapshots',()=>{
  const a=new FullMatchSimulation({localMultiplayer:true});
  const b=new FullMatchSimulation({localMultiplayer:true});
  a.start();b.start();
  const first=new LockstepJournal(),second=new LockstepJournal();
  const commands=[];
  for(let frame=0;frame<50;frame++){
    const home=packet(frame,'home',frame,{moveX:Math.round(Math.sin(frame/6)*1000)/1000});
    const away=packet(frame,'away',frame,{moveZ:Math.round(Math.cos(frame/5)*1000)/1000});
    // Arrival order reverses per journal. Same frame -> same state.
    assert.equal(first.submit(home).accepted,true);
    assert.equal(first.submit(away).accepted,true);
    assert.equal(second.submit(away).accepted,true);
    assert.equal(second.submit(home).accepted,true);
    const one=first.next(),two=second.next();
    a.step(1/60,one);
    b.step(1/60,two);
    const hashA=first.confirm(frame,a.state),hashB=second.confirm(frame,b.state);
    assert.equal(hashA,hashB);
    commands.push(one);
  }
  assert.deepEqual(a.state,b.state);
  assert.equal(first.report().confirmed,50);
  assert.equal(second.inspectPeer(49,first.confirmed.at(-1).hash).equal,true);
  const report=second.inspectPeer(49,'00000000');
  if(first.confirmed.at(-1).hash==='00000000')assert.equal(report.equal,true);
  else {
    assert.equal(report.equal,false);
    assert.equal(second.report().desync.frame,49);
  }
});

test('E4 confirmation rejects replay and skipped frames without corrupting history',()=>{
  const journal=new LockstepJournal({maxBufferedFrames:3});
  for(let frame=0;frame<2;frame++){
    assert.equal(journal.submit(packet(frame,'home',frame)).accepted,true);
    assert.equal(journal.submit(packet(frame,'away',frame)).accepted,true);
  }
  assert.equal(journal.next().frame,0);
  assert.throws(()=>journal.confirm(1,{tick:1}),RangeError,
    'later frame cannot be confirmed before earlier frame');
  const first=journal.confirm(0,{tick:0});
  assert.equal(typeof first,'string');
  assert.throws(()=>journal.confirm(0,{tick:99}),RangeError,
    'replaying a confirmed frame must not overwrite or append its checksum');
  assert.equal(journal.next().frame,1);
  const second=journal.confirm(1,{tick:1});
  assert.equal(typeof second,'string');
  assert.equal(journal.report().confirmed,2);
  assert.equal(journal.inspectPeer(0,first).equal,true);
  assert.equal(journal.inspectPeer(1,second).equal,true);
});
