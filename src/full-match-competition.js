/**
 * E3 offline 11v11 competitions. No external fixtures, fabricated ratings,
 * league names or live API assumptions are embedded in this module.
 */
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id);
const record=value=>value&&typeof value==='object'&&!Array.isArray(value);
const clone=value=>structuredClone(value);
const validScore=score=>Number.isInteger(score)&&score>=0&&score<=99;
const clubsFor=input=>{
  if(!Array.isArray(input)||input.length<2||input.length>32)
    throw new RangeError('Competition requires 2–32 participating clubs');
  const clubs=input.map(item=>{
    if(!validId(item?.id)||typeof item?.name!=='string'||!item.name.trim()
      ||item.name.length>80)throw new TypeError('Invalid competition club');
    return {id:item.id,name:item.name.trim()};
  });
  if(new Set(clubs.map(c=>c.id)).size!==clubs.length)
    throw new TypeError('Clubs must have unique stable IDs');
  return clubs;
};
const newFixture=(id,round,home,away)=>({id,round,home,away,result:null});
const resultFor=(input)=>{
  if(!record(input)||!validScore(input.home)||!validScore(input.away))
    throw new TypeError('Score must be two non-negative integer goals');
  return {home:input.home,away:input.away};
};

export function createLeague(clubs,{doubleRoundRobin=true}={}) {
  const participants=clubsFor(clubs);
  const ring=participants.map(c=>c.id);
  if(ring.length%2)ring.push(null);
  const first=[];
  const count=ring.length;
  for(let round=0;round<count-1;round++){
    for(let slot=0;slot<count/2;slot++){
      const a=ring[slot],b=ring[count-1-slot];
      if(a===null||b===null)continue;
      const home=round%2===0?a:b,away=round%2===0?b:a;
      first.push(newFixture('L-'+round+'-'+slot,round+1,home,away));
    }
    ring.splice(1,0,ring.pop());
  }
  const second=doubleRoundRobin?first.map((f,index)=>
    newFixture('L-R-'+index,f.round+count-1,f.away,f.home)):[];
  return {schemaVersion:1,kind:'league',clubs:participants,
    doubleRoundRobin:Boolean(doubleRoundRobin),fixtures:[...first,...second]};
}

export function leagueTable(league) {
  if(league?.kind!=='league'||!Array.isArray(league.clubs)||!Array.isArray(league.fixtures))
    throw new TypeError('Invalid league');
  const rows=new Map(league.clubs.map(c=>[c.id,{id:c.id,name:c.name,
    played:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0,goalDifference:0,points:0}]));
  for(const f of league.fixtures){
    if(!f.result)continue;
    if(!rows.has(f.home)||!rows.has(f.away))throw new TypeError('Unknown team fixture');
    const home=rows.get(f.home),away=rows.get(f.away);
    home.played++;away.played++;
    home.goalsFor+=f.result.home;home.goalsAgainst+=f.result.away;
    away.goalsFor+=f.result.away;away.goalsAgainst+=f.result.home;
    if(f.result.home===f.result.away){home.draws++;away.draws++;home.points++;away.points++;}
    else if(f.result.home>f.result.away){home.wins++;away.losses++;home.points+=3;}
    else {away.wins++;home.losses++;away.points+=3;}
  }
  for(const row of rows.values())row.goalDifference=row.goalsFor-row.goalsAgainst;
  return [...rows.values()].sort((a,b)=>b.points-a.points||b.goalDifference-a.goalDifference||
    b.goalsFor-a.goalsFor||a.id.localeCompare(b.id));
}
export function recordLeagueResult(league,fixtureId,score) {
  if(league?.kind!=='league'||!Array.isArray(league.fixtures))
    throw new TypeError('Invalid league');
  const index=league.fixtures.findIndex(f=>f.id===fixtureId);
  if(index<0)throw new RangeError('Unknown fixture ID');
  if(league.fixtures[index].result)throw new Error('Fixture already has a result');
  const result=resultFor(score);
  const next=clone(league);
  next.fixtures[index].result=result;
  return next;
}
export function pendingLeagueFixtures(league) {
  if(league?.kind!=='league')throw new TypeError('Invalid league');
  return league.fixtures.filter(f=>!f.result).map(f=>clone(f));
}

/** Cup bracket with deterministic byes; a drawn knockout match must
 * explicitly supply penaltyWinner='home' or 'away'. */
