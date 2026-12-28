import {refereeReviewEligibility,captureRefereeEvidence} from './full-match-referee-review.js';
import { FULL_FIELD, demoFullMatchSetup, fullFormationPosition, canOccupyFullSlot } from './full-match-formations.js';
import {computeFullMatchClock,normaliseAddedTime} from './full-match-clock.js';
import { checkOffside, evaluateTackle, applyCard, checkSubstitution,
  keeperInsideOwnPenaltyArea, goalkeeperEightSecondCorner,
  shouldPlayAdvantage, assessFoulOpportunity, decideOpportunityCard,
  FULL_RULES, directRestartGoalDecision, goalkeeperHandDecision,
  evaluateHandball, handballDisciplinaryDecision, opponentTouchOffsideDecision,
  offsideInterferenceDecision } from './full-match-rules.js';

/**
 * E2 opt-in 11v11 match laboratory, not a replacement for 5v5 MatchSimulation.
 * Deterministic 60 Hz planar ball/athlete simulation. Its gameplay decisions
 * (offside, cards, substitutions) are independently testable; it is not yet
 * equivalent to the full FIFA/PES simulation or a licensed rules engine.
 */
const STEP = 1/60, EPS = 1e-8;
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const finite = v=>typeof v==='number'&&Number.isFinite(v);
const distance = (a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const dirFor = (side,period)=>(side==='home'?1:-1)*(period===2?-1:1);
const other = side=>side==='home'?'away':'home';
const headings=(x,z)=>Math.atan2(x,z);
const control = value=>({
  moveX:clamp(finite(value?.moveX)?value.moveX:0,-1,1),
  moveZ:clamp(finite(value?.moveZ)?value.moveZ:0,-1,1),
  sprint:Boolean(value?.sprint),
  passPressed:Boolean(value?.passPressed),
  shootPressed:Boolean(value?.shootPressed),
  switchPressed:Boolean(value?.switchPressed),
  tacklePressed:Boolean(value?.tacklePressed),
  targetId:typeof value?.targetId==='string'?value.targetId:null,
});
const pressKeys=['passPressed','shootPressed','switchPressed','tacklePressed'];
const eventLimit=48;

function makeAthlete(item,side,formation,period,active,clubId=null) {
  const base=active?fullFormationPosition(item.slot,formation,dirFor(side,period)):
    {x:side==='home'?-FULL_FIELD.width/2-6:FULL_FIELD.width/2+6,z:0};
  return {
    id:item.id,team:side,clubId,apiPlayerId:item.id.startsWith('api-football:player:')?item.id:null,
    slot:item.slot??null,position:item.primaryPosition??item.slot,
    positionGroup:item.positionGroup??null,
    name:item.name,number:item.number,role:item.slot==='GK'?'keeper':'outfield',
    x:base.x,z:base.z,vx:0,vz:0,heading:dirFor(side,period)===1?0:Math.PI,
    stamina:1,active,bench:!active,discipline:{yellow:0,red:false},
    action:'idle',actionTimer:0,animationSpeed:0,animationPhase:0,
  };
}

export class FullMatchSimulation {
  constructor({setup=demoFullMatchSetup(),duration=540,localMultiplayer=false,
    substitutionLimit=5,substitutionWindows=3,keeperDistributionSeconds=2.4,
    addedTimeSeconds={first:0,second:0}}={}) {
    if(setup?.schemaVersion!==2||setup?.format!=='11v11'
      ||!['home','away'].every(side=>setup.teams?.[side]?.starters?.length===11))
      throw new TypeError('11v11 setup must use validated E1 formation schema');
    if(!finite(duration)||duration<60||duration>7200)throw new RangeError('Invalid full-match duration');
    if(!Number.isInteger(substitutionLimit)||substitutionLimit<0||substitutionLimit>12
      ||!Number.isInteger(substitutionWindows)||substitutionWindows<0||substitutionWindows>8)
      throw new RangeError('Invalid substitution limits');
    this.setup=structuredClone(setup);
    this.duration=duration;
    // Law 7: these are per-half *minimum* announced seconds in the scaled
    // simulation, not an estimate inferred from every natural throw-in.
    this.initialAddedTime=normaliseAddedTime(addedTimeSeconds);
    this.addedTime={...this.initialAddedTime};
    this.localMultiplayer=Boolean(localMultiplayer);
    this.substitutionLimit=substitutionLimit;
    this.substitutionWindows=substitutionWindows;
    if(!finite(keeperDistributionSeconds)||keeperDistributionSeconds<.5
      ||keeperDistributionSeconds>12)
      throw new RangeError('Invalid goalkeeper distribution delay');
    // The AI normally distributes within eight seconds; a longer configured
    // delay exercises the official infringement without introducing randomness.
    this.keeperDistributionSeconds=keeperDistributionSeconds;
    this._accumulator=0;
    this._edges={home:{},away:{}};
    this._eventSequence=0;
    this._kickLock=0;
    this._aiClock=0;
    this._passCandidate=null;
    // Goal kicks are taken by a goalkeeper while the human selects an
    // outfielder. Release them deterministically; otherwise play deadlocks.
    this._goalKickRelease=0;
    this._openWindow={home:false,away:false};
    this.reset();
  }

  get activePlayers(){return this.state.players.filter(p=>p.active&&!p.discipline.red);}
  get controlled(){return this.state.players.find(p=>p.id===this.state.controlledId);}
  get awayControlled(){return this.state.players.find(p=>p.id===this.state.awayControlledId);}
  get half(){return this.state.period;}
  snapshot(){return structuredClone(this.state);}
  /** Incident-time positions for replay analysis (never video or an overturn). */
  getRefereeReviewEvidence(){
    const pending=this.state.refereeReviewCandidate;
    return this.state.phase==='stoppage'&&pending?.evidence
      ?structuredClone(pending.evidence):null;
  }
  /**
   * Review ELIGIBILITY for the most recent penalty/dismissal while stopped.
   * This read-only hook cannot inspect footage or overturn a referee call.
   * Future video observers must supply verified clearError independently.
   */
  reviewRefereeDecision({incident=null,clearError=false,cornerReviewEnabled=false}={}){
    const pending=this.state.refereeReviewCandidate;
    if(!pending||this.state.phase!=='stoppage')
      return Object.freeze({eligible:false,mayCorrect:false,reason:'no-pending-review'});
    const kind=incident??pending.incident;
    if(kind!==pending.incident&&kind!==pending.cardIncident)
      return Object.freeze({eligible:false,mayCorrect:false,reason:'incident-not-pending'});
    const result=refereeReviewEligibility({
      incident:kind,clearError,beforeRestart:true,cornerReviewEnabled,
    });
    return Object.freeze({...result,incident:kind,
      decisionEventId:pending.decisionEventId});
  }
  _event(type,text,data={}) {
    const entry={id:++this._eventSequence,type,text,...data};
    this.state.lastEvent=entry;
    this.state.events.push(entry);
    if(this.state.events.length>eventLimit)this.state.events.shift();
  }

  reset(){
    // A fresh fixture must reproduce the same state fingerprint and referee
    // event identifiers as a newly constructed simulation. Match replay and
    // experimental lockstep compare the entire event ledger, including IDs.
    this._eventSequence=0;
    this.addedTime={...this.initialAddedTime};
    this._accumulator=0;this._edges={home:{},away:{}};
    this._kickLock=0;this._aiClock=0;this._passCandidate=null;
    this._goalKickRelease=0;
    this._openWindow={home:false,away:false};
    this.state={
      mode:'full-match',schemaVersion:2,field:FULL_FIELD,
      phase:'ready',period:1,elapsed:0,minute:0,
      match:{duration:this.duration,
        remaining:this.duration+this.addedTime.first+this.addedTime.second,
        addedTime:{...this.addedTime},displayClock:"00'",finished:false},
      teams:{home:{id:this.setup.teams.home.id,name:this.setup.teams.home.name,
        formation:this.setup.teams.home.formation},
        away:{id:this.setup.teams.away.id,name:this.setup.teams.away.name,
          formation:this.setup.teams.away.formation}},
      players:[],ball:{x:0,z:0,y:FULL_FIELD.ballRadius,vx:0,vz:0,vy:0,owner:null,lastTouched:null},
      score:{home:0,away:0},possessionTeam:'home',controlledId:null,
      ...(this.localMultiplayer?{awayControlledId:null,playerMode:'local'}:{}),
      restart:null,offsidePending:null,restartOrigin:null,directRestart:null,
      // Open-play keeper possession only: goal kicks are taken with the foot.
      keeperControl:null,advantage:null,refereeReviewCandidate:null,
      // Explicit ball origin prevents every team-mate touch being mistaken
      // for a deliberately kicked ball to the goalkeeper (Law 12).
      ballDelivery:null,keeperFootRestriction:null,keeperHandsReleased:null,
      substitutions:{home:0,away:0},windows:{home:0,away:0},
      stats:{home:{passes:0,shots:0,fouls:0,yellows:0,reds:0,offsides:0},
        away:{passes:0,shots:0,fouls:0,yellows:0,reds:0,offsides:0}},
      events:[],lastEvent:{id:0,type:'ready',text:''},
    };
    for(const side of ['home','away']) {
      const entry=this.setup.teams[side];
      for(const player of entry.starters)
        this.state.players.push(makeAthlete(player,side,entry.formation,1,true,entry.id));
      for(const player of entry.bench)
        this.state.players.push(makeAthlete({...player,slot:null},side,entry.formation,1,false,entry.id));
    }
    this._prepareKickoff('home');
    this.state.phase='ready';
    this._event('ready','11v11 prototype ready');
  }
  _team(side){return this.activePlayers.filter(p=>p.team===side);}
  _outfield(side){return this._team(side).filter(p=>p.role!=='keeper');}
  _actor(id){return this.state.players.find(p=>p.id===id)||null;}
  _selected(side){return this._actor(side==='home'?this.state.controlledId:this.state.awayControlledId);}
  _setSelected(side,id){
    if(side==='home')this.state.controlledId=id;
    else if(this.localMultiplayer)this.state.awayControlledId=id;
  }
  _prepareKickoff(side) {
    for(const p of this.activePlayers) {
      const pos=fullFormationPosition(p.slot,this.state.teams[p.team].formation,
        dirFor(p.team,this.state.period));
      p.x=pos.x;p.z=pos.z;p.vx=0;p.vz=0;p.action='idle';
    }
    const taker=this._outfield(side).find(p=>['ST','LST','RST'].includes(p.slot))
      ||this._outfield(side).at(-1);
    if(!taker)throw new Error('A team without outfield players cannot start');
    taker.x=0;taker.z=-dirFor(side,this.state.period)*.45;
    this.state.ball={x:0,z:0,y:FULL_FIELD.ballRadius,vx:0,vz:0,vy:0,
      owner:taker.id,lastTouched:taker.id};
    this.state.possessionTeam=side;
    this.state.restart=null;
    this.state.offsidePending=null;
    this.state.restartOrigin=null;
    this.state.directRestart=null;
    this.state.keeperControl=null;
    this.state.advantage=null;
    this.state.refereeReviewCandidate=null;
    this.state.ballDelivery=null;
    this.state.keeperFootRestriction=null;
    this.state.keeperHandsReleased=null;
    this._goalKickRelease=0;
    this._kickLock=.28;
    const homeAttacker=this._outfield('home').find(p=>p.slot==='ST')||this._outfield('home').at(-1);
    const awayAttacker=this._outfield('away').find(p=>p.slot==='ST')||this._outfield('away').at(-1);
    this._setSelected('home',homeAttacker?.id||null);
    if(this.localMultiplayer)this._setSelected('away',awayAttacker?.id||null);
  }
  /**
   * Referee may raise, but never reduce, announced minimum additional time.
   * Separate halves cannot compensate for a timing error in the other half.
   */
  announceAddedTime(seconds){
    if(typeof seconds!=='number'||!Number.isFinite(seconds)
      ||seconds<0||seconds>3600)throw new RangeError('Invalid added time');
    if(!['playing','stoppage'].includes(this.state.phase))return false;
    const half=this.state.period===1?'first':'second';
    if(seconds+EPS<this.addedTime[half])return false;
    if(Math.abs(seconds-this.addedTime[half])<EPS)return true;
    this.addedTime[half]=seconds;
    const clock=computeFullMatchClock({elapsed:this.state.elapsed,
      duration:this.duration,period:this.state.period,addedTime:this.addedTime});
    this.state.match.addedTime={...this.addedTime};
    this.state.match.remaining=clock.remaining;
    this.state.minute=clock.minute;
    this.state.match.displayClock=clock.displayClock;
    this._event('added-time',half+' half: referee announces minimum '+seconds+' seconds');
    return true;
  }
  start(){
    if(this.state.phase!=='ready')return false;
    this.state.phase='playing';
    this._event('kickoff','Kickoff! 11 pemain pada setiap tim.');
    return true;
  }
  continuePlay(){
    if(this.state.phase==='halftime'){
      this.state.period=2;
      this._prepareKickoff('away');
      this.state.phase='playing';
      this._openWindow={home:false,away:false};
      const clock=computeFullMatchClock({elapsed:this.state.elapsed,
        duration:this.duration,period:2,addedTime:this.addedTime});
      this.state.minute=clock.minute;
      this.state.match.displayClock=clock.displayClock;
      this._event('second-half','Babak kedua dimulai.');
      return true;
    }
    if(this.state.phase!=='stoppage'||!this.state.restart)return false;
    const restart=this.state.restart;
    const side=restart.side,spot=restart.spot;
    if(restart.type==='kickoff') {
      this.state.refereeReviewCandidate=null;
      this._prepareKickoff(side);
      this.state.phase='playing';
      this._openWindow={home:false,away:false};
      this._event('restart','Kickoff for '+side);
      return true;
    }
    const taker=restart.type==='goal-kick'?this._team(side).find(p=>p.role==='keeper'):
      this._outfield(side).reduce((a,b)=>
        !a||distance(b,spot)<distance(a,spot)?b:a,null);
    if(!taker)return false;
    this.state.refereeReviewCandidate=null;
    taker.x=clamp(spot.x,-FULL_FIELD.width/2+1,FULL_FIELD.width/2-1);
    taker.z=clamp(spot.z,-FULL_FIELD.length/2+1,FULL_FIELD.length/2-1);
    this.state.ball={x:spot.x,z:spot.z,y:FULL_FIELD.ballRadius,
      vx:0,vz:0,vy:0,owner:taker.id,lastTouched:taker.id};
    this.state.restart=null;this.state.offsidePending=null;
    this.state.keeperControl=null;
    this.state.ballDelivery=null;
    this.state.keeperFootRestriction=null;
    this.state.keeperHandsReleased=null;
    this.state.directRestart=null;
    // Law 11 exempts ONLY the ball received directly from these three
    // restarts. Consuming the origin at the first kick prevents a permanent
    // exemption on subsequent open-play passes.
    this.state.restartOrigin=[
      'goal-kick','corner','throw-in','offside','indirect-free-kick','direct-free-kick',
    ].includes(restart.type) ? restart.type : null;
    this.state.phase='playing';this.state.possessionTeam=side;
    this._goalKickRelease=restart.type==='goal-kick' ? .55 : 0;
    this._kickLock=.22;
    this._openWindow={home:false,away:false};
    if(taker.role!=='keeper')this._setSelected(side,taker.id);
    this._event('restart',restart.type+' for '+side);
    return true;
  }
  _stop(type,side,spot,text) {
    // If the attacking team had no benefit from a recent non-card foul
    // and the other team would get the restart, recall the ORIGINAL foul.
    // A GOAL always stands; a new penalty/foul benefiting the victim side
    // is also more useful than the earlier free kick.
    const pending=this.state.advantage;
    if(pending && type!=='kickoff' && side!==pending.side){
      type='direct-free-kick';side=pending.side;
      spot=pending.spot;
      text='Advantage recalled: direct free kick for '+pending.side;
    }
    // Optional corner review is strictly pre-restart; capture before the
    // whistle changes the ball and player state.
    const cornerEvidence=type==='corner'
      ?captureRefereeEvidence({
        state:this.state,incident:'corner',spot,
      }):null;
    this.state.advantage=null;
    this.state.refereeReviewCandidate=null;
    this.state.phase='stoppage';
    this.state.restart={type,side,spot:{x:spot.x,z:spot.z}};
    this.state.ball.owner=null;
    this.state.ball.vx=this.state.ball.vz=0;
    this.state.ball.y=FULL_FIELD.ballRadius;
    this.state.offsidePending=null;
    this.state.restartOrigin=null;
    this.state.directRestart=null;
    this.state.keeperControl=null;
    this.state.ballDelivery=null;
    this.state.keeperFootRestriction=null;
    this.state.keeperHandsReleased=null;
    this._goalKickRelease=0;
    this._passCandidate=null;
    this._openWindow={home:false,away:false};
    this._event(type,text,{side});
    if(cornerEvidence)this._setRefereeReviewCandidate({
      incident:'corner',awardedTo:side,foulSpot:spot,
      evidence:cornerEvidence,
    });
  }
  _switch(side){
    const current=this._selected(side), ball=this.state.ball;
    const candidates=this._outfield(side).filter(p=>p.id!==current?.id)
      .sort((a,b)=>distance(a,ball)-distance(b,ball)||a.id.localeCompare(b.id));
    if(candidates[0])this._setSelected(side,candidates[0].id);
  }
  _move(p,tx,tz,dt,maxSpeed) {
    const magnitude=Math.hypot(tx,tz);
    if(magnitude>maxSpeed){tx*=maxSpeed/magnitude;tz*=maxSpeed/magnitude;}
    const blend=1-Math.exp(-7.2*dt);
    p.vx+=(tx-p.vx)*blend;p.vz+=(tz-p.vz)*blend;
    p.x=clamp(p.x+p.vx*dt,-FULL_FIELD.width/2+1,FULL_FIELD.width/2-1);
    p.z=clamp(p.z+p.vz*dt,-FULL_FIELD.length/2+1,FULL_FIELD.length/2-1);
    const speed=Math.hypot(p.vx,p.vz);
    if(speed>.05)p.heading=headings(p.vx,p.vz);
    p.animationSpeed=speed;
    p.animationPhase+=speed*dt*2;
    p.action=speed>.15?'run':'idle';
  }
  _manual(p,order,dt){
    if(!p)return;
    const length=Math.hypot(order.moveX,order.moveZ);
    const speed=order.sprint&&p.stamina>.05?7.2:4.7;
    this._move(p,length>1?order.moveX/length*speed:order.moveX*speed,
      length>1?order.moveZ/length*speed:order.moveZ*speed,dt,speed);
    p.stamina=clamp(p.stamina+(order.sprint&&length>.2?-.085:.028)*dt,0,1);
  }
  _ai(dt){
    for(const side of ['home','away']) {
      const team=this._team(side);
      const defenderSide=other(side);
      const ownBall=this.state.possessionTeam===side;
      const selected=side==='home'||this.localMultiplayer?this._selected(side)?.id:null;
      const opponentOwner=this._actor(this.state.ball.owner);
      const candidates=team.filter(p=>p.role!=='keeper'&&p.id!==selected);
      const presser=!ownBall?candidates.slice()
        .sort((a,b)=>distance(a,this.state.ball)-distance(b,this.state.ball)||a.id.localeCompare(b.id))[0]:null;
      for(const p of team){
        if(p.id===selected)continue;
        const direction=dirFor(side,this.state.period);
        if(p.role==='keeper'){
          if(this.state.keeperControl?.keeperId===p.id
            && this.state.keeperControl.hands){
            // A goalkeeper holding the ball with hands cannot run or be
            // challenged by an opponent before the legal distribution.
            p.vx=0;p.vz=0;p.action='idle';p.animationSpeed=0;
            continue;
          }
          if(this._goalKickRelease>0&&this.state.ball.owner===p.id){
            // A keeper about to take a goal kick must not walk with the ball
            // before it is kicked into play.
            p.vx=0;p.vz=0;p.action='idle';p.animationSpeed=0;
            continue;
          }
          const ownGoal=-FULL_FIELD.length/2*direction;
          this._move(p,clamp((this.state.ball.x*.21-p.x)*2.2,-3.2,3.2),
            clamp((ownGoal+6-p.z)*2,-3,3),dt,3.7);
          continue;
        }
        if(p.id===this.state.ball.owner){
          // AI carrier (when not human) deliberately passes or shoots;
          // the same player is never steered twice per fixed step.
          this._move(p,(this.state.ball.x*-0.3-p.x)*.12,direction*3.4,dt,4.5);
          continue;
        }
        let target;
        if(p===presser && (opponentOwner||!ownBall))
          target={x:this.state.ball.x,z:this.state.ball.z};
        else {
          const base=fullFormationPosition(p.slot,this.state.teams[side].formation,direction);
          target={
            x:base.x+clamp(this.state.ball.x*.18,-6,6),
            z:base.z+direction*(ownBall?5:0)+clamp(this.state.ball.z*.10,-6,6),
          };
        }
        const d=distance(p,target),speed=p===presser?5.4:ownBall?4.45:3.9;
        this._move(p,d>.12?(target.x-p.x)/d*speed:0,
          d>.12?(target.z-p.z)/d*speed:0,dt,speed);
        p.stamina=clamp(p.stamina+.022*dt,0,1);
      }
    }
  }
  _pass(player,targetId){
    if(!player||this.state.ball.owner!==player.id)return false;
    const direction=dirFor(player.team,this.state.period);
    const options=this._outfield(player.team).filter(p=>p.id!==player.id)
      .sort((a,b)=>distance(a,player)-distance(b,player)||a.id.localeCompare(b.id));
    // Only an EXPLICIT destination may target the goalkeeper: automatic
    // passing still favours outfield team-mates like the original game.
    const desired=this._team(player.team).find(p=>p.id===targetId && p.id!==player.id);
    const receiver=desired||options.filter(p=>distance(p,player)<38)
      .sort((a,b)=>{
        const score=p=>distance(p,player)-((p.z-player.z)*direction)*.25;
        return score(a)-score(b)||a.id.localeCompare(b.id);
      })[0];
    if(!receiver)return false;
    const opponents=this._team(other(player.team));
    const restart=this.state.restartOrigin || 'open-play';
    const offside=checkOffside({passer:player,receiver,ball:this.state.ball,defenders:opponents,
      direction,restart});
    this.state.offsidePending=offside.offside?{receiverId:receiver.id,side:player.team,spot:offside.spot}:null;
    const origin=this.state.restartOrigin;
    this.state.directRestart=origin
      ? {type:origin,side:player.team,kickerId:player.id}:null;
    this.state.ballDelivery={
      kind:origin==='throw-in'?'throw-in':'deliberate-kick',
      team:player.team,byId:player.id,
      intendedKeeperId:receiver.role==='keeper'?receiver.id:null,
    };
    const hadHands=this.state.keeperControl?.keeperId===player.id
      &&this.state.keeperControl.hands;
    this.state.keeperHandsReleased=hadHands?player.id:null;
    this.state.keeperFootRestriction=null;
    this.state.restartOrigin=null;
    this.state.keeperControl=null;
    this._goalKickRelease=0;
    this._passCandidate={from:player.id,to:receiver.id,side:player.team};
    const dx=receiver.x-player.x+receiver.vx*.22,dz=receiver.z-player.z+receiver.vz*.22;
    const mag=Math.max(1,Math.hypot(dx,dz));
    this.state.ball.owner=null;
    this.state.ball.y=FULL_FIELD.ballRadius;
    this.state.ball.vx=dx/mag*clamp(mag*1.5,12,27);
    this.state.ball.vz=dz/mag*clamp(mag*1.5,12,27);
    this.state.ball.lastTouched=player.id;
    this._kickLock=.22;this._aiClock=0;
    this.state.stats[player.team].passes++;
    this._event('pass',player.name+' passes to '+receiver.name);
    return true;
  }
  _shoot(player,aimX=0){
    if(!player||this.state.ball.owner!==player.id)return false;
    const direction=dirFor(player.team,this.state.period);
    const goalZ=direction*FULL_FIELD.length/2;
    const dx=clamp(aimX,-1,1)*(FULL_FIELD.goalWidth/2-0.75)-player.x;
    const dz=goalZ-player.z;
    const mag=Math.hypot(dx,dz)||1;
    this.state.ball.owner=null;
    this.state.ball.y=FULL_FIELD.ballRadius;
    this.state.ball.vx=dx/mag*27;
    this.state.ball.vz=dz/mag*27;
    this.state.ball.lastTouched=player.id;
    this.state.offsidePending=null;this._passCandidate=null;
    // A useful shot completes the advantage even if the keeper saves it.
    this.state.advantage=null;
    this.state.directRestart=this.state.restartOrigin
      ? {type:this.state.restartOrigin,side:player.team,kickerId:player.id}:null;
    const hadHands=this.state.keeperControl?.keeperId===player.id
      &&this.state.keeperControl.hands;
    this.state.keeperHandsReleased=hadHands?player.id:null;
    this.state.keeperFootRestriction=null;
    this.state.ballDelivery=null;
    this.state.restartOrigin=null;this.state.keeperControl=null;this._goalKickRelease=0;
    this._kickLock=.25;this._aiClock=0;
    this.state.stats[player.team].shots++;
    this._event('shot',player.name+' shoots!');
    return true;
  }
  _reviewAdvantagePossession(){
    const pending=this.state.advantage;
    if(!pending||this.state.phase!=='playing'||!this.state.ball.owner)return;
    const current=this._actor(this.state.ball.owner);
    if(current?.team && current.team!==pending.side)
      this._stop('direct-free-kick',pending.side,pending.spot,
        'Advantage recalled after losing possession');
  }
  /**
   * Shared disciplinary ledger for tackle, handball and keeper offences.
   * A second caution dismisses once, never as an extra straight-red card.
   */
  _issueCard(player,card,reason='contact-severity'){
    if(!card)return null;
    const priorRed=Boolean(player.discipline.red);
    const record=applyCard(player.discipline,card);
    player.discipline={yellow:record.yellow,red:record.red};
    if(card==='yellow')this.state.stats[player.team].yellows++;
    let cardIncident=null;
    if(record.sentOff&&!priorRed){
      cardIncident=record.reason==='second-yellow'?'second-caution':'direct-red';
      this.state.stats[player.team].reds++;
      player.active=false;player.bench=false;
      if(this._selected(player.team)?.id===player.id)this._switch(player.team);
    }
    this._event('card',card+' for '+player.name,{playerId:player.id,reason});
    return cardIncident;
  }
  /** Only the existing stoppage can be considered for referee review. */
  _setRefereeReviewCandidate({
    incident,cardIncident=null,offenderId=null,awardedTo=null,
    originalCard=null,foulSpot,evidence,
  }){
    if(this.state.phase!=='stoppage'||!this.state.restart||!evidence)
      return;
    this.state.refereeReviewCandidate={
      incident,cardIncident,offenderId,awardedTo,originalCard,
      foulSpot:{x:foulSpot.x,z:foulSpot.z},
      decisionEventId:this.state.lastEvent.id,
      evidence,
    };
  }
  _tackle(player,{attemptToPlayBall=true}={}){
    // A bench or dismissed player, or anyone during a dead ball, cannot foul.
    if(this.state.phase!=='playing'||!player?.active||player.discipline?.red)return;
    const owner=this._actor(this.state.ball.owner);
    if(!owner||owner.team===player.team)return;
    if(this.state.keeperControl?.keeperId===owner.id&&this.state.keeperControl.hands){
      if(distance(player,owner)<=FULL_RULES.tackleDistance){
        this.state.stats[player.team].fouls++;
        this._stop('direct-free-kick',owner.team,{x:owner.x,z:owner.z},
          'Illegal challenge against goalkeeper in hand control');
      }
      return;
    }
    const v={x:player.vx-owner.vx,z:player.vz-owner.vz};
    const force=clamp(Math.hypot(v.x,v.z)/9,0,1);
    const fromBehind=(owner.z-player.z)*dirFor(owner.team,this.state.period)<-0.3;
    // A pressing/tackle input is an observed attempt. A foul from a non-ball
    // action must explicitly pass attemptToPlayBall:false. The ball must also
    // be physically challengeable; near the opponent alone is not enough.
    const ballChallenge=attemptToPlayBall===true
      &&this.state.ball.owner===owner.id
      &&distance(player,this.state.ball)<=FULL_RULES.tackleDistance;
    let result=evaluateTackle({tackler:player,victim:owner,ball:this.state.ball,
      fromBehind,playedBall:ballChallenge&&distance(player,this.state.ball)<.6&&force<.5,
      force,field:FULL_FIELD,attackDirection:dirFor(owner.team,this.state.period)});
    if(result.foul && result.card!=='red'){
      const opportunity=assessFoulOpportunity({
        victim:owner,offender:player,defenders:this.activePlayers,
        field:FULL_FIELD,attackDirection:dirFor(owner.team,this.state.period),
        controlled:this.state.ball.owner===owner.id,
      });
      const sanction=decideOpportunityCard({
        decision:result,opportunity,attemptToPlayBall:ballChallenge,
      });
      if(opportunity.kind){
        result={...result,card:sanction.card,
          opportunity:opportunity.kind,cardReason:sanction.reason};
      }
    }
    if(result.foul){
      const evidence= captureRefereeEvidence({
        state:this.state,incident:'tackle',offenderId:player.id,spot:result.spot,
      });
      this.state.stats[player.team].fouls++;
      const cardIncident=this._issueCard(
        player,result.card,result.cardReason??'contact-severity');
      if(!this.state.advantage && shouldPlayAdvantage({
        decision:result,victim:owner,ballOwnerId:this.state.ball.owner,
        direction:dirFor(owner.team,this.state.period),field:FULL_FIELD,
      })){
        // Offence and foul statistic stand, but no whistle while the
        // non-offending team keeps the ball in a promising attacking area.
        this.state.advantage={
          side:owner.team,offenderId:player.id,
          spot:{x:result.spot.x,z:result.spot.z},remaining:2.5,
        };
        this._event('advantage','Play on: advantage to '+owner.team);
        return;
      }
      const mark=result.type==='penalty'
        ? {x:0,z:dirFor(owner.team,this.state.period)*(FULL_FIELD.length/2-11)}
        : result.spot;
      this._stop(result.type,owner.team,mark,
        result.type+' awarded to '+owner.team);
      if(this.state.restart?.type==='penalty'||cardIncident)
        this._setRefereeReviewCandidate({
          incident:this.state.restart.type==='penalty'?'penalty':cardIncident,
          cardIncident,offenderId:player.id,awardedTo:owner.team,
          originalCard:result.card??null,foulSpot:result.spot,evidence,
        });
      return;
    }
    if(distance(player,owner)<1.4){
      this.state.ball.owner=player.id;
      this.state.ball.lastTouched=player.id;
      this.state.possessionTeam=player.team;
      this.state.offsidePending=null;
      this.state.restartOrigin=null;
      this.state.directRestart=null;
      this.state.keeperControl=null;
      this.state.ballDelivery=null;
      this.state.keeperFootRestriction=null;
      this.state.keeperHandsReleased=null;
      this._goalKickRelease=0;
      this._kickLock=.13;
      this._event('tackle',player.name+' wins possession');
      this._reviewAdvantagePossession();
    }
  }
  /**
   * An observed touch by a defending player on a free ball. Deliberate
   * CONTROLLED play (even an inaccurate clearance) resets a pending offside
   * phase, but a deflection or deliberate save preserves it. The visual
   * model must provide contact classification; no intent is fabricated.
   */
  observeDefenderContact(playerId,{kind='deflection'}={}){
    const player=this._actor(playerId),ball=this.state.ball;
    if(this.state.phase!=='playing'||ball.owner||!player?.active
      ||player.discipline.red||distance(player,ball)>1.85)
      return {observed:false,reason:'no-contact'};
    const decision=opponentTouchOffsideDecision({
      pending:this.state.offsidePending,defender:player,kind,
    });
    if(!decision.valid)return {observed:false,reason:decision.reason};
    ball.lastTouched=player.id;
    this.state.ballDelivery=null;
    this.state.keeperHandsReleased=null;
    if(decision.reset){
      this.state.offsidePending=null;
      this._passCandidate=null;
    }
    this._event('defender-contact',player.name+' '+kind,{playerId:player.id,kind});
    return {observed:true,reset:decision.reset,reason:decision.reason};
  }
  /**
   * Explicitly observed challenge/obvious action affecting an opponent.
   * This is separate from touching the ball: the offence can precede touch.
   */
  observeOffsideInterference(playerId,{opponentId,kind='challenge',impacted=false}={}){
    const attacker=this._actor(playerId),opponent=this._actor(opponentId);
    const decision=offsideInterferenceDecision({
      pending:this.state.offsidePending,attacker,opponent,
      ball:this.state.ball,kind,impacted,
    });
    if(this.state.phase!=='playing'||!decision.offside)
      return {offence:false,reason:this.state.phase==='playing'
        ?decision.reason:'not-playing'};
    const marker=this.state.offsidePending;
    this.state.stats[marker.side].offsides++;
    this._stop('offside',other(marker.side),decision.spot,
      'Offside interference by '+attacker.name);
    return {offence:true,reason:decision.reason};
  }
  _claimBall(){
    if(this.state.ball.owner||this._kickLock>0)return;
    const ball=this.state.ball;
    const claim=this.activePlayers.filter(p=>distance(p,ball)<(p.role==='keeper'?1.6:1.12))
      .sort((a,b)=>distance(a,ball)-distance(b,ball)||a.id.localeCompare(b.id))[0];
    if(!claim)return;
    if(this.state.offsidePending?.receiverId===claim.id){
      const marker=this.state.offsidePending;
      this.state.stats[claim.team].offsides++;
      this._stop('offside',other(claim.team),
        {x:claim.x,z:claim.z},'Offside: '+claim.name);
      return;
    }
    // A restart taker cannot touch the ball twice before another player.
    if(this.state.directRestart?.kickerId===claim.id){
      this._stop('indirect-free-kick',other(claim.team),
        {x:ball.x,z:ball.z},'Illegal second touch by '+claim.name);
      return;
    }
    const handVerdict=claim.role==='keeper'?goalkeeperHandDecision({
      keeper:claim,field:FULL_FIELD,period:this.state.period,
      delivery:this.state.ballDelivery,
      releasedOwnHands:this.state.keeperHandsReleased===claim.id,
    }):null;
    this.state.ball.owner=claim.id;
    this.state.ball.vx=this.state.ball.vz=0;
    this.state.ball.y=FULL_FIELD.ballRadius;
    this.state.ball.lastTouched=claim.id;
    this.state.possessionTeam=claim.team;
    this.state.offsidePending=null;
    this.state.restartOrigin=null;
    this.state.directRestart=null;
    this._goalKickRelease=0;
    this._passCandidate=null;
    // The AI must NEVER automatically commit an illegal hand catch.
    // After a deliberate back-pass or teammate throw, the GK receives with
    // their FEET until they kick it into play. A future catch attempt can be
    // judged separately against the saved provenance.
    const direct=this.state.ballDelivery;
    const fromTeam=direct?.team===claim.team;
    const restrictedSource=fromTeam&&(
      direct.kind==='throw-in' || (direct.kind==='deliberate-kick'
        &&direct.intendedKeeperId===claim.id)
    );
    const restrictedReason=this.state.keeperHandsReleased===claim.id
      ? 'second-hand-touch-after-release'
      :restrictedSource
        ? direct.kind==='throw-in'?'direct-teammate-throw-in':'deliberate-teammate-kick'
        :null;
    this.state.keeperFootRestriction=claim.role==='keeper'&&restrictedReason
      ? {keeperId:claim.id,reason:restrictedReason}:null;
    this.state.keeperControl=claim.role==='keeper'
      ? {keeperId:claim.id,elapsed:0,hands:handVerdict.allowed}:null;
    this.state.ballDelivery=null;
    if(claim.role!=='keeper')this.state.keeperHandsReleased=null;
    if(this.state.keeperControl?.hands)
      this._event('keeper-catch',claim.name+' catches the ball');
    else if(this.state.keeperFootRestriction)
      this._event('keeper-feet',claim.name+' controls back-pass with feet');
    // Human possession follows the selected receiver, not an AI controller.
    if(claim.role!=='keeper'&&(claim.team==='home'||this.localMultiplayer))
      this._setSelected(claim.team,claim.id);
    this._reviewAdvantagePossession();
  }
  /**
   * Entry point for an observed hand/arm contact event from animation or
   * input. Never generate random handballs from the current 2D ball physics.
   * The automatic keeper AI traps illegal back-passes with FEET; only an
   * explicit observed hand attempt is penalised.
   */
  observeHandContact(playerId,{deliberate=false,unnaturalArm=false,
    immediateScorer=false,opportunity='none',deniesGoal=false}={}){
    const player=this._actor(playerId),state=this.state;
    if(state.phase!=='playing'||!player?.active||player.discipline.red
      ||(state.ball.owner!==player.id&&distance(player,state.ball)>1.65))
      return {handled:false,reason:'no-active-hand-contact'};
    if(player.role==='keeper'){
      if(state.keeperControl?.keeperId===player.id&&state.keeperControl.hands)
        return {handled:true,offence:false,reason:'already-holding'};
      const restriction=state.keeperFootRestriction?.keeperId===player.id
        ? state.keeperFootRestriction.reason : null;
      const delivery=restriction==='direct-teammate-throw-in'
        ? {kind:'throw-in',team:player.team}
        :restriction==='deliberate-teammate-kick'
          ? {kind:'deliberate-kick',team:player.team,intendedKeeperId:player.id}
          :state.ballDelivery;
      const verdict=goalkeeperHandDecision({
        keeper:player,field:FULL_FIELD,period:state.period,delivery,
        releasedOwnHands:state.keeperHandsReleased===player.id,
      });
      if(!verdict.allowed){
        const evidence=captureRefereeEvidence({
          state,incident:'keeper-handling',offenderId:player.id,
          spot:{x:player.x,z:player.z},
        });
        const handlingOutside=verdict.reason==='outside-own-penalty-area';
        // This API is an explicitly attempted hand catch, not a random
        // animation deflection. A goalkeeper deliberately catching outside
        // their area is governed by the same DOGSO handball sanctions.
        const cardVerdict=handlingOutside
          ?handballDisciplinaryDecision({
            deliberate:true,opportunity,deniesGoal,penalty:false,
          }):{card:null,reason:'keeper-indirect-handling'};
        state.stats[player.team].fouls++;
        const cardIncident=this._issueCard(
          player,cardVerdict.card,cardVerdict.reason);
        this._stop(verdict.type,verdict.awardedTo,verdict.spot,
          'Illegal keeper handling: '+verdict.reason);
        if(cardIncident)this._setRefereeReviewCandidate({
          incident:cardIncident,cardIncident,offenderId:player.id,
          awardedTo:verdict.awardedTo,originalCard:cardVerdict.card,
          foulSpot:{x:player.x,z:player.z},evidence,
        });
        return {handled:true,offence:true,type:verdict.type,
          reason:verdict.reason,card:cardVerdict.card};
      }
      state.ball.owner=player.id;
      state.ball.lastTouched=player.id;
      state.ball.vx=state.ball.vz=0;
      state.ball.y=1.15;
      state.possessionTeam=player.team;
      state.ballDelivery=null;state.offsidePending=null;
      state.directRestart=null;
      state.keeperFootRestriction=null;
      state.keeperHandsReleased=null;
      state.keeperControl={keeperId:player.id,elapsed:0,hands:true};
      this._event('keeper-catch',player.name+' catches the ball');
      return {handled:true,offence:false,reason:'legal-catch'};
    }
    const verdict=evaluateHandball({
      player,field:FULL_FIELD,period:state.period,
      deliberate,unnaturalArm,immediateScorer,opportunity,deniesGoal,
    });
    if(!verdict.foul)return {handled:true,offence:false,reason:verdict.reason};
    const foulSpot={x:player.x,z:player.z};
    const evidence=captureRefereeEvidence({
      state,incident:'handball',offenderId:player.id,spot:foulSpot,
    });
    state.stats[player.team].fouls++;
    const cardIncident=this._issueCard(player,verdict.card,verdict.cardReason);
    this._stop(verdict.type,verdict.awardedTo,verdict.spot,
      'Handball by '+player.name+': '+verdict.reason);
    if(this.state.restart?.type==='penalty'||cardIncident)
      this._setRefereeReviewCandidate({
        incident:this.state.restart.type==='penalty'?'penalty':cardIncident,
        cardIncident,offenderId:player.id,awardedTo:verdict.awardedTo,
        originalCard:verdict.card,foulSpot,evidence,
      });
    return {handled:true,offence:true,type:verdict.type,reason:verdict.reason,
      card:verdict.card,cardIncident};
  }
  _ball(dt){
    const ball=this.state.ball;
    const owner=this._actor(ball.owner);
    if(owner?.active){
      ball.x=owner.x+Math.sin(owner.heading)*.7;
      ball.z=owner.z+Math.cos(owner.heading)*.7;
      ball.vx=owner.vx;ball.vz=owner.vz;
      ball.y=this.state.keeperControl?.keeperId===owner.id
        &&this.state.keeperControl.hands?1.15:FULL_FIELD.ballRadius;
      this.state.possessionTeam=owner.team;
      return;
    }
    ball.owner=null;
    const old={x:ball.x,z:ball.z};
    ball.x+=ball.vx*dt;ball.z+=ball.vz*dt;
    ball.vx*=Math.exp(-.52*dt);ball.vz*=Math.exp(-.52*dt);
    const H=FULL_FIELD.length/2,W=FULL_FIELD.width/2;
    if(Math.abs(ball.z)>=H+FULL_FIELD.ballRadius){
      const sign=Math.sign(ball.z);
      const t=(sign*(H+FULL_FIELD.ballRadius)-old.z)/(ball.z-old.z||1);
      const x=old.x+(ball.x-old.x)*clamp(t,0,1);
      const attacking=sign===1?(this.state.period===1?'home':'away'):
        this.state.period===1?'away':'home';
      if(Math.abs(x)+FULL_FIELD.ballRadius<FULL_FIELD.goalWidth/2){
        const direct=this.state.directRestart;
        const decision=direct?directRestartGoalDecision({
          type:direct.type,side:direct.side,goalFor:attacking,
        }):{outcome:'goal'};
        if(decision.outcome==='goal-kick'){
          this._stop('goal-kick',decision.awardedTo,
            {x:clamp(x,-5,5),z:sign*(H-5)},
            'No direct goal from '+direct.type+': goal kick');
        }else if(decision.outcome==='corner'){
          this._stop('corner',decision.awardedTo,
            {x:x<0?-W+.7:W-.7,z:sign*(H-.5)},
            'Direct own-goal from '+direct.type+': corner kick');
        }else{
          const goalSpot={x,z:sign*H};
          const evidence=captureRefereeEvidence({
            state:this.state,incident:'goal',spot:goalSpot,
          });
          this.state.score[attacking]++;
          this._stop('kickoff',other(attacking),{x:0,z:0},'GOAL for '+attacking);
          this._event('goal','GOAL for '+attacking,{scoringTeam:attacking});
          this._setRefereeReviewCandidate({
            incident:'goal',awardedTo:attacking,
            foulSpot:goalSpot,evidence,
          });
        }
      }else{
        const touched=this._actor(ball.lastTouched)?.team;
        const defending=other(attacking);
        const isCorner=touched===defending;
        const side=isCorner?attacking:defending;
        this._stop(isCorner?'corner':'goal-kick',side,
          {x:isCorner?(x<0?-W+.7:W-.7):clamp(x,-5,5),z:sign*(H-(isCorner ? 0.5 : 5))},
          isCorner?'Corner kick':'Goal kick');
      }
    }else if(Math.abs(ball.x)>=W+FULL_FIELD.ballRadius){
      const side=other(this._actor(ball.lastTouched)?.team||'home');
      this._stop('throw-in',side,
        {x:Math.sign(ball.x)*(W-.6),z:clamp(ball.z,-H+1,H-1)},'Throw-in');
    }else this._claimBall();
  }

  _tick(dt,orders) {
    const state=this.state;
    const time=computeFullMatchClock({
      elapsed:state.elapsed+dt,duration:this.duration,
      period:state.period,addedTime:this.addedTime,
    });
    state.elapsed=Math.min(time.fulltimeWhistle,state.elapsed+dt);
    state.minute=time.minute;
    state.match.remaining=time.remaining;
    state.match.displayClock=time.displayClock;
    const home=orders.home, away=orders.away;
    if(state.advantage){
      state.advantage.remaining=Math.max(0,state.advantage.remaining-dt);
      if(state.advantage.remaining<=EPS){
        const side=state.advantage.side;
        state.advantage=null;
        this._event('advantage-realised','Advantage realised by '+side);
      }
    }
    if(home.switchPressed)this._switch('home');
    if(this.localMultiplayer&&away.switchPressed)this._switch('away');
    this._manual(this._selected('home'),home,dt);
    if(this.localMultiplayer)this._manual(this._selected('away'),away,dt);
    this._ai(dt);
    this._kickLock=Math.max(0,this._kickLock-dt);
    this._aiClock+=dt;
    if(home.tacklePressed)this._tackle(this._selected('home'));
    if(state.phase==='playing'&&this.localMultiplayer&&away.tacklePressed)
      this._tackle(this._selected('away'));
    if(state.phase!=='playing')return;
    if(state.keeperControl){
      const held=state.keeperControl;
      const keeper=this._actor(held.keeperId);
      if(!keeper?.active||state.ball.owner!==keeper.id){
        state.keeperControl=null;
      }else{
        held.elapsed+=dt;
        const penalty=goalkeeperEightSecondCorner({
          keeper,period:state.period,field:FULL_FIELD,
          seconds:held.elapsed,hands:held.hands,
        });
        if(penalty){
          this._stop(penalty.type,penalty.side,penalty.spot,
            'Keeper held ball longer than eight seconds: corner kick');
          return;
        }
        if(held.elapsed+EPS>=this.keeperDistributionSeconds){
          const receiver=this._outfield(keeper.team).slice()
            .sort((a,b)=>distance(a,keeper)-distance(b,keeper)||a.id.localeCompare(b.id))[0];
          if(receiver)this._pass(keeper,receiver.id);
        }
      }
    }
    if(this._goalKickRelease>0) {
      this._goalKickRelease=Math.max(0,this._goalKickRelease-dt);
      if(this._goalKickRelease<=EPS) {
        const taker=this._actor(state.ball.owner);
        if(taker?.active&&taker.role==='keeper') {
          const options=this._outfield(taker.team).slice().sort((a,b)=>
            distance(a,taker)-distance(b,taker)||a.id.localeCompare(b.id));
          // Goal kick is a real pass with the Law 11 exemption, regardless
          // of whether this team belongs to a local human or CPU.
          this._pass(taker,options[0]?.id);
        }
      }
    }
    if(home.passPressed)this._pass(this._selected('home'),home.targetId);
    if(home.shootPressed)this._shoot(this._selected('home'),home.moveX);
    if(this.localMultiplayer){
      if(away.passPressed)this._pass(this._selected('away'),away.targetId);
      if(away.shootPressed)this._shoot(this._selected('away'),away.moveX);
    }else if(this._aiClock>.9){
      const awayOwner=this._actor(state.ball.owner);
      if(awayOwner?.team==='away'){
        const direction=dirFor('away',state.period);
        if((FULL_FIELD.length/2-awayOwner.z*direction)<24)this._shoot(awayOwner,0);
        else this._pass(awayOwner,null);
      }
      this._aiClock=0;
    }
    this._ball(dt);
    if(state.phase!=='playing')return;
    if(state.period===2&&state.elapsed>=time.fulltimeWhistle-EPS){
      state.phase='finished';state.match.finished=true;state.restart=null;state.advantage=null;
      this._event('fulltime','Full-time: '+state.score.home+'–'+state.score.away);
    }else if(state.period===1&&state.elapsed>=time.halftimeWhistle-EPS){
      state.phase='halftime';state.restart=null;state.advantage=null;
      this._event('halftime','Half-time');
    }
  }
  step(dt,input={}) {
    if(this.state.phase!=='playing'||!finite(dt)||dt<=0)return;
    const orders={home:control(input.home??input),away:control(input.away)};
    for(const side of ['home','away'])
      for(const key of pressKeys)this._edges[side][key]||=orders[side][key];
    this._accumulator+=Math.min(dt,.1);
    while(this._accumulator+EPS>=STEP&&this.state.phase==='playing'){
      this._accumulator-=STEP;
      const edgesFor=side=>Object.fromEntries(pressKeys.map(key=>
        [key,Boolean(this._edges[side][key])]));
      const tick={home:{...orders.home,...edgesFor('home')},
        away:{...orders.away,...edgesFor('away')}};
      this._tick(STEP,tick);
      this._edges={home:{},away:{}};
    }
    this._accumulator=Math.max(0,this._accumulator);
  }
  substitute(side,offId,onId) {
    const state=this.state;
    const active=this._team(side).map(p=>p.id);
    const bench=state.players.filter(p=>p.team===side&&p.bench).map(p=>p.id);
    const sentOff=state.players.filter(p=>p.team===side&&p.discipline.red).map(p=>p.id);
    const verdict=checkSubstitution({
      phase:state.phase,side,offId,onId,active,bench,sentOff,
      substitutions:state.substitutions[side],windowsUsed:state.windows[side],
      windowAlreadyOpen:this._openWindow[side],
      limits:{substitutions:this.substitutionLimit,substitutionWindows:this.substitutionWindows},
    });
    if(!verdict.allowed)return verdict;
    const off=this._actor(offId),on=this._actor(onId);
    // A manager cannot create an illegitimate XI by replacing an outfielder
    // with a reserve goalkeeper or removing the sole keeper.
    if(!canOccupyFullSlot({primaryPosition:on.position,positionGroup:on.positionGroup},off.slot))
      return {allowed:false,reason:'ineligible-player'};
    on.active=true;on.bench=false;on.slot=off.slot;on.role=off.role;
    on.x=off.x;on.z=off.z;on.vx=0;on.vz=0;
    off.active=false;off.bench=false;off.slot=null;
    state.substitutions[side]++;
    if(verdict.consumesWindow){state.windows[side]++;this._openWindow[side]=true;}
    if(this._selected(side)?.id===offId)this._setSelected(side,onId);
    this._event('substitution',off.name+' replaced by '+on.name,{side});
    return {allowed:true,reason:'accepted',consumesWindow:verdict.consumesWindow};
  }
}
