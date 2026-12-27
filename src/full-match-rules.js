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

/**
 * IFAB Law 11: a defending player's controlled, deliberate play resets
 * an existing offside position. An accidental deflection, rebound or a
 * deliberate save does NOT. The class of contact must be observed by the
 * engine/animation system; a mere proximity check cannot infer intent.
 */
export function opponentTouchOffsideDecision({pending,defender,kind}={}) {
  if(!pending)return Object.freeze({valid:false,reset:false,reason:'no-pending-offside'});
  if(!defender||!['home','away'].includes(defender.team)||defender.team===pending.side)
    return Object.freeze({valid:false,reset:false,reason:'not-an-opponent'});
  if(!['deliberate-play','deflection','deliberate-save'].includes(kind))
    throw new TypeError('Unknown offside opponent contact kind');
  const reset=kind==='deliberate-play';
  return Object.freeze({valid:true,reset,
    reason:reset?'defender-deliberate-play':kind});
}

/**
 * A mere offside position or movement towards the ball is never enough.
 * Explicitly observed interference needs the player flagged at the
 * team-mate's touch, a nearby opponent, and actual impact on that opponent.
 */
export function offsideInterferenceDecision({
  pending,attacker,opponent,ball,kind,impacted=false,
}={}) {
  if(!pending||!attacker||!opponent||!ball
    ||pending.receiverId!==attacker.id||attacker.team!==pending.side
    ||opponent.team===attacker.team||!['challenge','obvious-action'].includes(kind)
    ||![attacker.x,attacker.z,opponent.x,opponent.z,ball.x,ball.z].every(finite))
    return Object.freeze({offside:false,reason:'no-valid-active-involvement'});
  if(!impacted)
    return Object.freeze({offside:false,reason:'no-impact-on-opponent'});
  if(dist(attacker,opponent)>2.1||dist(attacker,ball)>3)
    return Object.freeze({offside:false,reason:'not-close-to-challenge'});
  return Object.freeze({offside:true,reason:kind,
    spot:Object.freeze({x:attacker.x,z:attacker.z})});
}

/**
 * 2026/27 IFAB Law 12: goalkeeper hand control is only legal inside the
 * goalkeeper's own penalty area. This function uses the actual side and
 * second-half attack direction; it never infers a hand touch from foot play.
 */
export function keeperInsideOwnPenaltyArea({keeper,period=1,field}={}) {
  if(!keeper||!['home','away'].includes(keeper.team)||!finite(keeper.x)
    ||!finite(keeper.z)||![1,2].includes(period)||!field
    ||![field.width,field.length,field.penaltyDepth,field.penaltyWidth].every(finite))
    throw new TypeError('Valid goalkeeper position, period and pitch required');
  const direction=(keeper.team==='home'?1:-1)*(period===2?-1:1);
  const ownGoal=-direction*field.length/2;
  const depth=(keeper.z-ownGoal)*direction;
  return Math.abs(keeper.x)<=field.penaltyWidth/2+1e-8
    && depth>=-1e-8&&depth<=field.penaltyDepth+1e-8;
}

/**
 * A CORNER (not an indirect free kick) is the correct sanction for more
 * than eight seconds of hands/arms control in the goalkeeper's own box.
 * The 8 seconds do not apply to goal kicks or ball controlled by feet.
 */
export function goalkeeperEightSecondCorner({keeper,period=1,field,seconds,hands=false}={}) {
  if(!finite(seconds)||seconds<0)throw new RangeError('Invalid goalkeeper hold duration');
  if(!hands||seconds<=8+1e-8)return null;
  if(!keeperInsideOwnPenaltyArea({keeper,period,field}))return null;
  const direction=(keeper.team==='home'?1:-1)*(period===2?-1:1);
  const end=-direction;
  return Object.freeze({
    type:'corner',side:other(keeper.team),
    spot:Object.freeze({
      x:keeper.x<0?-field.width/2+.7:field.width/2-.7,
      z:end*(field.length/2-.5),
    }),
    reason:'goalkeeper-hand-control-over-eight-seconds',
  });
}

