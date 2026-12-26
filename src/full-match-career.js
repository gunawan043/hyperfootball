import {createLeague,leagueTable,pendingLeagueFixtures,recordLeagueResult,
  restoreCompetition,serializeCompetition} from './full-match-competition.js';

/**
 * E3 Career Mode prototype: fictional offline manager ledger and training XP.
 * Player IDs/profile ratings stay unchanged; real-world club finance, wages,
 * faces, injuries and official transfer prices are NOT fabricated.
 */
const safeId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id);
const safeMoney=value=>Number.isSafeInteger(value)&&value>=0&&value<=1e12;
const clone=value=>structuredClone(value);
const owned=(career,id)=>career.clubs.find(c=>c.id===id);
const manager=(career)=>career.managerClubId;
function validateClubs(clubs) {
  if(!Array.isArray(clubs)||clubs.length<2||clubs.length>20)
    throw new RangeError('Career mode needs 2–20 clubs');
  const ids=new Set(),players=new Set();
  return clubs.map(club=>{
    if(!safeId(club?.id)||ids.has(club.id)
      ||typeof club.name!=='string'||!club.name.trim()||club.name.length>80)
      throw new TypeError('Invalid or duplicate career club');
    ids.add(club.id);
    if(!Array.isArray(club.players)||club.players.length<11||club.players.length>64)
      throw new RangeError('Every career club needs 11–64 players');
    const teamPlayers=club.players.map(p=>{
      if(!safeId(p?.id)||players.has(p.id)||typeof p.name!=='string'||!p.name.trim())
        throw new TypeError('Duplicate or invalid career player ID');
      players.add(p.id);
      return {id:p.id,name:p.name.slice(0,80),
        primaryPosition:p.primaryPosition||null,developmentXP:0};
    });
    return {id:club.id,name:club.name.trim(),players:teamPlayers};
  });
}
export function createCareer({clubs,managerClubId,seedBudget=20_000_000}={}) {
  const entries=validateClubs(clubs);
  if(!entries.some(x=>x.id===managerClubId))throw new RangeError('Manager club unavailable');
  if(!safeMoney(seedBudget))throw new RangeError('Virtual budget invalid');
  return {
    schemaVersion:1,mode:'career',season:1,managerClubId,transferWindowOpen:true,
    clubs:entries,
    budgets:Object.fromEntries(entries.map(x=>[x.id,seedBudget])),
    league:createLeague(entries.map(x=>({id:x.id,name:x.name}))),
    history:[],
  };
}
export function careerStanding(career) {
  if(career?.mode!=='career')throw new TypeError('Career not initialized');
  return leagueTable(career.league);
}
export function careerFixtures(career) {
  if(career?.mode!=='career')throw new TypeError('Career not initialized');
  return pendingLeagueFixtures(career.league);
}
export function recordCareerResult(career,fixtureId,score) {
  if(career?.mode!=='career')throw new TypeError('Career not initialized');
  const next=clone(career);
  next.league=recordLeagueResult(career.league,fixtureId,score);
  next.history.push({type:'match',season:next.season,fixtureId,
    homeGoals:score.home,awayGoals:score.away});
  return next;
}
export function setCareerTransferWindow(career,open) {
  if(career?.mode!=='career'||typeof open!=='boolean')throw new TypeError('Invalid transfer window');
  return {...clone(career),transferWindowOpen:open};
}
export function careerTransfer(career,{playerId,fromClubId,toClubId,fee}={}) {
  if(career?.mode!=='career'||!career.transferWindowOpen)
    throw new Error('Transfers are unavailable outside the transfer window');
  if(!safeId(playerId)||!safeId(fromClubId)||!safeId(toClubId)
    ||fromClubId===toClubId||!safeMoney(fee))
    throw new TypeError('Invalid transfer terms');
  if(fromClubId!==career.managerClubId&&toClubId!==career.managerClubId)
    throw new Error('Career player only manages their own club transactions');
  const next=clone(career);
  const from=owned(next,fromClubId),to=owned(next,toClubId);
  if(!from||!to)throw new TypeError('Unknown transfer club');
  const index=from.players.findIndex(p=>p.id===playerId);
  if(index<0)throw new TypeError('Player does not belong to seller');
  if(from.players.length<=11)throw new Error('Cannot transfer below 11 eligible roster members');
  if(from.players[index].primaryPosition==='GK'
    &&from.players.filter(p=>p.primaryPosition==='GK').length<=1)
    throw new Error('Cannot transfer the final eligible goalkeeper');
  if(to.players.length>=64)throw new Error('Receiving roster is full');
  if(next.budgets[toClubId]<fee)throw new Error('Insufficient virtual transfer budget');
  const [player]=from.players.splice(index,1);
  to.players.push(player);
  next.budgets[toClubId]-=fee;
  next.budgets[fromClubId]+=fee;
  next.history.push({type:'transfer',season:next.season,playerId,fromClubId,toClubId,fee});
  return next;
}
export function trainCareerPlayer(career,playerId,{sessions=1}={}) {
  if(career?.mode!=='career'||!safeId(playerId)
    ||!Number.isInteger(sessions)||sessions<1||sessions>5)
    throw new TypeError('Training sessions must be 1–5');
  const next=clone(career);
  const athlete=owned(next,manager(next))?.players.find(p=>p.id===playerId);
  if(!athlete)throw new TypeError('Only manager team players may train');
  athlete.developmentXP=Math.min(10000,(athlete.developmentXP||0)+sessions*25);
  next.history.push({type:'training',season:next.season,playerId,sessions});
  return next;
}
export function nextCareerSeason(career) {
  if(career?.mode!=='career')throw new TypeError('Career not initialized');
  if(pendingLeagueFixtures(career.league).length)
    throw new Error('Season must have all results before advancing');
  const next=clone(career);
  next.season++;
  next.transferWindowOpen=true;
  next.league=createLeague(next.clubs.map(({id,name})=>({id,name})));
  next.history.push({type:'new-season',season:next.season});
  return next;
}
export function saveCareer(career) {
  if(career?.mode!=='career'||career.schemaVersion!==1)
    throw new TypeError('Unsupported career schema');
  const text=JSON.stringify(career);
  if(new TextEncoder().encode(text).length>2*1024*1024)
    throw new RangeError('Save slot exceeds two MiB');
  return text;
}
export function loadCareer(text) {
  if(typeof text!=='string'||new TextEncoder().encode(text).length>2*1024*1024)
    throw new RangeError('Invalid career save size');
  let saved;
  try{saved=JSON.parse(text)}catch{throw new TypeError('Invalid career save JSON')}
  if(saved?.mode!=='career'||saved?.schemaVersion!==1
    ||!Number.isInteger(saved.season)||saved.season<1||saved.season>9999
    ||typeof saved.transferWindowOpen!=='boolean')
    throw new TypeError('Unsupported career save');
  const clubs=validateClubs(saved.clubs);
  if(!clubs.some(c=>c.id===saved.managerClubId))
    throw new TypeError('Career manager club no longer exists');
  if(!saved.budgets||Object.keys(saved.budgets).length!==clubs.length
    ||clubs.some(c=>!safeMoney(saved.budgets[c.id])))
    throw new TypeError('Invalid club budgets');
  // Recreate all season fixtures and discard untrusted fixture metadata.
  const league=restoreCompetition(serializeCompetition(saved.league));
  if(league.kind!=='league'||league.clubs.length!==clubs.length
    ||league.clubs.some((team,i)=>team.id!==clubs[i].id))
    throw new TypeError('Career league differs from club roster');
  if(!Array.isArray(saved.history)||saved.history.length>100000)
    throw new TypeError('Invalid career history');
  for(const club of saved.clubs) for(const athlete of club.players) {
    if(!Number.isSafeInteger(athlete.developmentXP)||athlete.developmentXP<0
      ||athlete.developmentXP>10000)
      throw new TypeError('Invalid training XP');
  }
  return {...saved,clubs:clone(saved.clubs),league};
}
