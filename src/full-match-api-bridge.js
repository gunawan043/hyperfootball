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
