import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCatalog, parseRosterImport, mergeCatalog } from '../src/roster.js';
import { discoverClubs, clubFacets, describeClubCategory } from '../src/club-discovery.js';

const stamp = '2026-12-26T00:00:00.000Z';
const catalog = () => {
  const data = structuredClone(createDemoCatalog());
  data.clubs[0].country = 'Indonesia';
  data.clubs[0].league = 'Liga Prototipe';
  data.clubs[1].country = 'Indonesia';
  data.clubs[1].league = 'Liga Pantai';
  return data;
};

test('source-provided country/league survives normalizing, merge and re-import', () => {
  const original = catalog();
  const parsed = parseRosterImport(original, {now:stamp});
  assert.equal(parsed.clubs[0].country, 'Indonesia');
  assert.equal(parsed.clubs[0].league, 'Liga Prototipe');
  const mixed = mergeCatalog(createDemoCatalog(), parsed);
  assert.equal(mixed.clubs[0].country, 'Indonesia');
  assert.equal(mixed.clubs[1].league, 'Liga Pantai');
  const exportRoundtrip = parseRosterImport(mixed, {now:stamp});
  assert.equal(exportRoundtrip.clubs[0].league, 'Liga Prototipe');
  assert.equal(exportRoundtrip.clubs[1].country, 'Indonesia');
});

test('filter and facets do not invent region data or drop unspecified clubs by default', () => {
  const original = structuredClone(catalog());
  delete original.clubs[1].country;
  delete original.clubs[1].league;
  const parsed = parseRosterImport(original, {now:stamp});
  assert.deepEqual(clubFacets(parsed), {
    countries:['Indonesia'], leagues:['Liga Prototipe'], unspecifiedCountry:1, unspecifiedLeague:1,
  });
  assert.equal(discoverClubs(parsed).length, 2);
  assert.equal(discoverClubs(parsed, {country:'Indonesia'}).length, 1);
  assert.equal(discoverClubs(parsed, {league:'Liga Prototipe'}).length, 1);
  assert.equal(describeClubCategory(parsed.clubs[1]), 'Negara dan liga belum tersedia dari sumber');
});

test('league list follows country while unknown metadata stays visible under no filter', () => {
  const data = structuredClone(createDemoCatalog());
  data.clubs[0].country = 'Indonesia';
  data.clubs[0].league = 'Liga A';
  data.clubs[1].country = 'Saudi Arabia';
  data.clubs[1].league = 'Liga B';
  assert.deepEqual(clubFacets(data).countries, ['Indonesia','Saudi Arabia']);
  assert.deepEqual(clubFacets(data, {country:'Indonesia'}).leagues, ['Liga A']);
  assert.deepEqual(clubFacets(data, {country:'Saudi Arabia'}).leagues, ['Liga B']);
  assert.equal(discoverClubs(data, {country:'Indonesia', league:'Liga B'}).length, 0);
  assert.equal(discoverClubs(data, {country:'Saudi Arabia', league:'Liga B'})[0].name, 'SAMUDRA');
});

test('accent-insensitive search works across club, country and league names', () => {
  const data = catalog();
  data.clubs[0].name = 'Atlético Núsa';
  data.clubs[0].league = 'Liga Élite';
  assert.equal(discoverClubs(data, {query:'atletico'})[0].name, 'Atlético Núsa');
  assert.equal(discoverClubs(data, {query:'elite'})[0].name, 'Atlético Núsa');
  assert.equal(discoverClubs(data, {query:'INDOnesia'}).length, 2);
  assert.equal(discoverClubs(data, {query:'missing'}).length, 0);
});

test('API-Football squad feed preserves explicit country but never guesses competition', () => {
  const response = {
    get:'players/squads',errors:[],results:1,paging:{current:1,total:1},
    response:[{team:{id:67,name:'Test United',country:'Saudi Arabia'},players:[
      {id:101,name:'Goalie',number:1,position:'Goalkeeper'},
      {id:102,name:'Back',number:4,position:'Defender'},
      {id:103,name:'Mid',number:7,position:'Midfielder'},
      {id:104,name:'Wing',number:8,position:'Midfielder'},
      {id:105,name:'Forward',number:9,position:'Attacker'},
    ]}],
  };
  const parsed = parseRosterImport(response,{now:stamp});
  assert.equal(parsed.clubs[0].country,'Saudi Arabia');
  assert.equal(Object.hasOwn(parsed.clubs[0],'league'),false);
  assert.deepEqual(clubFacets(parsed).leagues,[]);
});

test('unsafe country or competition metadata fails closed without changing source', () => {
  const invalid = catalog();
  const preserved = structuredClone(invalid);
  invalid.clubs[0].country = {name:'Indonesia'};
  assert.throws(() => parseRosterImport(invalid,{now:stamp}),/Negara klub/);
  invalid.clubs[0].country = 'Indonesia';
  invalid.clubs[0].league = '';
  assert.throws(() => parseRosterImport(invalid,{now:stamp}),/Kompetisi klub/);
  assert.equal(preserved.clubs[0].country, 'Indonesia');
  assert.deepEqual(clubFacets(createDemoCatalog()).countries, []);
  assert.deepEqual(clubFacets(createDemoCatalog()).leagues, []);
});