/**
 * Narrow Law 5/12 advantage heuristic for the current planar 11v11 LAB.
 * Only non-card, non-penalty contact fouls are considered. The victim must
 * STILL control the ball in a useful forward attacking position. Anything
 * reckless, a second yellow, red card or a penalty is whistled immediately.
 * This is intentionally not a full referee judgement / VAR model.
 */
export function shouldPlayAdvantage({decision,victim,ballOwnerId,field,direction=1}={}) {
  if(!decision?.foul||decision.type!=='direct-free-kick'||decision.card
    ||!victim||victim.team!==decision.awardedTo||victim.id!==ballOwnerId
    ||!finite(victim.z)||!field||!finite(field.length))
    return false;
  const forward=victim.z*attackSign(direction);
  return forward>field.length*.15;
}

/**
 * IFAB Laws 13, 15, 16 and 17: direct goal eligibility from a restart.
 * A ball untouched by another player after its initial restart kick/throw
 * must not be counted as a normal open-play goal in every circumstance.
 */
export function directRestartGoalDecision({type,side,goalFor}={}) {
  if(!['home','away'].includes(side)||!['home','away'].includes(goalFor))
    throw new TypeError('Restart scorer and goal end teams must be known');
  const restricted=new Set(['throw-in','offside','indirect-free-kick']);
  const recognised=new Set([...restricted,'direct-free-kick','goal-kick','corner']);
  if(!recognised.has(type))throw new TypeError('Unknown direct restart type');
  if(goalFor!==side)
    return Object.freeze({outcome:'corner',awardedTo:other(side),reason:'direct-own-goal'});
  if(restricted.has(type))
    return Object.freeze({outcome:'goal-kick',awardedTo:other(side),reason:'no-direct-goal'});
  return Object.freeze({outcome:'goal',awardedTo:side,reason:'direct-goal-permitted'});
}

/**
 * IFAB 2026/27 Law 13: an indirect free kick awarded to attackers inside
 * the defending goal area is placed at the nearest point on the area line
 * parallel to the goal line. Preserve the actual offence point elsewhere.
 */
export function indirectKickSpot({spot,defendingSide,period=1,field}={}) {
  if(!spot||!finite(spot.x)||!finite(spot.z)
    ||!['home','away'].includes(defendingSide)||![1,2].includes(period)
    ||!field||![field.length,field.goalAreaDepth,field.goalAreaWidth].every(finite))
    throw new TypeError('Invalid indirect free-kick position');
  const dir=(defendingSide==='home'?1:-1)*(period===2?-1:1);
  const goal=-dir*field.length/2;
  const depth=(spot.z-goal)*dir;
  const inside=Math.abs(spot.x)<=field.goalAreaWidth/2+1e-8
    && depth>=-1e-8&&depth<field.goalAreaDepth;
  return Object.freeze({
    x:spot.x,
    z:inside?goal+dir*field.goalAreaDepth:spot.z,
  });
}

/**
 * This is a decision on an observed *attempt to use hands*, not a random
 * animation collision. Goalkeepers may always trap a back-pass with their
 * feet. A deliberate kick "to" the keeper is different from an accidental
 * ball which a team-mate tried to pass to someone else.
 */
