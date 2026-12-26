import test from 'node:test';
import assert from 'node:assert/strict';
import { demoFullMatchSetup, fullMatchSetup } from '../src/full-match-formations.js';
import { createLeague, leagueTable } from '../src/full-match-competition.js';
import { createCareer, careerTransfer, trainCareerPlayer } from '../src/full-match-career.js';
import {
  nextCareerMatch, recordPlayedCareerMatch, finishCareerSeason,
} from '../src/full-match-fixture-session.js';

function game() {
  const demo=demoFullMatchSetup();
  const clubs=['home','away'].map(side=>{
    const entry=demo.teams[side];
    return {id:entry.id,name:entry.name,players:[...entry.starters,...entry.bench]};
  });
  const league=createLeague(clubs);
  const career=createCareer({clubs,managerClubId:clubs[0].id,seedBudget:1000});
  return {clubs,league,career};
}

test('E3 next round binds home/away to the correct 11v11 roster and reversed return leg',()=>{
  const {clubs}=game();
  let {league,career}=game();
  const first=nextCareerMatch(league,career);
  assert.equal(first.id,'L-0-0');
  assert.equal(first.home.id,clubs[0].id);
  assert.equal(first.away.id,clubs[1].id);
  assert.equal(fullMatchSetup({home:first.home,away:first.away}).teams.home.id,clubs[0].id);
  const outcome=recordPlayedCareerMatch(league,career,{
    fixtureId:first.id,homeClubId:first.home.id,awayClubId:first.away.id,
    score:{home:2,away:0},
  });
  league=outcome.league;career=outcome.career;
  const second=nextCareerMatch(league,career);
  assert.notEqual(second.id,first.id);
  assert.equal(second.home.id,clubs[1].id);
  assert.equal(second.away.id,clubs[0].id);
  assert.equal(fullMatchSetup({home:second.home,away:second.away}).teams.home.id,clubs[1].id);
  assert.throws(()=>recordPlayedCareerMatch(league,career,{
    fixtureId:first.id,homeClubId:first.home.id,awayClubId:first.away.id,
    score:{home:2,away:0},
  }),/tidak sesuai jadwal/);
  assert.throws(()=>recordPlayedCareerMatch(league,career,{
    fixtureId:second.id,homeClubId:second.away.id,awayClubId:second.home.id,
    score:{home:1,away:0},
  }),/tidak sesuai jadwal/);
  const done=recordPlayedCareerMatch(league,career,{
    fixtureId:second.id,homeClubId:second.home.id,awayClubId:second.away.id,
    score:{home:1,away:3},
  });
  assert.equal(nextCareerMatch(done.league,done.career),null);
  const table=leagueTable(done.league);
  assert.equal(table[0].id,clubs[0].id);
  assert.equal(table[0].played,2);
  assert.equal(table[0].points,6);
  assert.equal(table[1].points,0);
});

test('E3 a broken league/career pairing cannot record or delete previous results',()=>{
  const {league,career,clubs}=game();
  const separate=recordPlayedCareerMatch(league,career,{
    fixtureId:'L-0-0',homeClubId:clubs[0].id,awayClubId:clubs[1].id,
    score:{home:0,away:0},
  });
  assert.throws(()=>nextCareerMatch(separate.league,career),/tidak sinkron/);
  assert.throws(()=>recordPlayedCareerMatch(separate.league,career,{
    fixtureId:'L-R-0',homeClubId:clubs[1].id,awayClubId:clubs[0].id,
    score:{home:1,away:0},
  }),/tidak sinkron/);
  assert.throws(()=>finishCareerSeason(separate.league,career),/tidak sinkron/);
  assert.equal(career.league.fixtures[0].result,null);
  assert.equal(league.fixtures[0].result,null);
});

test('E3 career transfers affect the next playable roster without rewriting previous fixtures',()=>{
  let {league,career,clubs}=game();
  const first=nextCareerMatch(league,career);
  ({league,career}=recordPlayedCareerMatch(league,career,{
    fixtureId:first.id,homeClubId:first.home.id,awayClubId:first.away.id,
    score:{home:3,away:2},
  }));
  const purchased=career.clubs[1].players.find(p=>p.primaryPosition!=='GK').id;
  const moved=careerTransfer(career,{
    playerId:purchased,fromClubId:clubs[1].id,toClubId:clubs[0].id,fee:250,
  });
  career=moved;
  const next=nextCareerMatch(league,career);
  assert.equal(next.home.id,clubs[1].id);
  assert.equal(next.away.id,clubs[0].id);
  assert.ok(next.away.players.some(p=>p.id===purchased));
  assert.ok(!next.home.players.some(p=>p.id===purchased));
  assert.equal(fullMatchSetup({home:next.home,away:next.away}).teams.away.id,clubs[0].id);
  next.away.players.push({id:'temporary',name:'tamper',primaryPosition:'ST'});
  assert.equal(career.clubs[0].players.some(p=>p.id==='temporary'),false,
    'the next-fixture preview must not mutate the save slot');
});

test('E3 season transition is locked until completion and carries finances and training XP',()=>{
  let {league,career,clubs}=game();
  assert.throws(()=>finishCareerSeason(league,career),/Selesaikan semua pertandingan/);
  const trained=career.clubs[0].players.find(p=>p.primaryPosition!=='GK').id;
  career=trainCareerPlayer(career,trained,{sessions:2});
  for(const score of [{home:1,away:1},{home:0,away:1}]){
    const fixture=nextCareerMatch(league,career);
    ({league,career}=recordPlayedCareerMatch(league,career,{
      fixtureId:fixture.id,homeClubId:fixture.home.id,awayClubId:fixture.away.id,score,
    }));
  }
  const newSeason=finishCareerSeason(league,career);
  assert.equal(newSeason.career.season,2);
  assert.equal(newSeason.career.history.at(-1).type,'new-season');
  assert.equal(newSeason.career.clubs[0].players.find(p=>p.id===trained).developmentXP,50);
  assert.equal(newSeason.career.budgets[clubs[0].id],1000);
  assert.equal(nextCareerMatch(newSeason.league,newSeason.career).round,1);
  assert.equal(league.fixtures.every(f=>f.result!==null),true,
    'original archived results are not overwritten by the next season');
});
