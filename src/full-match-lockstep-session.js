import {FullMatchSimulation} from './full-match-simulation.js';
import {LockstepJournal,LOCKSTEP_RATE} from './full-match-sync.js';

/**
 * E4 transport-neutral frame coordinator. Both human inputs are required
 * before the local deterministic 11v11 simulation advances even one frame.
 *
 * This is a local/offline integration building block, NOT an online server:
 * no network transport, client authentication, authority or rollback.
 */
export class FullMatchLockstepSession {
  constructor({simulation,setup,maxBufferedFrames=240}={}) {
    this.simulation=simulation||new FullMatchSimulation({setup,localMultiplayer:true});
    if(!(this.simulation instanceof FullMatchSimulation)||!this.simulation.localMultiplayer)
      throw new TypeError('Lockstep requires a two-human 11v11 simulation');
    if(this.simulation.state.phase!=='ready')
      throw new Error('Attach lockstep only before kickoff');
    this.journal=new LockstepJournal({maxBufferedFrames});
    this.lastConfirmedFrame=-1;
  }
  start() {return this.simulation.start();}
  submit(packet) {return this.journal.submit(packet);}
  advance(maxFrames=16) {
    if(!Number.isInteger(maxFrames)||maxFrames<1||maxFrames>240)
      throw new RangeError('Invalid lockstep advance budget');
    const confirmed=[];
    while(confirmed.length<maxFrames && this.simulation.state.phase==='playing'
      && this.journal.ready()) {
      const commands=this.journal.next();
      // FullMatchSimulation normalises the two canonical inputs in one
      // fixed 1/60-second step, then the journal fingerprints exactly that
      // frame's resulting authoritative LOCAL state.
      this.simulation.step(1/LOCKSTEP_RATE,{home:commands.home,away:commands.away});
      const hash=this.journal.confirm(commands.frame,this.simulation.state);
      confirmed.push(Object.freeze({frame:commands.frame,hash,phase:this.simulation.state.phase}));
    }
    return Object.freeze({
      confirmed,phase:this.simulation.state.phase,
      waitingForInputs:this.simulation.state.phase==='playing'&&!this.journal.ready(),
      nextFrame:this.journal.nextFrame,
    });
  }
  continuePlay(){
    return this.simulation.continuePlay();
  }
  inspectPeer(frame,hash){return this.journal.inspectPeer(frame,hash);}
  report(){
    return {
      ...this.journal.report(),phase:this.simulation.state.phase,
      lastConfirmedFrame:this.journal.nextFrame-1,
    };
  }
}
