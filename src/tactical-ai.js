/**
 * GAME-02: deterministic, stateless tactical movement decisions.
 * Input positions are metres in the X/Z pitch plane. GAME-01 alone selects passes.
 * Orders are movement intentions; caller must use its normal physics/steering.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const at = player => ({ x: player.x, z: player.z });
const between = (a, b, fraction) => ({
  x: a.x + (b.x - a.x) * fraction,
  z: a.z + (b.z - a.z) * fraction,
});
const ability = (player, key) => clamp(Number.isFinite(player.attributes?.[key]) ? player.attributes[key] : .5, 0, 1);
const stamina = player => clamp(Number.isFinite(player.stamina) ? player.stamina : 1, 0, 1);
const compare = (a, b) => String(a.id).localeCompare(String(b.id));
const project = (point, field) => ({
  x: clamp(point.x, -field.width / 2 + 1, field.width / 2 - 1),
  z: clamp(point.z, -field.length / 2 + 1, field.length / 2 - 1),
});
const closest = (point, opponents) =>
  opponents.length ? Math.min(...opponents.map(opponent => distance(point, opponent))) : 30;

export function tacticalLaneRisk(from, to, opponents) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const d2 = dx * dx + dz * dz;
  if (d2 < 1e-6) return 1;
  let risk = 0;
  for (const opponent of opponents) {
    const t = clamp(((opponent.x - from.x) * dx + (opponent.z - from.z) * dz) / d2, 0, 1);
    if (t <= .06 || t >= .96) continue;
    const gap = distance(opponent, { x: from.x + dx * t, z: from.z + dz * t });
    const radius = 1.2 + .9 * ability(opponent, 'defense') + .4 * stamina(opponent);
    risk = Math.max(risk, clamp((radius + 2.4 - gap) / 4.4, 0, 1) * (1 - t * .2));
  }
  return risk;
}

function basePosition(player, ball, direction, attacking, field) {
  const qBall = ball.z * direction;
  const lateral = player.team === 'home' ? 1 : -1;
  const side = player.position === 'LM' ? -1 : player.position === 'RM' ? 1 : 0;
  let q, x;
  if (attacking) {
    q = player.position === 'CB' ? clamp(qBall - 14, -25, 8)
      : player.position === 'ST' ? clamp(qBall + 12, -2, 29)
      : clamp(qBall + (player.position === 'RM' ? 3 : -2), -20, 26);
    x = side ? side * lateral * 11.5 + ball.x * .15 : ball.x * .3;
  } else {
    q = player.position === 'CB' ? clamp(qBall - 8, -28, -8)
      : player.position === 'ST' ? clamp(qBall + 7, -8, 14)
      : clamp(qBall - 2, -24, 5);
    x = side ? side * lateral * 8.5 + ball.x * .2 : ball.x * .35;
  }
  return project({ x, z: q * direction }, field);
}

function offerSupport(player, team, opponents, ball, direction, field) {
  const base = basePosition(player, ball, direction, true, field);
  const energy = stamina(player), offBall = ability(player, 'offBall');
  const candidates = [
    { mode: 'offer', target: base },
    { mode: 'run-forward', target: project({ x: base.x, z: base.z + direction * (3 + 6 * energy * offBall) }, field) },
    { mode: 'move-wide', target: project({ x: base.x + Math.sign(base.x || (player.position === 'LM' ? -1 : 1)) * (4 + 4 * energy), z: base.z }, field) },
    { mode: 'short-option', target: project({ x: ball.x + (player.x > ball.x ? 1 : -1) * 5, z: ball.z - direction * (4 + 3 * (1 - offBall)) }, field) },
  ];
  let best = null;
  for (const [index, candidate] of candidates.entries()) {
    const gap = closest(candidate.target, opponents);
    const teammateGap = closest(candidate.target, team.filter(p => p.id !== player.id));
    const risk = tacticalLaneRisk(ball, candidate.target, opponents);
    const ballDistance = distance(ball, candidate.target);
    const progression = (candidate.target.z - player.z) * direction;
    const structure = distance(candidate.target, base);
    const score = 1.35 * clamp(gap / 9, 0, 1)
      - 1.9 * risk
      + .36 * clamp(progression / 12, -1, 1)
      - .47 * clamp((4 - teammateGap) / 4, 0, 1)
      - .35 * clamp((ballDistance - 25) / 18, 0, 1)
      - .018 * structure
      + (candidate.mode === 'offer' ? .24 : 0)
      + (candidate.mode === 'run-forward' ? .2 * energy * offBall : 0);
    if (!best || score > best.score + 1e-9) best = { ...candidate, score, risk, index };
  }
  return { id: player.id, team: player.team, type: 'support', mode: best.mode, target: best.target, risk: best.risk,
    urgency: clamp(.25 + .45 * energy + .25 * offBall, .1, 1) };
}

function defend(team, opponents, ball, controlledId, direction, field) {
  const eligible = team.filter(p => p.id !== controlledId && stamina(p) > .18);
  const pressOrder = eligible.map(player => ({
    player,
    cost: distance(player, ball) / (.55 + .35 * stamina(player) + .3 * ability(player, 'defense')),
  })).sort((a, b) => a.cost - b.cost || compare(a.player, b.player));
  const lead = pressOrder[0]?.player;
  const cover = pressOrder[1]?.player;
  const candidates = opponents.filter(p => p.role !== 'keeper' && p.id !== ball.ownerId).sort(compare);
  // Reserve the secondary presser's outlet before assigning the screening block.
  const outlet = cover ? [...candidates].sort((a,b)=>distance(a,ball)-distance(b,ball)||compare(a,b))[0] : null;
  const free = team.filter(p => p.id !== controlledId && p.id !== lead?.id && p.id !== cover?.id).sort(compare);
  const assigned = new Map(), claimed = new Set(outlet ? [outlet.id] : []);
  const bids = [];
  for (const player of free) for (const receiver of candidates) {
    const point = between(ball, receiver, clamp(4 / Math.max(4, distance(ball, receiver)), .25, .75));
    bids.push({player,receiver,point,cost:distance(player,point)-ability(player,'defense')});
  }
  bids.sort((a,b)=>a.cost-b.cost||compare(a.player,b.player)||compare(a.receiver,b.receiver));
  for (const bid of bids) {
    if (!assigned.has(bid.player.id) && !claimed.has(bid.receiver.id)) {
      assigned.set(bid.player.id,bid);
      claimed.add(bid.receiver.id);
    }
  }
  return team.map(player => {
    const base = basePosition(player, ball, direction, false, field);
    const energy = stamina(player);
    if (player.id === controlledId) return { id: player.id,team:player.team,type:'manual',mode:'controlled',target:at(player),urgency:0 };
    if (player.id === lead?.id) return { id:player.id,team:player.team,type:'defend',mode:'press',
      target:project({x:ball.x + .16*(ball.vx||0),z:ball.z + .16*(ball.vz||0)},field),
      urgency:clamp(.35+.55*energy,0,1) };
    if (player.id === cover?.id) {
      const target = outlet ? between(ball,outlet,.32) : {x:ball.x,z:ball.z-direction*4};
      return {id:player.id,team:player.team,type:'defend',mode:'cover-press',target:project(target,field),
        urgency:clamp(.3+.45*energy,0,1), ...(outlet ? {markId:outlet.id} : {})};
    }
    const bid = assigned.get(player.id);
    const weight = (.22 + .3 * ability(player,'defense')) * energy;
    return {id:player.id,team:player.team,type:'defend',mode:bid?'screen-lane':'hold-shape',
      target:bid?project(between(base,bid.point,weight),field):base,urgency:clamp(.2+.4*energy,0,1),
      ...(bid?{markId:bid.receiver.id}:{}) };
  });
}

/**
 * snapshot: { field:{width,length},ball:{x,z,vx?,vz?,ownerId?}, attackingTeam,
 * attackDirection:{home:-1,away:1}, controlledId, phase:'playing',
 * players:[{id,team,role,position,x,z,stamina,attributes:{offBall,defense}}] }
 * Returns a stable array of orders. Player input is never mutated.
 */
