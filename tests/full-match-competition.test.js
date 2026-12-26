import test from 'node:test';
import assert from 'node:assert/strict';
import {createLeague,leagueTable,recordLeagueResult,pendingLeagueFixtures,
  createCup,recordCupResult,pendingCupFixtures,serializeCompetition,restoreCompetition}
  from '../src/full-match-competition.js';
import {createCareer,careerStanding,careerFixtures,recordCareerResult,careerTransfer,
  trainCareerPlayer,setCareerTransferWindow,nextCareerSeason,saveCareer,loadCareer}
  from '../src/full-match-career.js';
import {demoFullMatchSetup} from '../src/full-match-formations.js';

const clubs=n=>Array.from({length:n},(_,i)=>({id:'club:'+i,name:'Fictional '+i}));
const careerClubs=()=>{
  const setup=demoFullMatchSetup();
  return ['home','away'].map(side=>({
    id:setup.teams[side].id,name:setup.teams[side].name,
    players:[...setup.teams[side].starters,...setup.teams[side].bench],
  }));
};

test('E3 schedules home-and-away league with every pair precisely twice',()=>{
  const league=createLeague(clubs(4));
  assert.equal(league.fixtures.length,12);
  assert.equal(new Set(league.fixtures.map(f=>f.id)).size,12);
  const pairs=new Map();
  for(const fixture of league.fixtures){
    const key=[fixture.home,fixture.away].sort().join('/');
    pairs.set(key,(pairs.get(key)||0)+1);
  }
  assert.equal(pairs.size,6);
  assert.ok([...pairs.values()].every(x=>x===2));
  assert.equal(createLeague(clubs(3)).fixtures.length,6);
  assert.equal(createLeague(clubs(4),{doubleRoundRobin:false}).fixtures.length,6);
});

test('E3 league table uses 3/1/0 points with deterministic tie breaker and immutable results',()=>{
  const initial=createLeague(clubs(2));
  const f=initial.fixtures[0];
  let next=recordLeagueResult(initial,f.id,{home:3,away:1});
  assert.equal(initial.fixtures[0].result,null,'Source schedule must remain unchanged');
  assert.equal(leagueTable(next)[0].id,f.home);
  assert.equal(leagueTable(next)[0].points,3);
  assert.equal(leagueTable(next)[0].goalsFor,3);
  assert.equal(pendingLeagueFixtures(next).length,1);
  assert.throws(()=>recordLeagueResult(next,f.id,{home:9,away:2}),/already/);
  const g=next.fixtures.find(x=>!x.result);
  next=recordLeagueResult(next,g.id,{home:0,away:0});
  assert.deepEqual(leagueTable(next).map(x=>x.points).sort((a,b)=>b-a),[4,1]);
  assert.equal(pendingLeagueFixtures(next).length,0);
  const restored=restoreCompetition(serializeCompetition(next));
  assert.deepEqual(restored,next);
  const manipulated=JSON.parse(serializeCompetition(next));
  manipulated.fixtures[0].home='other:team';
  assert.throws(()=>restoreCompetition(JSON.stringify(manipulated)),/Tampered/);
});

test('E3 knockout bracket supports byes, penalties, final and validated reload',()=>{
  let cup=createCup(clubs(5));
  assert.equal(cup.rounds[0].fixtures.length,4);
  assert.equal(pendingCupFixtures(cup).length,1);
  const first=pendingCupFixtures(cup)[0];
  assert.throws(()=>recordCupResult(cup,first.id,{home:2,away:2}),/winner/);
  cup=recordCupResult(cup,first.id,{home:2,away:2},{penaltyWinner:'away'});
  assert.equal(cup.rounds.length,2);
  assert.equal(pendingCupFixtures(cup).length,2);
  for(const f of pendingCupFixtures(cup)){
    cup=recordCupResult(cup,f.id,{home:1,away:0});
  }
  assert.equal(pendingCupFixtures(cup).length,1);
  const final=pendingCupFixtures(cup)[0];
  cup=recordCupResult(cup,final.id,{home:3,away:2});
  assert.equal(cup.winner,final.home);
  assert.equal(pendingCupFixtures(cup).length,0);
  assert.deepEqual(restoreCompetition(serializeCompetition(cup)),cup);
  const tampered=JSON.parse(serializeCompetition(cup));
  tampered.winner='fake';
  assert.throws(()=>restoreCompetition(JSON.stringify(tampered)),/winner/);
});

