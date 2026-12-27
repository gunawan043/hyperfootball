/**
 * API-Football /players?team=ID&season=YYYY&page=N, restricted to the
 * provider's first 3 Free-plan pages. These are published season performance
 * statistics, NOT EA/FIFA player OVR or verified game abilities.
 *
 * The parser never returns player photos, nationality documents or external
 * URLs. Missing metrics remain null; never assign scores from a player's name.
 */
const goodString=(v,max=100)=>typeof v==='string'&&v.trim()
  &&v.trim().length<=max&&!/[\u0000-\u001f\u007f<>]/u.test(v.trim())
  ?v.trim():null;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max?v:null;
const metric=(v,max=100000)=>int(v,0,max);

export function parsePlayerSeasonPage(raw,{teamId,season,page}={}) {
  if(!Number.isSafeInteger(teamId)||teamId<1||teamId>999999999
    ||!Number.isSafeInteger(season)||season<2000||season>2100
    ||!Number.isSafeInteger(page)||page<1||page>3)
    throw new TypeError('Invalid server-controlled player statistics request.');
  if(raw?.get!=='players'||!Array.isArray(raw.response)
    ||raw.response.length>20||!Number.isSafeInteger(raw.paging?.current)
    ||raw.paging.current!==page||!Number.isSafeInteger(raw.paging?.total)
    ||(raw.paging.total<page
      &&!(page===1&&raw.paging.total===0&&raw.response.length===0))
    ||raw.paging.total>10000)
    throw new TypeError('Invalid player statistics pagination.');
  const seen=new Set();
  const players=raw.response.map(item=>{
    const id=int(item?.player?.id,1,999999999);
    const name=goodString(item?.player?.name,100);
    if(id===null||!name||seen.has(id)||!Array.isArray(item.statistics)
      ||item.statistics.length>30)
      throw new TypeError('Invalid player statistics record.');
    seen.add(id);
    const competitions=[];
    const usedLeagues=new Set();
    for(const entry of item.statistics){
      if(entry?.team?.id!==teamId
        ||Number(entry?.league?.season)!==season)continue;
      const leagueId=int(entry.league?.id,1,999999999);
      if(leagueId===null||usedLeagues.has(leagueId))
        throw new TypeError('Invalid season competition identity.');
      usedLeagues.add(leagueId);
      const league=goodString(entry.league?.name,100);
      competitions.push({
        leagueId,
        ...(league?{league}:{}),
        appearances:metric(entry.games?.appearences??entry.games?.appearances,1000),
        minutes:metric(entry.games?.minutes,100000),
        goals:metric(entry.goals?.total,1000),
        assists:metric(entry.goals?.assists,1000),
        yellowCards:metric(entry.cards?.yellow,1000),
        redCards:metric(entry.cards?.red,1000),
      });
    }
    return {
      playerId:'api-football:player:'+id,
      name,competitions,
    };
  });
  return {
    teamId,season,page,
    totalPages:raw.paging.total,
    availablePages:Math.min(3,raw.paging.total),
    limited:raw.paging.total>3,
    players,
  };
}