export function planTeamTactics(snapshot) {
  if (!snapshot?.ball || !Array.isArray(snapshot.players) || !Number.isFinite(snapshot.ball.x) || !Number.isFinite(snapshot.ball.z)) {
    throw new TypeError('Tactical snapshot needs a finite ball and players');
  }
  const field = snapshot.field ?? {width:48,length:72};
  if (![field.width,field.length].every(v=>Number.isFinite(v)&&v>5)) throw new RangeError('Invalid tactical field');
  const players = [...snapshot.players].sort((a,b)=>String(a.team).localeCompare(String(b.team))||compare(a,b));
  if (players.some(p=>!p||p.id===undefined||!Number.isFinite(p.x)||!Number.isFinite(p.z))) throw new TypeError('Invalid tactical player');
  if (new Set(players.map(p=>p.team+'|'+p.id)).size!==players.length) throw new TypeError('Duplicate tactical player');
  const playing = snapshot.phase === 'playing';
  const teams = [...new Set(players.map(p=>p.team))].sort();
  const orders = [];
  for (const teamId of teams) {
    const team = players.filter(p=>p.team===teamId);
    const fieldPlayers = team.filter(p=>p.role!=='keeper');
    const opponents = players.filter(p=>p.team!==teamId);
    const direction = snapshot.attackDirection?.[teamId]===-1?-1:1;
    const attacking = snapshot.attackingTeam===teamId;
    for (const keeper of team.filter(p=>p.role==='keeper')) {
      orders.push({id:keeper.id,team:teamId,type:'keeper',mode:'preserve-keeper',target:at(keeper),urgency:0});
    }
    if (!playing) {
      for (const player of fieldPlayers) orders.push({id:player.id,team:teamId,type:'hold',mode:'stoppage',target:at(player),urgency:0});
      continue;
    }
    if (attacking) {
      for (const player of fieldPlayers) {
        if (player.id===snapshot.controlledId) orders.push({id:player.id,team:teamId,type:'manual',mode:'controlled',target:at(player),urgency:0});
        else if (player.id===snapshot.ball.ownerId) orders.push({id:player.id,team:teamId,type:'carrier',mode:'carry-ball',target:at(player),urgency:1});
        else orders.push(offerSupport(player,fieldPlayers,opponents,snapshot.ball,direction,field));
      }
    } else orders.push(...defend(fieldPlayers,opponents,snapshot.ball,snapshot.controlledId,direction,field));
  }
  return orders.sort((a,b)=>String(a.team).localeCompare(String(b.team))||compare(a,b));
}
