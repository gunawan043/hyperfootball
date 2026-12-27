import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemoCatalog,parseRosterImport,createMatchSetup,mergeCatalog}
  from '../src/roster.js';
import {applyRosterSource} from '../src/roster-source-client.js';
import {practiceEntry,practiceFiveSelection} from '../src/practice-entry.js';
import {TrainingSession} from '../src/session.js';

const provider=(id,name,players=7)=>({
  team:{id,name},players:Array.from({length:players},(_,i)=>({
    id:id*100+i+1,name:name+' Player '+(i+1),
    age:25,number:i+1,
    position:i===0?'Goalkeeper':i===1?'Defender':i===2||i===3?'Midfielder':'Attacker',
  })),
});
const feed=(clubs=[provider(80,'Sumber Satu'),provider(90,'Sumber Dua')])=>
  parseRosterImport({
    get:'players/squads',errors:[],results:clubs.length,paging:{current:1,total:1},
    response:clubs,
  },{now:'2026-12-27T04:00:00Z'});

test('training deep links are explicit, and focused old 2v1 training is not mislabeled 5v5',()=>{
  assert.equal(practiceEntry('?practice=5v5','5v5'),true);
  assert.equal(practiceEntry('?practice=11v11','11v11'),true);
  assert.equal(practiceEntry('?practice=11v11','5v5'),false);
  assert.equal(practiceEntry('?mode=training','5v5'),false);
  assert.equal(practiceEntry('?practice=practice','11v11'),false);
});

test('two freshly verified API clubs create five per side, preserve real names, no OVR guesses',()=>{
  const demo=createDemoCatalog();
  const result=applyRosterSource(demo,{status:'ready',catalog:feed()});
  assert.equal(result.importedClubs,2);
  assert.deepEqual(result.importedClubIds,['api-football:team:80','api-football:team:90']);
  const selection=practiceFiveSelection(result.catalog,result.importedClubIds);
  const setup=createMatchSetup(result.catalog,selection);
  assert.equal(setup.teams.home.id,'api-football:team:80');
  assert.equal(setup.teams.away.id,'api-football:team:90');
  assert.equal(setup.lineups.home.length,5);
  assert.equal(setup.lineups.away.length,5);
  assert.ok(setup.lineups.home.every(p=>p.playerId.startsWith('api-football:player:')));
  assert.ok(setup.lineups.home.every(p=>p.profile.ratings.overall===null
    ||p.profile?.ratings?.overall===undefined));
  const session=new TrainingSession({mode:'match',matchSetup:setup,localMultiplayer:false});
  const state=session.simulation.state;
  assert.equal(state.players.length,10);
  assert.equal(state.teams.home.name,'Sumber Satu');
  assert.equal(state.teams.away.name,'Sumber Dua');
  assert.equal(session.mode,'match','5v5 practice reuses 5v5 match engine, not the 2v1 drill');
  assert.equal(demo.clubs.length,2,'practice cannot mutate offline catalog');
});

test('one verified club selects a demo opponent, still with ten players',()=>{
  const real=applyRosterSource(createDemoCatalog(),{
    status:'ready',catalog:feed([provider(80,'Sumber Satu')]),
  });
  const selection=practiceFiveSelection(real.catalog,real.importedClubIds);
  const setup=createMatchSetup(real.catalog,selection);
  assert.equal(setup.teams.home.id,'api-football:team:80');
  assert.ok(setup.teams.away.id.startsWith('prototype:'));
  assert.equal(setup.lineups.home.length+setup.lineups.away.length,10);
});

test('no newly imported API clubs, invalid goalkeepers and locally persisted old teams are rejected',()=>{
  const demo=createDemoCatalog();
  assert.throws(()=>practiceFiveSelection(demo,[]),RangeError);
  const first=applyRosterSource(demo,{
    status:'ready',catalog:feed([provider(80,'Previously Cached')]),
  });
  const second=applyRosterSource(first.catalog,{
    status:'ready',catalog:feed([provider(90,'New Source')]),
  });
  assert.equal(second.catalog.clubs.some(c=>c.id==='api-football:team:80'),true);
  const choice=practiceFiveSelection(second.catalog,second.importedClubIds);
  assert.equal(choice.homeClubId,'api-football:team:90',
    'old locally stored real teams must never impersonate newly fetched data');
  const missingKeeper=structuredClone(feed([provider(91,'Goalkeeper Missing')]));
  missingKeeper.clubs[0].players.forEach(p=>{p.positionGroup='attacker';});
  assert.throws(()=>practiceFiveSelection({
    ...second.catalog,clubs:missingKeeper.clubs,
  },['api-football:team:91']),RangeError);
});

test('API fetch and selection is a draft only and never mutates demo saved lineups',()=>{
  const demo=createDemoCatalog(),before=structuredClone(demo);
  const imported=applyRosterSource(demo,{status:'partial',catalog:feed()});
  const choice=practiceFiveSelection(imported.catalog,imported.importedClubIds);
  const setup=createMatchSetup(imported.catalog,choice);
  assert.equal(setup.teams.home.name,'Sumber Satu');
  assert.deepEqual(demo,before);
  assert.equal(imported.status,'partial');
});
