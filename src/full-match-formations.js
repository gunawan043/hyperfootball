/**
 * E1: Eleven-a-side formations and lineup contracts, independent of 5v5.
 * Normalized coordinates preserve true 105 x 68 m geometry.  The existing
 * five-a-side roster/formation contracts are intentionally not modified.
 */
export const FULL_FIELD = Object.freeze({
  width: 68, length: 105, goalWidth: 7.32, goalHeight: 2.44,
  penaltyDepth: 16.5, penaltyWidth: 40.32,
  goalAreaDepth: 5.5, goalAreaWidth: 18.32,
  centreCircleRadius: 9.15, ballRadius: 0.11,
});

const formation = (id, label, rows) => Object.freeze({
  id, label, size: 11,
  spots: Object.freeze(rows.map(([slot, x, depth]) => Object.freeze({ slot, x, depth }))),
});
export const FULL_FORMATIONS = Object.freeze({
  '4-3-3': formation('4-3-3', '4-3-3', [
    ['GK',0,.04],['LB',-.38,.24],['LCB',-.14,.18],['RCB',.14,.18],['RB',.38,.24],
    ['LCM',-.27,.45],['CM',0,.40],['RCM',.27,.45],
    ['LW',-.40,.75],['ST',0,.81],['RW',.40,.75],
  ]),
  '4-4-2': formation('4-4-2', '4-4-2', [
    ['GK',0,.04],['LB',-.38,.24],['LCB',-.14,.18],['RCB',.14,.18],['RB',.38,.24],
    ['LM',-.40,.49],['LCM',-.14,.43],['RCM',.14,.43],['RM',.40,.49],
    ['LST',-.14,.79],['RST',.14,.79],
  ]),
  '4-2-3-1': formation('4-2-3-1', '4-2-3-1', [
    ['GK',0,.04],['LB',-.38,.24],['LCB',-.14,.18],['RCB',.14,.18],['RB',.38,.24],
    ['LDM',-.18,.37],['RDM',.18,.37],['LW',-.40,.64],['CAM',0,.62],['RW',.40,.64],
    ['ST',0,.83],
  ]),
  '4-2-2-2': formation('4-2-2-2', '4-2-2-2', [
    ['GK',0,.04],['LB',-.38,.24],['LCB',-.14,.18],['RCB',.14,.18],['RB',.38,.24],
    ['LDM',-.18,.39],['RDM',.18,.39],['LAM',-.31,.62],['RAM',.31,.62],
    ['LST',-.15,.82],['RST',.15,.82],
  ]),
  '3-5-2': formation('3-5-2', '3-5-2', [
    ['GK',0,.04],['LCB',-.26,.20],['CB',0,.15],['RCB',.26,.20],
    ['LWB',-.43,.45],['LDM',-.15,.40],['RDM',.15,.40],['RWB',.43,.45],
    ['CAM',0,.61],['LST',-.14,.80],['RST',.14,.80],
  ]),
});
export const FULL_FORMATION_IDS = Object.freeze(Object.keys(FULL_FORMATIONS));
const POSITION_GROUPS = Object.freeze({
  GK:'goalkeeper', LB:'defender', LCB:'defender', CB:'defender',
  RCB:'defender', RB:'defender', LWB:'defender', RWB:'defender',
  CDM:'midfielder', LDM:'midfielder', RDM:'midfielder',
  LM:'midfielder', LCM:'midfielder', CM:'midfielder', RCM:'midfielder',
  RM:'midfielder', CAM:'midfielder', LAM:'midfielder', RAM:'midfielder',
  LW:'attacker', RW:'attacker', ST:'attacker', LST:'attacker', RST:'attacker',
  CF:'attacker',
});
const hasOwn = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
const safeId = id => typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id);
const keeper = player => player?.positionGroup==='goalkeeper'
  || player?.primaryPosition==='GK' || player?.position==='GK' || player?.profile?.primaryPosition==='GK';
const group = player => player?.positionGroup || POSITION_GROUPS[player?.primaryPosition]
  || POSITION_GROUPS[player?.position] || 'unknown';
const wanted = slot => POSITION_GROUPS[slot] ?? 'unknown';

export function fullFormation(id='4-3-3') {
  if (!hasOwn(FULL_FORMATIONS,id)) throw new RangeError('Unknown eleven-a-side formation');
  return FULL_FORMATIONS[id];
}

export function fullFormationPosition(slot, formationId='4-3-3', direction=1, field=FULL_FIELD) {
  const found = fullFormation(formationId).spots.find(p=>p.slot===slot);
  if (!found || ![-1,1].includes(direction)) throw new RangeError('Invalid formation slot or attack direction');
  if (![field.width,field.length].every(v=>Number.isFinite(v)&&v>40))
    throw new TypeError('Invalid full-size football pitch');
  return Object.freeze({
    x: Number((found.x*field.width*.88).toFixed(4)),
    z: Number((direction * (-field.length/2+8+found.depth*(field.length-16))).toFixed(4)),
  });
}

export function canOccupyFullSlot(player,slot) {
  if (!player || !hasOwn(POSITION_GROUPS,slot)) return false;
  return slot==='GK' ? keeper(player) : !keeper(player);
}

