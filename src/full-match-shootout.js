/**
 * E2 offline shootout for knockout ties. Deterministic seed and explicit aim /
 * goalkeeper direction; no licensing or "official" player statistics.
 */
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const valid=v=>typeof v==='number'&&Number.isFinite(v);
const other=side=>side==='home'?'away':'home';

export class FullPenaltyShootout {
  constructor({seed=13,kicksPerTeam=5}={}) {
    if(!Number.isSafeInteger(seed)||seed<=0||seed>0xffffffff
      ||!Number.isInteger(kicksPerTeam)||kicksPerTeam<3||kicksPerTeam>5)
      throw new RangeError('Invalid penalty shootout parameters');
    this.seed=seed>>>0;
    this.kicksPerTeam=kicksPerTeam;
    this.state={status:'shooting',score:{home:0,away:0},kicks:{home:0,away:0},
      next:'home',winner:null,history:[]};
  }
  _random() {
    let x=this.seed>>>0;
    x^=x<<13;x^=x>>>17;x^=x<<5;
    this.seed=x>>>0;
    return this.seed/0x100000000;
  }
  take({side,aim=0,keeperDive=0,power=.76,accuracy=.70}={}) {
    if(this.state.status!=='shooting')throw new Error('Shootout already completed');
    if(side!==this.state.next)throw new RangeError('Wrong team's penalty turn');
    if(![aim,keeperDive,power,accuracy].every(valid)
      ||Math.abs(aim)>1||Math.abs(keeperDive)>1
      ||power<0||power>1||accuracy<0||accuracy>1)
      throw new TypeError('Invalid penalty attempt parameters');
    const matchingDive=Math.sign(aim)===Math.sign(keeperDive)
      &&Math.abs(keeperDive)>=.4;
    const technique=clamp(.56+.25*accuracy+.12*power-.12*Math.abs(aim)
      -(matchingDive ? 0.17 : 0),.12,.95);
    const goal=this._random()<technique;
    this.state.kicks[side]++;
    if(goal)this.state.score[side]++;
    const row={number:this.state.history.length+1,side,goal,
      aim,keeperDive,power,accuracy};
    this.state.history.push(row);
    const home=this.state.kicks.home,away=this.state.kicks.away;
    const remainingHome=Math.max(0,this.kicksPerTeam-home);
    const remainingAway=Math.max(0,this.kicksPerTeam-away);
    let winner=null;
    const suddenDeath=home>this.kicksPerTeam||away>this.kicksPerTeam;
    if(!suddenDeath){
      if(this.state.score.home>this.state.score.away+remainingAway)winner='home';
      else if(this.state.score.away>this.state.score.home+remainingHome)winner='away';
    }
    // After the initial series, both teams must have taken the SAME number
    // of kicks before a sudden-death winner can be declared.
    if(!winner&&home===away&&home>=this.kicksPerTeam
      &&this.state.score.home!==this.state.score.away)
      winner=this.state.score.home>this.state.score.away?'home':'away';
    if(winner){
      this.state.status='finished';
      this.state.winner=winner;
      this.state.next=null;
    }else this.state.next=other(side);
    return {...row,teamScore:this.state.score[side],winner:this.state.winner};
  }
  snapshot(){return structuredClone(this.state)}
}
