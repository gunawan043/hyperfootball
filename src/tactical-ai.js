/** GAME-02: pure, replay-stable tactical planner. No engine mutation. */
const EPS = 1e-9;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pos = p => ({ x: p.x, z: p.z });
const interpolate = (a, b, t) => ({x: a.x + (b.x-a.x)*t, z:a.z+(b.z-a.z)*t});
const inside = (p, width, length) => ({x:clamp(p.x,-width/2+1,width/2-1),z:clamp(p.z,-length/2+1,length/2-1)});
const skill = (p,key,fallback=.5) => clamp(Number.isFinite(p.attributes?.[key]) ? p.attributes[key] : fallback,0,1);
const energy = p => clamp(Number.isFinite(p.stamina) ? p.stamina : 1,0,1);
const ordered = arr => [...arr].sort((a,b)=>String(a.team).localeCompare(String(b.team))||String(a.id).localeCompare(String(b.id)));
const nearest = (p,others) => others.length ? Math.min(...others.map(o=>dist(p,o))) : 50;

/** Rough pass-lane obstruction. GAME-01 remains the authority for actual pass decisions. */
function threatOnLine(from,to,opponents) {
  const dx=to.x-from.x, dz=to.z-from.z, len2=dx*dx+dz*dz;
  if(len2<EPS)return 1;
  let risk=0;
  for(const opponent of opponents) {
    const t=clamp(((opponent.x-from.x)*dx+(opponent.z-from.z)*dz)/len2,0,1);
    if(t<.04||t>.98)continue;
    const gap=dist({x:from.x+t*dx,z:from.z+t*dz},opponent);
    const reach=1.25+2.5*skill(opponent,'defending')+.8*energy(opponent);
    risk=Math.max(risk,clamp((3-(gap-reach))/4,0,1)*(1-.23*t));
  }
  return risk;
}

function screenPoint(ball,receiver,width,length) {
  const d=dist(ball,receiver);
  return inside(interpolate(ball,receiver,d<EPS?0:clamp(4.5/d,.22,.68)),width,length);
}

function assignScreens(defenders, opponents, carrier, ball, width, length) {
  const receivers=ordered(opponents.filter(p=>p.role!=='GK' && !(carrier && p.team===carrier.team && p.id===carrier.id)));
  const claims=[];
  for(const defender of defenders) {
    const home=Number.isFinite(defender.home?.x)&&Number.isFinite(defender.home?.z)?defender.home:defender;
    for(const receiver of receivers) {
      const point=screenPoint(ball,receiver,width,length);
      claims.push({defender,receiver,point,cost:dist(defender,point)+.25*dist(home,point)-1.5*skill(defender,'defending')});
    }
  }
  claims.sort((a,b)=>a.cost-b.cost||String(a.defender.id).localeCompare(String(b.defender.id))||String(a.receiver.id).localeCompare(String(b.receiver.id)));
  const usedDefenders=new Set(), usedReceivers=new Set(), result=new Map();
  for(const candidate of claims) {
    if(usedDefenders.has(candidate.defender.id)||usedReceivers.has(candidate.receiver.id))continue;
    result.set(candidate.defender.id,candidate);
    usedDefenders.add(candidate.defender.id);
    usedReceivers.add(candidate.receiver.id);
  }
  return result;
}

function supportOrder(p,ball,teammates,opponents,width,length,direction) {
  const foot=skill(p,'offBall',skill(p,'attack')) , stamina=energy(p), speed=skill(p,'speed');
  const advance=(3.5+5*foot+2.3*speed)*(.35+.65*stamina);
  const options=[
    {mode:'advance',offset:{x:0,z:direction*advance}},
    {mode:'wide-left',offset:{x:-Math.max(3,width*.12),z:direction*advance*.55}},
    {mode:'wide-right',offset:{x:Math.max(3,width*.12),z:direction*advance*.55}},
    {mode:'offer-short',offset:{x:(p.x>ball.x?-1:1)*2.5,z:-direction*2.8}},
    {mode:'hold-shape',offset:{x:0,z:0}}
  ];
  const candidates=options.map((option,index)=>{
    const target=inside({x:p.x+option.offset.x,z:p.z+option.offset.z},width,length);
    const separation=nearest(target,opponents), teammateSpace=nearest(target,teammates.filter(t=>t.id!==p.id));
    const risk=threatOnLine(ball,target,opponents), ballDistance=dist(ball,target);
    const push=(target.z-p.z)*direction;
    const score=1.15*clamp(separation/9,0,1)+.55*clamp(push/11,-1,1)
      +.3*clamp((25-ballDistance)/25,-.7,1)-1.8*risk
      -.6*clamp((4-teammateSpace)/4,0,1)-.35*clamp((ballDistance-24)/25,0,1)
      +(option.mode==='hold-shape'?.1:0)+(option.mode==='offer-short'&&nearest(p,opponents)<5?.22:0);
    return {mode:option.mode,target,score,risk,index};
  }).sort((a,b)=>b.score-a.score||a.index-b.index);
  const best=candidates[0];
  return {type:'support',mode:best.mode,target:best.target,risk:+best.risk.toFixed(5),urgency:clamp(.3+.5*stamina+.2*foot,0,1)};
}

