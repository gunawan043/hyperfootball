/**
 * E2: deterministic IFAB-inspired 11v11 decisions. This is a gameplay
 * approximation, NOT certified officiating or video-review logic.
 */
export const FULL_RULES = Object.freeze({
  substitutions:5, substitutionWindows:3, maxYellow:2,
  offsideTolerance:0.035, tackleDistance:1.55, advantageSeconds:2.5,
});
const finite = value => typeof value==='number'&&Number.isFinite(value);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const attackSign=v=>v===-1?-1:1;
const other=t=>t==='home'?'away':'home';

export function checkOffside({passer,receiver,ball,defenders,direction=1,
  restart='open-play',tolerance=FULL_RULES.offsideTolerance}={}) {
  if(['throw-in','corner','goal-kick'].includes(restart))
    return Object.freeze({offside:false,reason:'restart-exemption'});
  if(!passer||!receiver||!ball||!Array.isArray(defenders)
    ||defenders.length<2||![passer,receiver,ball,...defenders].every(p=>finite(p.x)&&finite(p.z)))
    throw new TypeError('Offside requires passer, receiver, ball and two defenders');
  if(passer.id===receiver.id||passer.team!==receiver.team)
    return Object.freeze({offside:false,reason:'not-a-teammate-receiver'});
  const dir=attackSign(direction),forward=receiver.z*dir;
  if(forward<=tolerance)
    return Object.freeze({offside:false,reason:'own-half'});
  if(forward<=(ball.z*dir)+tolerance)
    return Object.freeze({offside:false,reason:'level-or-behind-ball'});
  const lastTwo=[...defenders].sort((a,b)=>b.z*dir-a.z*dir).slice(0,2);
  const line=lastTwo[1].z*dir;
  if(forward<=line+tolerance)
    return Object.freeze({offside:false,reason:'level-with-second-last-opponent',line:line*dir});
  return Object.freeze({
    offside:true,reason:'beyond-ball-and-second-last-opponent',
    playerId:receiver.id,line:line*dir,spot:{x:receiver.x,z:receiver.z},
  });
}

/** A foul only occurs on a *deliberate* tackle attempt in contact distance. */
export function evaluateTackle({tackler,victim,ball,fromBehind=false,playedBall=false,
  force=0,field,attackDirection}={}) {
  if(!tackler||!victim||tackler.team===victim.team||!ball)
    throw new TypeError('Opposing tackler, victim, and ball are required');
  if(![tackler.x,tackler.z,victim.x,victim.z,ball.x,ball.z].every(finite))
    throw new TypeError('Tackle positions must be finite');
  if(dist(tackler,victim)>FULL_RULES.tackleDistance)
    return Object.freeze({foul:false,reason:'outside-contact-range'});
  const dangerous=clamp(finite(force)?force:0,0,1);
  if(playedBall&&!fromBehind&&dangerous<0.79)
    return Object.freeze({foul:false,reason:'ball-won'});
  const severity=dangerous+(fromBehind?0.29:0)+(playedBall?-0.15:0);
  if(severity<0.37) return Object.freeze({foul:false,reason:'fair-contact'});
  const card=severity>=1.05?'red':severity>=.67?'yellow':null;
  const width=field?.width??68, length=field?.length??105;
  const dir=attackSign(attackDirection);
  const penalty=victim.z*dir >= length/2-16.5
    && Math.abs(victim.x)<=Math.min(width/2,20.16);
  return Object.freeze({
    foul:true,against:tackler.team,awardedTo:victim.team,
    type:penalty?'penalty':'direct-free-kick',card,
    spot:Object.freeze({x:victim.x,z:victim.z}),
    severity:Number(severity.toFixed(3)),
  });
}

/** Returns a new discipline record; caller must persist it in its match state. */
export function applyCard(current={},decision) {
  const before={yellow:Number.isInteger(current.yellow)?current.yellow:0,
    red:Boolean(current.red)};
  if(!decision||!['yellow','red',null,undefined].includes(decision))
    throw new TypeError('Unknown card decision');
  if(before.red||!decision) return Object.freeze({...before,sentOff:before.red});
  const yellow=before.yellow+(decision==='yellow'?1:0);
  const red=decision==='red'||yellow>=FULL_RULES.maxYellow;
  return Object.freeze({yellow,red,sentOff:red,
    reason:decision==='red'?'straight-red':red?'second-yellow':'caution'});
}

/** FIFA-style configurable 5 substitutions/3 windows; halftime is free. */
export function checkSubstitution({phase,side,offId,onId,active,bench,sentOff=[],
  substitutions=0,windowsUsed=0,windowAlreadyOpen=false,
  limits=FULL_RULES}={}) {
  const reject=reason=>Object.freeze({allowed:false,reason});
  if(!['ready','stoppage','halftime'].includes(phase))return reject('not-a-stoppage');
  if(!['home','away'].includes(side))return reject('invalid-team');
  if(!Array.isArray(active)||!Array.isArray(bench)||!Array.isArray(sentOff))
    return reject('invalid-rosters');
  if(typeof offId!=='string'||typeof onId!=='string'||offId===onId)
    return reject('invalid-player-pair');
  if(!active.includes(offId)||!bench.includes(onId))return reject('not-on-field-and-bench');
  if(sentOff.includes(onId)||sentOff.includes(offId))return reject('sent-off-player');
  if(substitutions>=limits.substitutions)return reject('substitution-limit');
  const consumesWindow=phase!=='halftime'&&phase!=='ready'&&!windowAlreadyOpen;
  if(consumesWindow&&windowsUsed>=limits.substitutionWindows)return reject('window-limit');
  return Object.freeze({allowed:true,reason:'accepted',consumesWindow});
}