export function goalkeeperHandDecision({
  keeper,field,period=1,delivery=null,releasedOwnHands=false,
}={}) {
  if(!keeper||keeper.role!=='keeper'||!field)
    throw new TypeError('An active goalkeeper and pitch are required');
  const inOwnBox=keeperInsideOwnPenaltyArea({keeper,period,field});
  const targetKeeper=delivery?.kind==='deliberate-kick'
    &&delivery?.team===keeper.team&&delivery?.intendedKeeperId===keeper.id;
  const teammateThrow=delivery?.kind==='throw-in'&&delivery?.team===keeper.team;
  const illegalReason=!inOwnBox?'outside-own-penalty-area'
    : releasedOwnHands?'second-hand-touch-after-release'
      : teammateThrow?'direct-teammate-throw-in'
        : targetKeeper?'deliberate-teammate-kick':null;
  if(!illegalReason)return Object.freeze({allowed:true,reason:'lawful-keeper-catch'});
  const type=inOwnBox?'indirect-free-kick':'direct-free-kick';
  const spot=inOwnBox
    ? indirectKickSpot({spot:keeper,defendingSide:keeper.team,period,field})
    : Object.freeze({x:keeper.x,z:keeper.z});
  return Object.freeze({allowed:false,reason:illegalReason,
    type,awardedTo:other(keeper.team),spot});
}

/**
 * Law 12: disciplinary result of an OBSERVED handball offence.
 *
 * The observer must explicitly identify whether the hand contact denied
 * a goal/DOGSO or stopped a promising attack. Geometry by itself cannot
 * prove that the ball would have entered the goal. The 2026/27 Law 12
 * distinction is important: deliberate handball DOGSO = red everywhere
 * (apart from a goalkeeper inside their own penalty area); a non-deliberate
 * DOGSO handball punished by penalty = yellow, otherwise red.
 * A non-deliberate SPA handball in the area punished by penalty is NOT yellow.
 */
export function handballDisciplinaryDecision({
  deliberate=false,opportunity='none',deniesGoal=false,
  penalty=false,
}={}) {
  if(!['none','spa','dogso'].includes(opportunity))
    throw new TypeError('Unknown handball opportunity classification');
  if(typeof deliberate!=='boolean'||typeof deniesGoal!=='boolean'
    ||typeof penalty!=='boolean')
    throw new TypeError('Handball context flags must be booleans');
  const kind=deniesGoal?'dogso':opportunity;
  if(kind==='dogso')return Object.freeze(deliberate
    ?{card:'red',reason:'deliberate-handball-dogso'}
    :penalty
      ?{card:'yellow',reason:'non-deliberate-handball-dogso-penalty'}
      :{card:'red',reason:'non-deliberate-handball-dogso-outside-area'});
  if(kind==='spa')return Object.freeze(!deliberate&&penalty
    ?{card:null,reason:'non-deliberate-handball-spa-penalty-exception'}
    :{card:'yellow',reason:'handball-stops-promising-attack'});
  return Object.freeze({card:null,reason:'no-handball-disciplinary-opportunity'});
}

/**
 * Law 12 hand/arm offence based on an explicitly observed contact. Natural
 * accidental contact is generally not punishable; an immediate goal by the
 * same player following their own hand/arm touch is an exception. A teammate
 * scoring later does not automatically make the touch an offence.
 *
 * `opportunity` and `deniesGoal` must be independently observed, not
 * inferred from player proximity. A keeper inside their own penalty area
 * is exempt from this field-player handball path.
 */
export function evaluateHandball({
  player,field,period=1,deliberate=false,unnaturalArm=false,
  immediateScorer=false,opportunity='none',deniesGoal=false,
}={}) {
  if(!player||!['home','away'].includes(player.team)
    ||!finite(player.x)||!finite(player.z)||!field)
    throw new TypeError('Valid contacting player and pitch are required');
  if(player.role==='keeper'
    &&keeperInsideOwnPenaltyArea({keeper:player,period,field}))
    return Object.freeze({foul:false,reason:'keeper-in-own-area'});
  if(!deliberate&&!unnaturalArm&&!immediateScorer)
    return Object.freeze({foul:false,reason:'accidental-natural-arm'});
  const penalty=keeperInsideOwnPenaltyArea({keeper:player,period,field});
  const dir=(player.team==='home'?1:-1)*(period===2?-1:1);
  const discipline=handballDisciplinaryDecision({
    deliberate,opportunity,deniesGoal,penalty,
  });
  return Object.freeze({foul:true,reason:immediateScorer?'immediate-scorer-handball'
    :deliberate?'deliberate-handball':'unnatural-arm',
    awardedTo:other(player.team),card:discipline.card,
    cardReason:discipline.reason,
    type:penalty?'penalty':'direct-free-kick',
    spot:Object.freeze({x:penalty?0:player.x,
      z:penalty?(-dir)*(field.length/2-11):player.z})});
}

