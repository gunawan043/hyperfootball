const { test }=require('node:test');
const assert=require('node:assert/strict');
const {tacticalPlan,threatOnLine}=require('../src/tactical-ai');
function fixture(){return {pitch:{width:68,length:105},attackDirection:{A:1,B:-1},ball:{x:0,z:0,ownerId:'a1',ownerTeam:'A'},players:[
{id:'a1',team:'A',x:0,z:0,role:'CM',stamina:1},
{id:'a2',team:'A',x:5,z:6,role:'FW',stamina:1,attributes:{offBall:1,speed:1}},
{id:'a3',team:'A',x:-12,z:2,role:'LM',stamina:.6},
{id:'a4',team:'A',x:9,z:-8,role:'CB',stamina:1},
{id:'b1',team:'B',x:1,z:3,role:'CB',stamina:1,home:{x:2,z:6},attributes:{defending:1}},
{id:'b2',team:'B',x:11,z:3,role:'CB',stamina:1,home:{x:10,z:5}},
{id:'b3',team:'B',x:-10,z:10,role:'CM',stamina:.7,home:{x:-10,z:9}},
{id:'b4',team:'B',x:20,z:10,role:'FW',stamina:1,home:{x:18,z:12}},
{id:'ak',team:'A',x:0,z:-45,role:'GK'},
{id:'bk',team:'B',x:0,z:45,role:'GK'}]};}
const get=(orders,id,team)=>orders.find(o=>o.id===id&&(!team||o.team===team));
test('one order per player; source immutable',()=>{const s=fixture(),before=JSON.stringify(s),orders=tacticalPlan(s);assert.equal(orders.length,s.players.length);assert.equal(new Set(orders.map(o=>o.team+o.id)).size,orders.length);assert.equal(JSON.stringify(s),before)});
test('carrier retains ball and receivers support',()=>{const orders=tacticalPlan(fixture());assert.equal(get(orders,'a1').mode,'retain-ball');assert.equal(get(orders,'a2').type,'support');assert.ok(Number.isFinite(get(orders,'a2').target.z))});
test('at most two pressers and distinct lead/cover targets',()=>{const orders=tacticalPlan(fixture());const press=orders.filter(o=>o.mode==='press'||o.mode==='cover-press');assert.equal(press.length,2);assert.notDeepEqual(press[0].target,press[1].target)});
test('keeper preserves its location',()=>{const o=tacticalPlan(fixture());assert.deepEqual(get(o,'bk').target,{x:0,z:45});assert.equal(get(o,'ak').type,'keeper')});
test('deterministic across input ordering',()=>{const s=fixture();assert.deepEqual(tacticalPlan(s),tacticalPlan({...s,players:[...s.players].reverse()}))});
test('fatigued team does not press',()=>{const s=fixture();for(const p of s.players.filter(p=>p.team==='B'))p.stamina=.1;assert.equal(tacticalPlan(s).filter(o=>['press','cover-press'].includes(o.mode)).length,0)});
test('eligible defenders press despite nearby exhaustion',()=>{const s=fixture();s.players.find(p=>p.id==='b1').stamina=.05;s.players.find(p=>p.id==='b2').stamina=.05;const o=tacticalPlan(s);assert.equal(o.filter(v=>v.team==='B'&&['press','cover-press'].includes(v.mode)).length,2);assert.notEqual(get(o,'b1').mode,'press')});
test('interception risk reacts to defender position',()=>{assert.ok(threatOnLine({x:0,z:0},{x:0,z:20},[{x:0,z:10,attributes:{defending:1}}])>threatOnLine({x:0,z:0},{x:0,z:20},[{x:20,z:10,attributes:{defending:1}}]))});
test('support urgency decreases with stamina',()=>{const s=fixture(),hi=get(tacticalPlan(s),'a2').urgency;s.players.find(p=>p.id==='a2').stamina=.2;assert.ok(get(tacticalPlan(s),'a2').urgency<hi)});
test('attack direction affects support target',()=>{const s=fixture(),forward=get(tacticalPlan(s),'a2');s.attackDirection.A=-1;assert.notDeepEqual(get(tacticalPlan(s),'a2'),forward)});
test('targets remain inside pitch',()=>{const s=fixture();s.players.find(p=>p.id==='a2').x=33.8;s.players.find(p=>p.id==='a2').z=52;for(const order of tacticalPlan(s)){assert.ok(Math.abs(order.target.x)<=33);assert.ok(Math.abs(order.target.z)<=51.5)}});
test('defenders mark distinct receivers',()=>{const screens=tacticalPlan(fixture()).filter(o=>o.team==='B'&&o.mode==='screen-lane');assert.ok(screens.length>=2);assert.equal(new Set(screens.map(o=>o.markId)).size,screens.length)});
test('defenders with no receivers hold shape',()=>{const s=fixture();s.players=s.players.filter(p=>p.team==='B'||p.id==='a1');const orders=tacticalPlan(s);assert.equal(orders.filter(o=>o.mode==='screen-lane').length,0);assert.ok(orders.some(o=>o.team==='B'&&o.mode==='hold-shape'))});
test('nonplaying phases prohibit pressing and support runs',()=>{for(const phase of ['stoppage','halftime','finished']){const s=fixture();s.phase=phase;for(const o of tacticalPlan(s)){assert.equal(o.mode,'preserve-position');assert.equal(o.urgency,0)}}});
test('duplicate ids across teams require ownerTeam to disambiguate',()=>{const s=fixture();s.players.find(p=>p.id==='b1').id='a1';delete s.ball.ownerTeam;assert.throws(()=>tacticalPlan(s),/ambiguous ball owner/);s.ball.ownerTeam='A';const orders=tacticalPlan(s);assert.equal(orders.filter(o=>o.type==='carrier').length,1);assert.notEqual(get(orders,'a1','B').type,'carrier')});
test('rejects invalid player, owner, and pitch geometry',()=>{const s=fixture();s.pitch.width=Infinity;assert.throws(()=>tacticalPlan(s),/invalid pitch/);const t=fixture();t.ball.ownerTeam='missing';assert.throws(()=>tacticalPlan(t),/ball owner does not exist/);const u=fixture();u.players.push({...u.players[0]});assert.throws(()=>tacticalPlan(u),/duplicate player/);const v=fixture();v.ball.x=NaN;assert.throws(()=>tacticalPlan(v),/invalid ball/)});