export function createCup(clubs) {
  const participants=clubsFor(clubs);
  const count=2**Math.ceil(Math.log2(participants.length));
  const slots=participants.map(c=>c.id);
  while(slots.length<count)slots.push(null);
  const fixtures=[];
  for(let i=0;i<count/2;i++){
    const home=slots[i],away=slots[count-1-i];
    if(!home)continue;
    const fixture=newFixture('K-0-'+i,1,home,away);
    if(away===null)fixture.result={bye:true,winner:home};
    fixtures.push(fixture);
  }
  return {schemaVersion:1,kind:'cup',clubs:participants,
    rounds:[{number:1,fixtures}],winner:null};
}
export function recordCupResult(cup,fixtureId,score,{penaltyWinner=null}={}) {
  if(cup?.kind!=='cup'||cup.winner||!Array.isArray(cup.rounds))
    throw new TypeError('Invalid or completed cup');
  const next=clone(cup),round=next.rounds.at(-1);
  const fixture=round.fixtures.find(f=>f.id===fixtureId);
  if(!fixture||!fixture.away||fixture.result)throw new Error('Cup fixture already complete or missing');
  const result=resultFor(score);
  if(result.home===result.away&& !['home','away'].includes(penaltyWinner))
    throw new TypeError('Knockout draw requires explicit shootout winner');
  fixture.result={...result,winner:result.home===result.away
    ?fixture[penaltyWinner]:result.home>result.away?fixture.home:fixture.away,
    ...(result.home===result.away?{penaltyWinner}:{}),
  };
  if(round.fixtures.every(f=>f.result)){
    const advancing=round.fixtures.map(f=>f.result.winner);
    if(advancing.length===1)next.winner=advancing[0];
    else {
      const matches=[];
      for(let i=0;i<advancing.length;i+=2){
        if(!advancing[i+1]){
          matches.push({...newFixture('K-'+next.rounds.length+'-'+(i/2),
            next.rounds.length+1,advancing[i],null),
            result:{bye:true,winner:advancing[i]}});
        }else matches.push(newFixture('K-'+next.rounds.length+'-'+(i/2),
          next.rounds.length+1,advancing[i],advancing[i+1]));
      }
      const upcoming={number:next.rounds.length+1,fixtures:matches};
      next.rounds.push(upcoming);
      if(matches.length===1&&matches[0].result?.bye)
        next.winner=matches[0].result.winner;
    }
  }
  return next;
}
export function pendingCupFixtures(cup) {
  if(cup?.kind!=='cup')throw new TypeError('Invalid cup');
  if(cup.winner)return [];
  return cup.rounds.at(-1).fixtures.filter(f=>!f.result).map(clone);
}

/** Rebuild competitions from seed clubs and completed results. Never trust
 * arbitrary JSON "winner", game code, or fixture identity as input. */
export function serializeCompetition(value) {
  if(!record(value)||!['cup','league'].includes(value.kind))
    throw new TypeError('Unsupported competition snapshot');
  const text=JSON.stringify(value);
  if(new TextEncoder().encode(text).byteLength>1024*1024)
    throw new RangeError('Competition snapshot exceeds one MiB');
  return text;
}
export function restoreCompetition(text) {
  if(typeof text!=='string'||new TextEncoder().encode(text).byteLength>1024*1024)
    throw new RangeError('Invalid competition size');
  let saved;
  try {saved=JSON.parse(text);}catch{throw new TypeError('Invalid competition JSON');}
  if(!record(saved)||saved.schemaVersion!==1||!['cup','league'].includes(saved.kind))
    throw new TypeError('Unsupported competition schema');
  if(saved.kind==='league'){
    let next=createLeague(saved.clubs,{doubleRoundRobin:saved.doubleRoundRobin});
    if(!Array.isArray(saved.fixtures)||saved.fixtures.length!==next.fixtures.length)
      throw new TypeError('Fixture count differs from league schedule');
    for(let i=0;i<saved.fixtures.length;i++){
      const entry=saved.fixtures[i],expected=next.fixtures[i];
      if(entry.id!==expected.id||entry.home!==expected.home||entry.away!==expected.away
        ||entry.round!==expected.round)throw new TypeError('Tampered fixture');
      if(entry.result)next=recordLeagueResult(next,entry.id,entry.result);
    }
    return next;
  }
  let next=createCup(saved.clubs);
  if(!Array.isArray(saved.rounds)||saved.rounds.length>8)
    throw new TypeError('Invalid knockout rounds');
  for(const storedRound of saved.rounds){
    const round=next.rounds.find(r=>r.number===storedRound.number);
    if(!round||!Array.isArray(storedRound.fixtures)
      ||round.fixtures.length!==storedRound.fixtures.length)
      throw new TypeError('Invalid knockout round');
    for(let i=0;i<round.fixtures.length;i++){
      const f=storedRound.fixtures[i],expected=round.fixtures[i];
      if(f.id!==expected.id||f.home!==expected.home||f.away!==expected.away)
        throw new TypeError('Tampered cup fixture');
      if(f.result&&!expected.result)
        next=recordCupResult(next,f.id,f.result,{penaltyWinner:f.result.penaltyWinner});
    }
  }
  if(next.winner!==saved.winner)throw new TypeError('Tampered cup winner');
  return next;
}