/**
 * Conservative Law 12 opportunity assessment for a ball-carrying attacker.
 * Count active opponents (excluding the offender) between the victim and goal.
 * These are explicit observed positions, never random guesses about intent.
 * A loose ball or missing positional context cannot establish DOGSO / SPA.
 */
export function assessFoulOpportunity({victim,offender,defenders,field,
  attackDirection=1,controlled=false}={}) {
  const none=Object.freeze({kind:null,reason:'insufficient-opportunity'});
  if(!controlled||!victim||!offender||!Array.isArray(defenders)||!field
    ||![victim.x,victim.z,offender.x,offender.z,field.width,field.length].every(finite)
    ||field.width<=0||field.length<=0)return none;
  const dir=attackSign(attackDirection);
  const goal=field.length/2;
  const forward=victim.z*dir;
  // A stationary ball carrier does not establish a clear attacking run.
  // This also protects existing non-card advantage decisions from false DOGSO.
  if(!finite(victim.vz)||victim.vz*dir<1.5)return none;
  const remaining=goal-forward;
  if(forward<=0||remaining<0)return none;
  const eligible=defenders.filter(p=>p&&p.id!==offender.id&&p.team===offender.team
    &&p.active!==false&&!p.discipline?.red&&finite(p.x)&&finite(p.z));
  // Missing defence snapshot must not be treated as an open goal.
  if(!eligible.length)return none;
  const ahead=eligible.filter(p=>p.z*dir>forward+.3);
  const central=Math.abs(victim.x)<=Math.min(12,field.width*.18);
  if(central&&remaining<=28&&ahead.length<=1)
    return Object.freeze({kind:'dogso',reason:'clear-goal-scoring-opportunity'});
  if(remaining<=45&&Math.abs(victim.x)<=Math.min(24,field.width*.4)
    &&ahead.length<=3)
    return Object.freeze({kind:'spa',reason:'promising-attack'});
  return none;
}

/**
 * 2026/27 Law 12, simplified disciplinary priority for goal opportunities.
 *
 * Inside the box, DOGSO is a caution ONLY when an actual attempt / challenge
 * for the ball was observed. Holding/pushing or an impossible ball challenge
 * remains a sending-off. Outside the box DOGSO is a sending-off regardless.
 * A penalty for an actual ball challenge also exempts a tactical SPA yellow.
 * Independent excessive-force reds and reckless yellows are never reduced.
 *
 * `attemptToPlayBall` must come from the observed action; proximity by itself
 * must not be mistaken for intent. This is a gameplay approximation.
 */
export function decideOpportunityCard({decision,opportunity,
  attemptToPlayBall=false}={}) {
  const existing=decision?.card??null;
  if(![null,'yellow','red'].includes(existing))
    throw new TypeError('Unknown underlying foul card');
  const outcome=(card,reason)=>Object.freeze({card,reason});
  if(!decision?.foul)return outcome(existing,'no-foul');
  if(existing==='red')return outcome('red','independent-serious-foul-play');
  if(opportunity?.kind==='dogso') {
    if(decision.type==='penalty'&&attemptToPlayBall===true)
      return outcome('yellow','dogso-penalty-genuine-ball-challenge');
    return outcome('red','dogso-no-penalty-ball-exception');
  }
  if(opportunity?.kind==='spa') {
    if(decision.type==='penalty'&&attemptToPlayBall===true)
      return outcome(existing,'spa-penalty-ball-challenge-exception');
    return outcome('yellow','stopping-promising-attack');
  }
  return outcome(existing,'no-extra-opportunity-sanction');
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
  if(!['yellow','red',null,undefined].includes(decision))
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