test('E3 manager career supports fixtures, training, transfer ledgers and round-trip saves',()=>{
  const teams=careerClubs();
  const initial=createCareer({clubs:teams,managerClubId:teams[0].id,seedBudget:1000});
  assert.equal(initial.clubs[0].players.length,17);
  assert.equal(initial.season,1);
  const fid=careerFixtures(initial)[0].id;
  let next=recordCareerResult(initial,fid,{home:1,away:2});
  assert.equal(initial.league.fixtures[0].result,null);
  assert.equal(careerStanding(next).reduce((a,b)=>a+b.played,0),2);
  const name=next.clubs[0].players[0].id;
  next=trainCareerPlayer(next,name,{sessions:3});
  assert.equal(next.clubs[0].players[0].developmentXP,75);
  const transferred=teams[1].players.at(-1).id;
  next=careerTransfer(next,{playerId:transferred,
    fromClubId:teams[1].id,toClubId:teams[0].id,fee:220});
  assert.equal(next.budgets[teams[0].id],780);
  assert.equal(next.budgets[teams[1].id],1220);
  assert.equal(next.clubs[0].players.length,18);
  assert.equal(next.clubs[1].players.length,16);
  assert.ok(next.clubs[0].players.some(p=>p.id===transferred));
  const loaded=loadCareer(saveCareer(next));
  assert.deepEqual(loaded,next);
  next=setCareerTransferWindow(next,false);
  assert.throws(()=>careerTransfer(next,{playerId:teams[1].players[0].id,
    fromClubId:teams[1].id,toClubId:teams[0].id,fee:1}),/window/);
});

test('E3 career refuses invalid swaps, oversized budgets and next season without completion',()=>{
  const teams=careerClubs();
  let career=createCareer({clubs:teams,managerClubId:teams[0].id,seedBudget:40});
  assert.throws(()=>careerTransfer(career,{playerId:teams[1].players[0].id,
    fromClubId:teams[1].id,toClubId:teams[0].id,fee:41}),/budget/);
  assert.throws(()=>nextCareerSeason(career),/all results/);
  for(const match of careerFixtures(career))
    career=recordCareerResult(career,match.id,{home:0,away:0});
  const following=nextCareerSeason(career);
  assert.equal(following.season,2);
  assert.equal(following.league.fixtures.every(f=>f.result===null),true);
  assert.equal(following.clubs[0].players.length,career.clubs[0].players.length);
  assert.equal(following.budgets[teams[0].id],40);
  const corrupted=JSON.parse(saveCareer(career));
  corrupted.budgets[teams[0].id]=-1;
  assert.throws(()=>loadCareer(JSON.stringify(corrupted)),/budgets/);
  assert.throws(()=>createCareer({clubs:teams,managerClubId:'invalid'}),RangeError);
});


test('E3 career cannot transfer the last registered goalkeeper away',()=>{
  const clubs=careerClubs();
  clubs[1].players=clubs[1].players.filter(p=>p.primaryPosition!=='GK'||p.slot==='GK');
  const career=createCareer({clubs,managerClubId:clubs[0].id});
  const keeper=clubs[1].players.find(p=>p.primaryPosition==='GK');
  assert.throws(()=>careerTransfer(career,{playerId:keeper.id,
    fromClubId:clubs[1].id,toClubId:clubs[0].id,fee:100}),/goalkeeper/);
});
