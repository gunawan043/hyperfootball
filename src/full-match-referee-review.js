/**
 * 2026/27 IFAB-inspired VAR REVIEW ELIGIBILITY, not a video referee.
 *
 * This module does NOT observe video, declare clear errors, overturn a match
 * decision, or move a restart. An external evidenced decision is required.
 * A review is possible only before play is restarted. This conservative
 * foundation keeps gameplay deterministic and safe for later replay tools.
 */
const base=(eligible,mayCorrect,reason)=>Object.freeze({
  eligible,mayCorrect,reason,
});
const normal=new Set(['goal','penalty','direct-red','mistaken-identity']);

/**
 * `clearError` means verified clear-and-obvious error / serious missed
 * incident supplied by a future review observer, NOT guessed by the engine.
 * A clearly incorrect second caution is reviewable in 2026/27.
 * Incorrect corners are reviewable only when explicitly enabled by
 * competition rules and without delaying the restart.
 */
export function refereeReviewEligibility({
  incident,clearError=false,beforeRestart=true,cornerReviewEnabled=false,
}={}) {
  if(beforeRestart!==true)
    return base(false,false,'restart-already-taken');
  if(normal.has(incident))
    return base(true,clearError===true,
      clearError===true?'evidenced-error-needs-referee-decision':'review-category-only');
  if(incident==='second-caution')
    return clearError===true
      ?base(true,true,'clearly-incorrect-second-caution')
      :base(false,false,'second-caution-not-clearly-incorrect');
  if(incident==='corner')
    return cornerReviewEnabled===true&&clearError===true
      ?base(true,true,'optional-immediate-corner-correction')
      :base(false,false,'corner-option-not-applicable');
  return base(false,false,'not-var-reviewable');
}

/**
 * Immutable incident-time pitch evidence for deterministic playback.
 * This is a positional/ball-state observation, NOT a video image, and never
 * proves contact intent, a missed event, or a clear and obvious error.
 * Active athletes are sorted by stable ID to make evidence order independent
 * of roster insertion and thus suitable for lockstep/replay comparisons.
 */
export function captureRefereeEvidence({
  state,incident,offenderId=null,spot=null,
}={}) {
  if(!state||!Array.isArray(state.players)||!state.ball
    ||typeof incident!=='string'||!incident
    ||!Number.isFinite(state.elapsed)||![1,2].includes(state.period))
    throw new TypeError('Valid incident-time match state is required');
  const mark=spot??state.ball;
  if(!Number.isFinite(mark?.x)||!Number.isFinite(mark?.z))
    throw new TypeError('Referee incident position must be finite');
  const players=state.players
    .filter(p=>p.active&&!p.discipline?.red)
    .map(p=>{
      if(!['home','away'].includes(p.team)||typeof p.id!=='string'
        ||![p.x,p.z,p.vx,p.vz].every(Number.isFinite))
        throw new TypeError('Invalid athlete in review snapshot');
      return Object.freeze({
        id:p.id,team:p.team,role:p.role,
        x:p.x,z:p.z,vx:p.vx,vz:p.vz,
      });
    })
    .sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const ball=state.ball;
  if(![ball.x,ball.z,ball.vx,ball.vz].every(Number.isFinite))
    throw new TypeError('Invalid ball state for review');
  return Object.freeze({
    schemaVersion:1,
    source:'simulated-position-evidence-not-video',
    incident,
    offenderId,
    elapsed:state.elapsed,period:state.period,minute:state.minute,
    spot:Object.freeze({x:mark.x,z:mark.z}),
    ball:Object.freeze({x:ball.x,z:ball.z,vx:ball.vx,vz:ball.vz,
      owner:ball.owner??null,lastTouched:ball.lastTouched??null}),
    score:Object.freeze({home:state.score.home,away:state.score.away}),
    players:Object.freeze(players),
  });
}