export function chooseFullLineup(club,formationId='4-3-3') {
  const slots=fullFormation(formationId).spots;
  if (!Array.isArray(club?.players)||club.players.length<11)
    throw new RangeError('Eleven-a-side requires at least eleven roster members');
  const used=new Set(), line={};
  for(const {slot} of slots){
    const candidates=club.players.filter(p=>safeId(p?.id)&&!used.has(p.id)&&canOccupyFullSlot(p,slot));
    const exact=candidates.find(p=>p.primaryPosition===slot || p.position===slot);
    const sameGroup=candidates.find(p=>group(p)===wanted(slot));
    const chosen=exact || sameGroup || candidates[0];
    if(!chosen) throw new RangeError('Not enough eligible players for slot '+slot);
    line[slot]=chosen.id;
    used.add(chosen.id);
  }
  return Object.freeze(line);
}

export function validateFullLineup(club,lineup,formationId='4-3-3') {
  const errors=[];
  let spots;
  try {spots=fullFormation(formationId).spots;} catch {return {valid:false,errors:['unknown-formation']};}
  if(!Array.isArray(club?.players)||!lineup||typeof lineup!=='object'||Array.isArray(lineup))
    return {valid:false,errors:['missing-roster-or-lineup']};
  if(Object.keys(lineup).length!==11)errors.push('expected-exactly-eleven-slots');
  const rosterIds=new Set(), used=new Set();
  for(const p of club.players){
    if(!safeId(p?.id)||rosterIds.has(p.id))errors.push('duplicate-or-invalid-roster-id');
    else rosterIds.add(p.id);
  }
  for(const {slot} of spots){
    const id=lineup[slot];
    const p=club.players.find(p=>p.id===id);
    if(!safeId(id)||!p)errors.push('unknown-'+slot);
    else if(used.has(id))errors.push('duplicate-'+slot);
    else if(!canOccupyFullSlot(p,slot))errors.push('ineligible-'+slot);
    if(id)used.add(id);
  }
  return {valid:!errors.length,errors};
}

export function fullMatchSetup({home,away,homeFormation='4-3-3',awayFormation='4-3-3',
  homeLineup,awayLineup}={}) {
  if(!safeId(home?.id)||!safeId(away?.id)||home.id===away.id)
    throw new TypeError('Two distinct stable club IDs required');
  // Validate the entire matchday squads, not only the 22 starters. A
  // collision on the bench could otherwise enter play after a substitution.
  const squadIds=new Set();
  for(const club of [home,away]){
    if(!Array.isArray(club.players))throw new TypeError('Missing matchday squad');
    for(const player of club.players){
      if(!safeId(player?.id)||squadIds.has(player.id))
        throw new TypeError('Duplicate or invalid player ID in matchday squads');
      squadIds.add(player.id);
    }
  }
  const result={schemaVersion:2,format:'11v11',field:FULL_FIELD,teams:{}};
  const identifiers=new Set();
  for(const [side,club,formationId,draft] of [
    ['home',home,homeFormation,homeLineup],['away',away,awayFormation,awayLineup],
  ]){
    const lineup=draft ?? chooseFullLineup(club,formationId);
    const report=validateFullLineup(club,lineup,formationId);
    if(!report.valid)throw new TypeError(side+' lineup invalid: '+report.errors.join(','));
    const starters=fullFormation(formationId).spots.map(({slot})=>{
      const p=club.players.find(p=>p.id===lineup[slot]);
      if(identifiers.has(p.id))throw new TypeError('Player ID reused between clubs');
      identifiers.add(p.id);
      return Object.freeze({id:p.id,slot,name:String(p.name||p.id).slice(0,80),number:p.number??null,
        primaryPosition:p.primaryPosition||p.position||null});
    });
    const bench=club.players.filter(p=>!starters.some(s=>s.id===p.id)).map(p=>
      Object.freeze({id:p.id,name:String(p.name||p.id).slice(0,80),number:p.number??null,
        primaryPosition:p.primaryPosition||p.position||null,
        positionGroup:p.positionGroup??null}));
    result.teams[side]=Object.freeze({
      id:club.id,name:String(club.name||club.id).slice(0,80),
      formation:formationId,starters:Object.freeze(starters),bench:Object.freeze(bench),
    });
  }
  result.teams=Object.freeze(result.teams);
  return Object.freeze(result);
}

/** Strictly fictional roster for E-mode offline QA. Never a claim of real data. */
export function demoFullMatchSetup() {
  const roster=(side)=>({
    id:'prototype:full-'+side,name:'DEMO '+side.toUpperCase(),
    players:[
      {id:side+'-g',name:'DEMO GK',number:1,primaryPosition:'GK'},
      ...['LB','LCB','RCB','RB','LCM','CM','RCM','LW','ST','RW','LM','RM','CB','ST','GK','CM']
        .map((position,i)=>({id:side+'-'+(i+1),name:'DEMO '+String(i+2).padStart(2,'0'),
          number:i+2,primaryPosition:position})),
    ],
  });
  return fullMatchSetup({home:roster('home'),away:roster('away')});
}
