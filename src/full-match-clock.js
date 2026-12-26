/**
 * E2 Law 7: deterministic on-field match clock with referee-announced
 * MINIMUM additional time in each half. Durations are in scaled gameplay
 * seconds (duration=540 denotes a conventional 90-minute display).
 *
 * This deliberately does not manufacture injury/VAR delays: the referee
 * must announce additional time explicitly when it is warranted.
 */
const validSeconds=value=>typeof value==='number'&&Number.isFinite(value)
  &&value>=0&&value<=3600;

export function normaliseAddedTime(input={}) {
  if(!input||typeof input!=='object'||Array.isArray(input))
    throw new TypeError('Added time must be a two-half configuration');
  const first=input.first??0,second=input.second??0;
  if(!validSeconds(first)||!validSeconds(second))
    throw new RangeError('Additional time must be finite seconds in range 0..3600');
  return Object.freeze({first,second});
}

export function computeFullMatchClock({elapsed,duration,period=1,addedTime={}}={}) {
  if(!Number.isFinite(elapsed)||elapsed<0||!Number.isFinite(duration)||duration<=0
    ||![1,2].includes(period))throw new RangeError('Invalid match clock');
  const added=normaliseAddedTime(addedTime),half=duration/2;
  const halftimeWhistle=half+added.first;
  const fulltimeWhistle=duration+added.first+added.second;
  const at=Math.min(elapsed,fulltimeWhistle);
  const current=period===1?at:Math.max(0,at-halftimeWhistle);
  const minuteBase=period===1?0:45;
  const normalMinutes=Math.floor(Math.min(current,half)*45/half+1e-8);
  const extraMinutes=Math.floor(Math.max(0,current-half)*45/half+1e-8);
  const regulationMinute=minuteBase+normalMinutes;
  const minute=regulationMinute+extraMinutes;
  const displayClock=extraMinutes>0
    ? String(minuteBase+45)+'+'+String(extraMinutes)+"'"
    : String(regulationMinute).padStart(2,'0')+"'";
  return Object.freeze({
    minute,displayClock,halftimeWhistle,fulltimeWhistle,
    remaining:Math.max(0,fulltimeWhistle-at),
    addedTime:added,
  });
}
