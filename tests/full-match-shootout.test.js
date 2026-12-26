import test from 'node:test';
import assert from 'node:assert/strict';
import {FullPenaltyShootout} from '../src/full-match-shootout.js';

test('E2 penalty shootout is deterministic, alternates shots, and creates a unique winner',()=>{
  const first=new FullPenaltyShootout({seed:76,kicksPerTeam:5});
  const second=new FullPenaltyShootout({seed:76,kicksPerTeam:5});
  let turns=0;
  while(first.state.status==='shooting'&&turns<100){
    const side=first.state.next;
    const attempt={side,aim:side==='home'?0.33:-0.42,
      keeperDive:side==='home'?-.4:.7,accuracy:side==='home'?0.99:0.3,power:.75};
    assert.deepEqual(first.take(attempt),second.take(attempt));
    turns++;
  }
  assert.equal(first.state.status,'finished');
  assert.equal(second.state.winner,first.state.winner);
  assert.ok(['home','away'].includes(first.state.winner));
  assert.ok(turns>=5&&turns<=100);
  assert.throws(()=>first.take({side:'home'}),/completed/);
});

test('E2 no winner before both have taken a sudden death attempt',()=>{
  const game=new FullPenaltyShootout({seed:1});
  game.state.kicks={home:5,away:5};
  game.state.score={home:3,away:3};
  game.state.next='home';
  const result=game.take({side:'home',accuracy:1});
  assert.equal(result.winner,null);
  assert.equal(game.state.next,'away');
  const next=game.take({side:'away',accuracy:0});
  if(game.state.score.home!==game.state.score.away){
    assert.equal(game.state.status,'finished');
    assert.ok(game.state.winner);
  }else{
    assert.equal(game.state.status,'shooting');
    assert.equal(game.state.next,'home');
  }
});

test('E2 invalid team, seed, and shot angle cannot alter score or kick count',()=>{
  assert.throws(()=>new FullPenaltyShootout({seed:0}),RangeError);
  assert.throws(()=>new FullPenaltyShootout({kicksPerTeam:1}),RangeError);
  const game=new FullPenaltyShootout();
  const before=game.snapshot();
  assert.throws(()=>game.take({side:'away'}),RangeError);
  assert.throws(()=>game.take({side:'home',aim:2}),TypeError);
  assert.throws(()=>game.take({side:'home',power:NaN}),TypeError);
  assert.deepEqual(game.snapshot(),before);
});
