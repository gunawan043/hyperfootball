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
