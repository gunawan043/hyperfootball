import {createDefaultLineup,validateLineup} from './roster.js';

/**
 * Training deep links do not activate the career or change 5v5 drill rules.
 * A 5v5 practice is a full 5-on-5 scrimmage, while the old "Latihan" button
 * still runs focused technical 2v1 drills.
 */
export function practiceEntry(search='',format='5v5') {
  const query=new URLSearchParams(search);
  return query.get('practice')===format;
}

/**
 * Select source-verified 5v5 clubs for a temporary practice. An old club
 * lingering in localStorage is NOT considered a newly fetched real roster.
 * One real club can train against the demo team; two can face each other.
 * The result is a selection draft only, never persisted by this helper.
 */
export function practiceFiveSelection(catalog, importedClubIds=[]) {
  const valid=club=>{
    if(!Array.isArray(club?.players))return false;
    const lineup=createDefaultLineup(club);
    return validateLineup(club,lineup).valid;
  };
  const imported=new Set(importedClubIds);
  const real=(catalog?.clubs??[]).filter(c=>imported.has(c.id)
    &&c.identityKind==='real'&&c.source?.provider==='api-football'&&valid(c));
  if(!real.length)throw new RangeError('Belum ada klub API dengan lima pemain yang sah.');
  const demo=(catalog?.clubs??[]).find(c=>c.identityKind!=='real'&&valid(c));
  const home=real[0],away=real[1]??demo;
  if(!away||home.id===away.id)throw new RangeError('Diperlukan dua klub berbeda untuk latihan.');
  return Object.freeze({
    homeClubId:home.id,awayClubId:away.id,
    homeLineup:createDefaultLineup(home),awayLineup:createDefaultLineup(away),
  });
}