/**
 * snapshot: {pitch:{width,length}, attackDirection:{[team]:1|-1},
 *   phase?:'playing'|'stoppage'|'halftime'|'finished',
 *   ball:{x,z,ownerId?,ownerTeam?}, attackingTeam?,
 *   players:[{id,team,x,z,role,stamina,attributes?,home?}]}
 * Returns sorted orders {id,team,type,mode,target,urgency,markId?}.
 */
function tacticalPlan(snapshot) {
  if(!snapshot||!Array.isArray(snapshot.players)||!snapshot.ball)throw new TypeError('snapshot must contain players and ball');
  const width=snapshot.pitch?.width??68, length=snapshot.pitch?.length??105;
  if(!Number.isFinite(width)||!Number.isFinite(length)||width<=5||length<=5)throw new RangeError('invalid pitch');
  if(!Number.isFinite(snapshot.ball.x)||!Number.isFinite(snapshot.ball.z))throw new TypeError('invalid ball position');
  if(snapshot.players.some(p=>!p||p.id===undefined||p.team===undefined||!Number.isFinite(p.x)||!Number.isFinite(p.z)))throw new TypeError('invalid player');
  const players=ordered(snapshot.players);
  if(new Set(players.map(p=>String(p.team)+'|'+String(p.id))).size!==players.length)throw new TypeError('duplicate player identity');
  const owners=players.filter(p=>p.id===snapshot.ball.ownerId&&(snapshot.ball.ownerTeam===undefined||p.team===snapshot.ball.ownerTeam));
  if(owners.length>1)throw new TypeError('ambiguous ball owner: provide ball.ownerTeam');
  if(snapshot.ball.ownerTeam!==undefined&&snapshot.ball.ownerId!==undefined&&!owners.length)throw new TypeError('ball owner does not exist');
  const owner=owners[0], attackingTeam=owner?.team??snapshot.attackingTeam;
  const stopped=['stoppage','halftime','finished'].includes(snapshot.phase);
  const orders=[];
  for(const team of [...new Set(players.map(p=>p.team))]) {
    const members=players.filter(p=>p.team===team);
    if(stopped) {
      for(const p of members)orders.push({id:p.id,team,type:p.role==='GK'?'keeper':'hold',mode:'preserve-position',target:pos(p),urgency:0});
      continue;
    }
    const field=members.filter(p=>p.role!=='GK'), opponents=players.filter(p=>p.team!==team);
    const direction=snapshot.attackDirection?.[team]===-1?-1:1;
    if(team===attackingTeam) {
      for(const p of field) {
        if(owner&&p.id===owner.id&&p.team===owner.team)orders.push({id:p.id,team,type:'carrier',mode:'retain-ball',target:pos(p),urgency:1});
        else orders.push({id:p.id,team,...supportOrder(p,snapshot.ball,field,opponents,width,length,direction)});
      }
    } else {
      const eligible=field.filter(p=>energy(p)>.18).map(p=>({p,score:dist(p,snapshot.ball)/(.45+.35*energy(p)+.2*skill(p,'defending'))}))
        .sort((a,b)=>a.score-b.score||String(a.p.id).localeCompare(String(b.p.id)));
      const pressers=new Set(eligible.slice(0,2).map(e=>e.p.id));
      const lead=eligible[0]?.p.id;
      const screens=assignScreens(field.filter(p=>!pressers.has(p.id)),opponents,owner&&owner.team!==team?owner:null,snapshot.ball,width,length);
      const threats=ordered(opponents.filter(o=>o.role!=='GK'&&!(owner&&o.id===owner.id&&o.team===owner.team)));
      for(const p of field) {
        const home=Number.isFinite(p.home?.x)&&Number.isFinite(p.home?.z)?p.home:p;
        const blend=.7+.2*(1-energy(p));
        const line=inside({x:home.x*blend+snapshot.ball.x*(1-blend),z:home.z*blend+snapshot.ball.z*(1-blend)},width,length);
        if(pressers.has(p.id)) {
          const carrier=owner&&owner.team!==team?owner:snapshot.ball;
          const primary=p.id===lead;
          const outlet=[...threats].sort((a,b)=>dist(a,carrier)-dist(b,carrier)||String(a.id).localeCompare(String(b.id)))[0];
          const fallback={x:carrier.x,z:carrier.z-direction*4};
          const target=primary?inside(pos(carrier),width,length):screenPoint(carrier,outlet??fallback,width,length);
          orders.push({id:p.id,team,type:'defend',mode:primary?'press':'cover-press',target,urgency:clamp(.35+.6*energy(p),0,1)});
        } else {
          const assignment=screens.get(p.id);
          const weight=(.22+.34*skill(p,'defending'))*energy(p);
          orders.push({id:p.id,team,type:'defend',mode:assignment?'screen-lane':'hold-shape',
            target:inside(assignment?interpolate(line,assignment.point,weight):line,width,length),
            urgency:clamp(.25+.4*energy(p),0,1),...(assignment?{markId:assignment.receiver.id}:{})});
        }
      }
    }
    for(const p of members.filter(p=>p.role==='GK'))orders.push({id:p.id,team,type:'keeper',mode:'preserve-keeper',target:pos(p),urgency:0});
  }
  return orders.sort((a,b)=>String(a.team).localeCompare(String(b.team))||String(a.id).localeCompare(String(b.id)));
}
module.exports={tacticalPlan,threatOnLine};
