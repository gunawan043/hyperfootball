import {chooseFullLineup,fullMatchSetup} from './full-match-formations.js';

/**
 * Opt-in 11v11 FRIENDLY roster adapter, not a career or licensed-stat importer.
 * Club/player IDs and names are owned by the verified same-origin catalog.
 * Group position is only used to select a provisional game formation slot;
 * source teams/squad records never gain fabricated precise positions or OVR.
 */
export function apiFriendlyClubs(catalog,{formation='4-3-3'}={}) {
  const clubs=Array.isArray(catalog?.clubs)?catalog.clubs:[];
  return clubs.filter(club=>{
    if(club?.identityKind!=='real'||club.source?.provider!=='api-football'
      ||typeof club.id!=='string'
      ||!/^api-football:team:[1-9]\d{0,8}$/.test(club.id)
      ||!Array.isArray(club.players)||club.players.length<11)return false;
    try {chooseFullLineup(club,formation);return true;}catch{return false;}
  });
}

export function buildApiFriendlySetup({
  catalog,homeId,awayId,offlineHome,offlineAway,
  homeFormation='4-3-3',awayFormation='4-3-3',
}={}) {
  if(typeof homeId!=='string'||typeof awayId!=='string'||homeId===awayId)
    throw new TypeError('Two distinct friendly clubs are required');
  const clubs=apiFriendlyClubs(catalog);
  const candidates=[offlineHome,offlineAway,...clubs].filter(Boolean);
  const home=candidates.find(x=>x.id===homeId);
  const away=candidates.find(x=>x.id===awayId);
  if(!home||!away)throw new RangeError('Friendly club was not found in the verified catalog');
  if(!clubs.some(c=>c.id===home.id||c.id===away.id))
    throw new RangeError('At least one verified API club is required');
  // Slot assignment is provisional, not a provider claim of playing position.
  return fullMatchSetup({home,away,homeFormation,awayFormation});
}

/**
 * Main 11v11 MATCH mode: never substitute fictional opponents for a
 * supposedly real fixture. Both sides must come from the current validated
 * API response and pass the eleven-player / goalkeeper requirements.
 * Ratings, faces and precise positions remain unverified.
 */
export function buildRealMatchSetup({
  catalog, homeId, awayId, homeFormation='4-3-3',awayFormation='4-3-3',
}={}) {
  const clubs=apiFriendlyClubs(catalog);
  if(typeof homeId!=='string'||typeof awayId!=='string'
    ||homeId===awayId)
    throw new TypeError('Pertandingan 11v11 membutuhkan dua klub API berbeda.');
  const home=clubs.find(club=>club.id===homeId);
  const away=clubs.find(club=>club.id===awayId);
  if(!home||!away)throw new RangeError(
    'Pilih dua klub nyata yang tersedia dari respons API saat ini.');
  // A transfer or divergent weekly cache may momentarily publish the same
  // provider player under two clubs. Never start a real match with duplicated
  // player identities, including players currently on the bench.
  const homePlayers=new Set();
  for(const player of home.players) {
    if(typeof player?.id!=='string'||!/^api-football:player:[1-9]\d*$/.test(player.id)
      ||homePlayers.has(player.id))
      throw new RangeError('Identitas pemain klub kandang tidak valid.');
    homePlayers.add(player.id);
  }
  const awayPlayers=new Set();
  for(const player of away.players) {
    if(typeof player?.id!=='string'||!/^api-football:player:[1-9]\d*$/.test(player.id)
      ||awayPlayers.has(player.id)||homePlayers.has(player.id))
      throw new RangeError('Identitas pemain kedua klub bertabrakan.');
    awayPlayers.add(player.id);
  }
  return fullMatchSetup({home,away,homeFormation,awayFormation});
}
