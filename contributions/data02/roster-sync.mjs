/** DATA-02 reference implementation. Server-only; no credentials on client. */
const BASE = 'https://v3.football.api-sports.io';
const POS = new Map([['Goalkeeper','GK'],['Defender','DEF'],['Midfielder','MID'],['Attacker','ATT']]);
const validId = n => Number.isSafeInteger(Number(n)) && Number(n) > 0;
const copy = value => structuredClone(value);

export function normalizeSquad(body, expectedTeamId) {
  if (!body || !Array.isArray(body.response) || (body.errors && Object.keys(body.errors).length)) throw Error('Invalid API response');
  const team = body.response.find(x => Number(x?.team?.id) === Number(expectedTeamId));
  if (!team || !Array.isArray(team.players) || !validId(team.team.id)) throw Error('Missing or mismatched team squad');
  const players = []; const seen = new Set();
  for (const p of team.players) {
    if (!validId(p?.id)) continue;
    const id = `api-football:${Number(p.id)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    players.push({id, source:'api-football', sourceId:Number(p.id), name:typeof p.name==='string'&&p.name.trim()?p.name.trim():null,
      teamId:Number(team.team.id), club:team.team.name?.trim()||null,
      number:Number.isInteger(p.number)&&p.number>=0?p.number:null,
      position:POS.get(p.position)||null, nationality:null,
      status:'active', ratingStatus:'unrated', attributes:null, ovr:null});
  }
  if (!players.length) throw Error('Squad contains no valid players');
  return {teamId:Number(team.team.id),club:team.team.name||null,players};
}

export function mergeSquads(previous, incomingByTeam, updatedAt) {
  const old = previous ?? {players:{},teams:{},matches:[],replays:[],updatedAt:null};
  const next = copy(old);
  next.players ??= {}; next.teams ??= {};
  const teamIds = new Set(incomingByTeam.map(s=>String(s.teamId)));
  if (teamIds.size!==incomingByTeam.length) throw Error('Duplicate team update');
  const allIncomingIds = new Set();
  for (const squad of incomingByTeam) {
    for(const p of squad.players) {
      if(allIncomingIds.has(p.id)) throw Error('Player assigned to multiple teams in one sync');
      allIncomingIds.add(p.id);
    }
  }
  for(const squad of incomingByTeam) {
    const teamId=String(squad.teamId);
    const oldMembers=next.teams[teamId]?.playerIds??[];
    const freshIds=new Set(squad.players.map(p=>p.id));
    for(const oldId of oldMembers){
      if(!freshIds.has(oldId) && next.players[oldId]?.teamId===squad.teamId) {
        next.players[oldId].lastTeamId=squad.teamId;
        next.players[oldId].teamId=null;
        next.players[oldId].club=null;
        next.players[oldId].status='departed';
      }
    }
    for(const player of squad.players) {
      const prior=next.players[player.id]??{};
      const preserve = Object.fromEntries(['attributes','ovr','ratingStatus','ratingSource','appearance','nationality','history'].filter(k=>prior[k]!==undefined).map(k=>[k,prior[k]]));
      next.players[player.id]={...prior,...player,...preserve,teamId:squad.teamId,club:squad.club,status:'active'};
      const originalTeamId=old.players?.[player.id]?.teamId ?? old.players?.[player.id]?.lastTeamId;
      if(originalTeamId!=null && originalTeamId!==squad.teamId) {
        next.players[player.id].history=[...(old.players[player.id].history??[]),{fromTeamId:originalTeamId,toTeamId:squad.teamId,at:updatedAt}];
        next.players[player.id].lastTeamId=originalTeamId;
      }
    }
    next.teams[teamId]={...(next.teams[teamId]??{}),teamId:squad.teamId,name:squad.club,playerIds:squad.players.map(p=>p.id),updatedAt};
  }
  for(const [teamId,team] of Object.entries(next.teams)) {
    if(!teamIds.has(teamId)) continue;
    team.playerIds=team.playerIds.filter(id=>next.players[id]?.teamId===Number(teamId));
  }
  next.updatedAt=updatedAt;
  return next;
}

export function evaluateInternalRating(attributes,position,weights) {
  if (!attributes || !weights?.[position]) return {status:'unrated',ovr:null,source:null};
  const pairs=Object.entries(weights[position]);
  if(!pairs.length || pairs.some(([name,w])=>!Number.isFinite(w)||w<0||!Number.isInteger(attributes[name])||attributes[name]<1||attributes[name]>99)) return {status:'unrated',ovr:null,source:null};
  const denominator=pairs.reduce((sum,[,w])=>sum+w,0);
  if(denominator<=0)return {status:'unrated',ovr:null,source:null};
  return {status:'internal',ovr:Math.max(1,Math.min(99,Math.round(pairs.reduce((sum,[k,w])=>sum+attributes[k]*w,0)/denominator))),source:'internal-position-weighted-v1'};
}

export class RosterSynchronizer {
  constructor({fetchImpl=globalThis.fetch,store,key,ttlMs=7*86400_000,clock=()=>Date.now()}={}) {
    if(!store?.read||!store?.write) throw Error('Server store requires read/write');
    this.fetchImpl=fetchImpl;this.store=store;this.key=key;this.ttlMs=ttlMs;this.clock=clock;
  }
  async refresh(teamIds,{force=false}={}) {
    if(!Array.isArray(teamIds)||!teamIds.length||teamIds.some(id=>!validId(id)))throw Error('Invalid team ids');
    const prior=await this.store.read();
    if(!force && prior?.updatedAt && this.clock()-Date.parse(prior.updatedAt)<this.ttlMs && teamIds.every(id=>prior.teams?.[id]))return {data:copy(prior),source:'cache',stale:false};
    if(!this.key) return {data:prior??null,source:'cache',stale:true,error:'API_FOOTBALL_KEY unavailable'};
    try {
      const squads=[];
      for(const id of [...new Set(teamIds.map(Number))]) {
        const url=`${BASE}/players/squads?team=${encodeURIComponent(id)}`;
        const response=await this.fetchImpl(url,{headers:{'x-apisports-key':this.key},signal:AbortSignal.timeout(12000)});
        if(!response.ok)throw Error(`API HTTP ${response.status}`);
        const body=await response.json();
        squads.push(normalizeSquad(body,id));
      }
      const result=mergeSquads(prior,squads,new Date(this.clock()).toISOString());
      await this.store.write(result);
      return {data:copy(result),source:'api',stale:false};
    }catch(error){return {data:prior??null,source:'cache',stale:true,error:String(error?.message??'API error')};}
  }
}

export function memoryStore(initial=null){let state=copy(initial);return {read:async()=>copy(state),write:async value=>{state=copy(value)}};}
