/**
 * E4: deterministic transport-neutral lockstep research, not live networking.
 * No sockets, auth, NAT traversal, server-side trust, rollback or host migration.
 * Packet validation and desync detection are prerequisites for future work.
 */
export const LOCKSTEP_RATE=60;
const safeTarget=id=>id===null||(typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id));
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const actionKeys=['passPressed','shootPressed','switchPressed','tacklePressed'];
const keys=['moveX','moveZ','sprint',...actionKeys,'targetId'];
const normalize=source=>{
  if(!source||typeof source!=='object'||Array.isArray(source))
    throw new TypeError('Lockstep input must be an object');
  if(Object.keys(source).some(k=>!keys.includes(k)))
    throw new TypeError('Unknown input action in lockstep packet');
  const movement=key=>{
    if(source[key]===undefined)return 0;
    if(!finite(source[key])||Math.abs(source[key])>1)
      throw new TypeError('Analog input outside -1..1');
    return clamp(Math.round(source[key]*1000)/1000,-1,1);
  };
  if(source.targetId!==undefined&&!safeTarget(source.targetId))
    throw new TypeError('Invalid target player identifier');
  for(const action of ['sprint',...actionKeys])
    if(source[action]!==undefined&&typeof source[action]!=='boolean')
      throw new TypeError('Input buttons must be booleans');
  return {
    moveX:movement('moveX'),moveZ:movement('moveZ'),
    sprint:Boolean(source.sprint),
    ...Object.fromEntries(actionKeys.map(k=>[k,Boolean(source[k])])),
    targetId:source.targetId??null,
  };
};

export function createInputPacket({frame,side,input,sequence}={}) {
  if(!Number.isSafeInteger(frame)||frame<0||frame>1e9
    ||!['home','away'].includes(side)||!Number.isSafeInteger(sequence)
    ||sequence<0||sequence>1e9)
    throw new TypeError('Invalid frame, side, or monotonic sequence');
  return Object.freeze({schemaVersion:1,frame,side,sequence,input:Object.freeze(normalize(input))});
}
export function verifyInputPacket(value) {
  if(!value||value.schemaVersion!==1)
    throw new TypeError('Unsupported input packet schema');
  const clean=createInputPacket(value);
  if(JSON.stringify(clean)!==JSON.stringify(value))
    throw new TypeError('Lockstep packet is noncanonical');
  return clean;
}

/** Stable, noncryptographic FNV-1a fingerprint for simulation comparisons.
 * Not a signature or anti-cheat proof. */
function canonical(value){
  if(value===null||typeof value==='string'||typeof value==='boolean')
    return JSON.stringify(value);
  if(typeof value==='number'){
    if(!Number.isFinite(value))throw new TypeError('Non-finite network state');
    return JSON.stringify(Math.round(value*1e5)/1e5);
  }
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)
    throw new TypeError('Invalid network state type');
  return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
export function stateFingerprint(state) {
  if(!state||typeof state!=='object')throw new TypeError('State required');
  const stable=canonical(state);
  let hash=2166136261;
  for(let i=0;i<stable.length;i++){
    hash^=stable.charCodeAt(i);
    hash=Math.imul(hash,16777619)>>>0;
  }
  return hash.toString(16).padStart(8,'0');
}

/**
 * Buffered deterministic input journal. Must not advance gameplay until each
 * human supplied the same frame; a missing packet stalls instead of inventing
 * future input. Consumable from any transport with authentication elsewhere.
 */
export class LockstepJournal {
  constructor({startFrame=0,maxBufferedFrames=240}={}) {
    if(!Number.isSafeInteger(startFrame)||startFrame<0||!Number.isInteger(maxBufferedFrames)
      ||maxBufferedFrames<2||maxBufferedFrames>3600)
      throw new RangeError('Invalid lockstep journal window');
    this.nextFrame=startFrame;
    this.maxBufferedFrames=maxBufferedFrames;
    this.inputs=new Map();
    this.lastSequence={home:-1,away:-1};
    this.confirmed=[];
    this.lastConfirmedFrame=startFrame-1;
    this.desync=null;
  }
  submit(packet) {
    const value=verifyInputPacket(packet);
    if(value.frame<this.nextFrame)return {accepted:false,reason:'already-confirmed'};
    if(value.frame>=this.nextFrame+this.maxBufferedFrames)
      return {accepted:false,reason:'outside-buffer-window'};
    const previous=this.inputs.get(value.frame)||{};
    if(previous[value.side]){
      if(JSON.stringify(previous[value.side])===JSON.stringify(value))
        return {accepted:true,reason:'duplicate'};
      return {accepted:false,reason:'conflicting-frame'};
    }
    // Compare against CONFIRMED frames, not arrival order. Networks can
    // deliver frame 4 before frame 3; that must not permanently deadlock play.
    if(value.sequence<=this.lastSequence[value.side])
      return {accepted:false,reason:'out-of-order-sequence'};
    for(const [heldFrame,entry] of this.inputs){
      const existing=entry[value.side];
      if(!existing)continue;
      if(existing.sequence===value.sequence)
        return {accepted:false,reason:'duplicate-sequence'};
      // Sequence must increase with frame number, independent of arrival order.
      if((heldFrame<value.frame&&existing.sequence>=value.sequence)
        ||(heldFrame>value.frame&&existing.sequence<=value.sequence))
        return {accepted:false,reason:'out-of-order-sequence'};
    }
    previous[value.side]=value;
    this.inputs.set(value.frame,previous);
    return {accepted:true,reason:'queued'};
  }
  ready() {
    const entry=this.inputs.get(this.nextFrame);
    return Boolean(entry?.home&&entry?.away);
  }
  next() {
    if(!this.ready())return null;
    const entry=this.inputs.get(this.nextFrame);
    const frame=this.nextFrame;
    if(entry.home.sequence<=this.lastSequence.home
      ||entry.away.sequence<=this.lastSequence.away)
      throw new Error('Out-of-order packet sequence at confirmation boundary');
    this.lastSequence.home=entry.home.sequence;
    this.lastSequence.away=entry.away.sequence;
    this.inputs.delete(frame);
    this.nextFrame++;
    return {frame,home:entry.home.input,away:entry.away.input};
  }
  confirm(frame,state){
    if(frame!==this.nextFrame-1||frame!==this.lastConfirmedFrame+1)
      throw new RangeError('Must confirm each consumed frame exactly once, in order');
    const hash=stateFingerprint(state);
    this.confirmed.push({frame,hash});
    this.lastConfirmedFrame=frame;
    if(this.confirmed.length>this.maxBufferedFrames)this.confirmed.shift();
    return hash;
  }
  inspectPeer(frame,peerHash) {
    if(typeof peerHash!=='string'||!/^[0-9a-f]{8}$/.test(peerHash))
      throw new TypeError('Invalid peer frame checksum');
    const local=this.confirmed.find(x=>x.frame===frame);
    if(!local)return {checked:false,reason:'not-confirmed'};
    if(local.hash!==peerHash){
      this.desync={frame,local:local.hash,remote:peerHash};
      return {checked:true,equal:false,desync:{...this.desync}};
    }
    return {checked:true,equal:true};
  }
  report() {
    return {nextFrame:this.nextFrame,pending:this.inputs.size,desync:this.desync,
      confirmed:this.confirmed.length};
  }
}
