import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePlayerSeasonPage} from '../src/api-player-season.js';

const valid=()=>({
  get:'players',errors:[],results:1,
  paging:{current:1,total:4},
  response:[{
    player:{id:405,name:'Fixture Player',age:25,photo:'https://evil.example/face.png'},
    statistics:[{
      team:{id:40},league:{id:39,name:'Premier League',season:2024},
      games:{appearences:20,minutes:1800,rating:'7.30'},
      goals:{total:4,assists:3},cards:{yellow:2,red:0},
    },{
      team:{id:99},league:{id:999,name:'Other Team',season:2024},
      games:{appearences:10},goals:{total:10},
    },{
      team:{id:40},league:{id:61,name:'Cup',season:2023},
      games:{appearences:10},goals:{total:10},
    }],
  }],
});

test('season stats preserve official match counts and first-three-page limit, never an OVR',()=>{
  const result=parsePlayerSeasonPage(valid(),{teamId:40,season:2024,page:1});
  assert.equal(result.teamId,40);
  assert.equal(result.season,2024);
  assert.equal(result.availablePages,3);
  assert.equal(result.totalPages,4);
  assert.equal(result.limited,true);
  assert.deepEqual(result.players,[{
    playerId:'api-football:player:405',
    name:'Fixture Player',competitions:[{
      leagueId:39,league:'Premier League',appearances:20,minutes:1800,
      goals:4,assists:3,yellowCards:2,redCards:0,
    }],
  }]);
  assert.ok(!JSON.stringify(result).includes('7.30'));
  assert.ok(!JSON.stringify(result).includes('evil.example'));
  assert.ok(!JSON.stringify(result).includes('Other Team'));
});

test('missing metrics remain null, and an empty free season is cached as an empty page',()=>{
  const blank=valid();
  blank.response[0].statistics=[{
    team:{id:40},league:{id:12,season:2024},
    games:{appearences:null,minutes:null},goals:{total:null,assists:null},
  }];
  assert.deepEqual(parsePlayerSeasonPage(blank,{teamId:40,season:2024,page:1}).players[0].competitions,
    [{leagueId:12,appearances:null,minutes:null,goals:null,assists:null,
      yellowCards:null,redCards:null}]);
  const empty={
    get:'players',errors:[],results:0,
    paging:{current:1,total:0},response:[],
  };
  const parsed=parsePlayerSeasonPage(empty,{teamId:40,season:2024,page:1});
  assert.equal(parsed.availablePages,0);
  assert.equal(parsed.players.length,0);
});

test('only valid queried team and requested season statistics are presented',()=>{
  const incoming=valid();
  incoming.response[0].statistics[0].team.id=99;
  const result=parsePlayerSeasonPage(incoming,{teamId:40,season:2024,page:1});
  assert.deepEqual(result.players[0].competitions,[]);
  assert.equal(result.players[0].name,'Fixture Player');
});

test('untrusted provider pagination and duplicate players fail closed',()=>{
  for(const broken of [
    {...valid(),get:'teams'},
    {...valid(),response:Array.from({length:21},()=>valid().response[0])},
    {...valid(),paging:{current:2,total:4}},
    {...valid(),paging:{current:1,total:10001}},
    {...valid(),response:[valid().response[0],valid().response[0]]},
    {...valid(),response:[{player:{id:4,name:'<script>'},statistics:[]}]},
  ]) assert.throws(()=>parsePlayerSeasonPage(broken,{teamId:40,season:2024,page:1}),TypeError);
  assert.throws(()=>parsePlayerSeasonPage(valid(),{teamId:40,season:2024,page:4}),TypeError);
  assert.throws(()=>parsePlayerSeasonPage(valid(),{teamId:40,season:2024,page:0}),TypeError);
});
