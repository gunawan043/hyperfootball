import {
  pendingLeagueFixtures, recordLeagueResult,
} from './full-match-competition.js';
import {
  careerFixtures, recordCareerResult, nextCareerSeason,
} from './full-match-career.js';

/**
 * Bind the next 11v11 match to the exact fixture and current CAREER squads.
 * A fixture's home/away clubs may reverse on the return leg. Reusing the
 * initial demo setup would record the score for the wrong club.
 */
export function nextCareerMatch(league,career) {
  const fixture=pendingLeagueFixtures(league)[0] || null;
  if(!fixture) {
    if(careerFixtures(career).length)
      throw new Error('Jadwal liga dan karier tidak sinkron.');
    return null;
  }
  const mirrored=careerFixtures(career)[0];
  if(!mirrored || mirrored.id!==fixture.id
    || mirrored.home!==fixture.home || mirrored.away!==fixture.away)
    throw new Error('Jadwal liga dan karier tidak sinkron.');
  const home=career.clubs.find(club=>club.id===fixture.home);
  const away=career.clubs.find(club=>club.id===fixture.away);
  if(!home||!away||home.id===away.id)
    throw new Error('Klub untuk jadwal pertandingan tidak tersedia.');
  return Object.freeze({
    id:fixture.id,round:fixture.round,
    home:structuredClone(home),away:structuredClone(away),
  });
}

/**
 * Atomically advance both ledgers from one completed game. The fixture ID
 * and orientation are mandatory so replaying one result cannot silently
 * credit a different fixture or the return leg.
 */
export function recordPlayedCareerMatch(league,career,{fixtureId,homeClubId,awayClubId,score}={}) {
  const bound=nextCareerMatch(league,career);
  if(!bound || !fixtureId || fixtureId!==bound.id
    || bound.home.id!==homeClubId || bound.away.id!==awayClubId)
    throw new Error('Hasil pertandingan tidak sesuai jadwal aktif.');
  const nextLeague=recordLeagueResult(league,bound.id,score);
  const nextCareer=recordCareerResult(career,bound.id,score);
  return {league:nextLeague,career:nextCareer};
}

/** Never destroy an unfinished season when a player selects "New Season". */
export function finishCareerSeason(league,career) {
  if(nextCareerMatch(league,career)!==null)
    throw new Error('Selesaikan semua pertandingan sebelum musim baru.');
  const updated=nextCareerSeason(career);
  return {league:structuredClone(updated.league),career:updated};
}
