import {FullMatchSimulation} from './full-match-simulation.js';
import {createCareer,loadCareer,saveCareer,trainCareerPlayer,careerTransfer,
  recordCareerResult,careerFixtures} from './full-match-career.js';
import {demoFullMatchSetup,fullMatchSetup,FULL_FIELD} from './full-match-formations.js';
import {createLeague,leagueTable,restoreCompetition,serializeCompetition,
  pendingLeagueFixtures} from './full-match-competition.js';
import {nextCareerMatch,recordPlayedCareerMatch,finishCareerSeason} from './full-match-fixture-session.js';
import {createDemoCatalog} from './roster.js';
import {fetchRosterSource,readBoundedSourceBody} from './roster-source-client.js';
import {apiFriendlyClubs,buildApiFriendlySetup,buildRealMatchSetup} from './full-match-api-bridge.js';
import {describeTeamProfile} from './api-club-profile.js';
import {fetchElevenReadiness} from './eleven-live-readiness.js';
import {fetchApiUsageStatus} from './api-usage-status.js';
import {practiceEntry} from './practice-entry.js';

const $=id=>document.getElementById(id);
const canvas=$('field'),ctx=canvas.getContext('2d',{alpha:false});
const canvas3d=$('field-3d');
let visual3d=null,visual3dActive=false,visual3dLoading=false;
const saveKey='hyperfootball.e3.league.v1';
const careerKey='hyperfootball.e3.career.v1';
const practiceEleven=practiceEntry(window.location.search,'11v11');
const realMatch=new URLSearchParams(window.location.search).get('mode')==='real';
const localTeams=demoFullMatchSetup();
const clubFor=side=>{
  const club=localTeams.teams[side];
  return {id:club.id,name:club.name,players:[...club.starters,...club.bench]};
};
const leagueClubs=['home','away'].map(side=>({id:localTeams.teams[side].id,
  name:localTeams.teams[side].name}));
const readSeason=()=>{
  try {
    const raw=localStorage.getItem(saveKey);
    const value=raw?restoreCompetition(raw):null;
    if(value?.kind==='league'&&value.clubs.length===leagueClubs.length
      &&value.clubs.every((x,i)=>x.id===leagueClubs[i].id))return value;
  }catch { /* storage may be disabled, tampered with or blocked */ }
  return createLeague(leagueClubs);
};
let league=readSeason();
const readCareer=()=>{
  try{
    const raw=localStorage.getItem(careerKey);
    const saved=raw?loadCareer(raw):null;
    if(saved?.managerClubId===leagueClubs[0].id
      &&saved.clubs.every((team,index)=>team.id===leagueClubs[index]?.id))return saved;
  }catch{/* corrupt saves cannot change the current fixture or roster */}
  let migrated=createCareer({clubs:[clubFor('home'),clubFor('away')],
    managerClubId:leagueClubs[0].id,seedBudget:20_000});
  // One-time import for users with old league-only saves. These results
  // become part of the canonical career save; no fixtures are discarded.
  for(const fixture of league.fixtures) {
    if(fixture.result)migrated=recordCareerResult(migrated,fixture.id,fixture.result);
  }
  return migrated;
};
let career=readCareer();
// The career key is the single authoritative durable season snapshot.
// The separate league key is retained only as an optional legacy backup.
league=structuredClone(career.league);
let fixtureBinding=null;
let matchRecorded=false;
let fixtureProblem='';
let apiCatalog=null;
let apiClubs=[];
let apiLoading=false;
let quotaLoading=false;
let realReady=false;
let statsLoading=false;
let statsPage=0;
let statsAvailablePages=0;
let sim;
let lastEventId=0;
let prior=performance.now();
const pressed=new Set();
const edges={home:{},away:{}};
const actions={
  KeyJ:['home','passPressed'],KeyK:['home','shootPressed'],
  KeyQ:['home','switchPressed'],KeyF:['home','tacklePressed'],
  KeyU:['away','passPressed'],KeyI:['away','shootPressed'],
  KeyO:['away','switchPressed'],KeyP:['away','tacklePressed'],
};
const watched=new Set([
  'KeyW','KeyA','KeyS','KeyD','ShiftLeft',
  'ArrowUp','ArrowLeft','ArrowDown','ArrowRight','ShiftRight',
  ...Object.keys(actions),'Enter','Escape',
]);
const selectionInput=()=>{
  const down=code=>pressed.has(code);
  const home={
    moveX:Number(down('KeyD'))-Number(down('KeyA')),
    moveZ:Number(down('KeyW'))-Number(down('KeyS')),
    sprint:down('ShiftLeft'),...edges.home,
  };
  const away={
    moveX:Number(down('ArrowRight'))-Number(down('ArrowLeft')),
    moveZ:Number(down('ArrowUp'))-Number(down('ArrowDown')),
    sprint:down('ShiftRight'),...edges.away,
  };
  edges.home={};edges.away={};
  return {home,away};
};

const apiOfflineHome=clubFor('home'),apiOfflineAway=clubFor('away');
const renderClubProfiles=()=>{
  const available=realMatch?apiClubs:[apiOfflineHome,apiOfflineAway,...apiClubs];
  for(const side of ['home','away']){
    const club=available.find(item=>item.id===$('api-'+side).value);
    const official=club?.source?.provider==='api-football';
    $('api-'+side+'-info').textContent=club
      ?(official?'KLUB API · ':'KLUB DEMO · ')
        +describeTeamProfile(club)+' · '+club.players.length+' pemain dalam skuad'
      :'Profil klub belum tersedia.';
  }
};
const statsClub=()=>{
  const side=$('stats-team').value;
  return apiClubs.find(club=>club.id===$('api-'+side).value)||null;
};
const resetStats=()=>{
  statsPage=0;
  statsAvailablePages=0;
  $('stats-results').replaceChildren();
  $('stats-status').textContent='Statistik belum dimuat. Tombol ini tidak memanggil API sampai ditekan.';
};
const updateStatsTeamLabels=()=>{
  for(const side of ['home','away']){
    const option=$('stats-team').querySelector('option[value="'+side+'"]');
    const club=apiClubs.find(item=>item.id===$('api-'+side).value);
    option.textContent=side.toUpperCase()+' · '+(club?.name??'belum dipilih');
  }
};
const metricLabel=value=>Number.isSafeInteger(value)?String(value):'—';
const renderStats=payload=>{
  const list=$('stats-results');
  list.replaceChildren();
  for(const player of payload.players){
    const row=document.createElement('div');
    row.className='stats-row';
    row.setAttribute('role','listitem');
    const name=document.createElement('div');
    name.className='stats-name';
    name.textContent=player.name;
    row.append(name);
    if(!player.competitions.length){
      const noData=document.createElement('p');
      noData.textContent='Kompetisi dan statistik pemain tidak dilaporkan.';
      row.append(noData);
    }
    for(const comp of player.competitions){
      const p=document.createElement('p');
      p.textContent=(comp.league??'Kompetisi '+comp.leagueId)
        +' · main '+metricLabel(comp.appearances)
        +' · menit '+metricLabel(comp.minutes)
        +' · gol '+metricLabel(comp.goals)
        +' · assist '+metricLabel(comp.assists);
      row.append(p);
    }
    list.append(row);
  }
  if(!payload.players.length)
    list.textContent='Tidak ada statistik pemain dalam halaman ini untuk musim tersebut.';
};
const fetchStatsPage=async page=>{
  if(statsLoading||!statsClub()||sim.state.phase!=='ready')return;
  const choice=$('stats-team').value, club=statsClub();
  const id=/^api-football:team:([1-9]\d{0,8})$/.exec(club.id)?.[1];
  if(!id)return;
  statsLoading=true;show();
  $('stats-status').textContent='Memuat halaman statistik dari cache atau penyedia...';
  try{
    const url='/api/player-stats?team='+id+'&page='+page;
    const response=await fetch(url,{method:'GET',
      headers:{Accept:'application/json'},cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(18000)});
    const body=await readBoundedSourceBody(response);
    const payload=JSON.parse(body);
    if(!response.ok||!['ready','partial'].includes(payload?.status))
      throw new Error(typeof payload?.message==='string'
        ?payload.message:'Statistik belum tersedia.');
    if(choice!==$('stats-team').value||club.id!==statsClub()?.id
      ||sim.state.phase!=='ready')return;
    if(!Array.isArray(payload.players)||payload.page!==page
      ||payload.teamId!==Number(id)||!Number.isInteger(payload.availablePages))
      throw new TypeError('Respons statistik belum valid.');
    statsPage=page;
    statsAvailablePages=Math.min(3,payload.availablePages);
    renderStats(payload);
    $('stats-status').textContent='Musim '+payload.season+' · halaman '+page
      +' dari '+(statsAvailablePages||1)
      +(payload.limited?' · paket Free membatasi maksimal 3 halaman.':'')
      +(payload.status==='partial'?' · memakai cache lama.':'')
      +' Data performa bukan OVR FIFA.';
  }catch(error){
    const detail=typeof error?.message==='string'?error.message.slice(0,180):'';
    $('stats-status').textContent=error?.name==='TimeoutError'
      ?'Statistik tidak merespons. Skuad pertandingan tetap tersedia.'
      :/^(Statistik|Atur FOOTBALL_STATS_SEASON|Koneksi server API-Football|Database statistik|Daftar klub|Pilih klub)/.test(detail)
        ?detail
        :'Statistik belum tersedia atau server belum diaktifkan. Skuad tidak berubah.';
  }finally{
    statsLoading=false;show();
    void refreshApiQuota();
  }
};
const populateApiOptions=()=>{
  const available=realMatch?apiClubs:[apiOfflineHome,apiOfflineAway,...apiClubs];
  for(const side of ['home','away']){
    const select=$('api-'+side);
    const previous=select.value;
    select.replaceChildren();
    for(const club of available){
      const item=document.createElement('option');
      item.value=club.id;
      item.textContent=club.source?.provider==='api-football'
        ? club.name+(club.country?' · '+club.country:'')+' · API'
        : club.name+' · DEMO';
      select.append(item);
    }
    const fallback=side==='home'?apiClubs[0]?.id:apiClubs[1]?.id??(realMatch?'':apiOfflineAway.id);
    select.value=available.some(c=>c.id===previous)?previous:fallback;
  }
  renderClubProfiles();
  updateStatsTeamLabels();
  resetStats();
};
const refreshApiQuota=async()=>{
  if(quotaLoading)return;
  quotaLoading=true;
  $('api-quota-refresh').disabled=true;
  try{
    const status=await fetchApiUsageStatus({signal:AbortSignal.timeout(10000)});
    const panel=document.querySelector('.api-quota-box');
    panel.dataset.state=status.state;
    $('api-quota-status').textContent=status.headline+' '+status.detail;
    const progress=$('api-quota-progress');
    progress.hidden=!status.available;
    if(status.available){
      progress.max=status.limit;
      progress.value=status.used;
    }
  }catch{
    document.querySelector('.api-quota-box').dataset.state='unavailable';
    $('api-quota-status').textContent=
      'Pemeriksaan kuota belum berhasil. Data yang tersimpan tetap aman; status ini tidak menghabiskan kuota penyedia.';
    $('api-quota-progress').hidden=true;
  }finally{
    quotaLoading=false;
    $('api-quota-refresh').disabled=false;
  }
};
const loadApiClubs=async()=>{
  if(!sim||sim.state.phase!=='ready'||apiLoading)return;
  apiLoading=true;show();
  $('api-status').textContent='Memeriksa skuad klub melalui server. Kunci API tidak dikirim ke browser.';
  try {
    const signal=AbortSignal.timeout(22000);
    if(realMatch){
      // This inexpensive readiness request reports exact missing hosting
      // configuration WITHOUT touching API-Football quota. It is not proof
      // of upstream auth; the subsequent roster read still validates both.
      const readiness=await fetchElevenReadiness({signal});
      if(!readiness.canFetch){
        $('api-status').textContent=readiness.message;
        apiCatalog=null;apiClubs=[];realReady=false;
        populateApiOptions();resetMatch();
        return;
      }
      $('api-status').textContent=readiness.message+' Memeriksa skuad...';
    }
    const result=await fetchRosterSource(createDemoCatalog(),{signal});
    if(result.status!=='ready'&&result.status!=='partial'){
      throw new Error(result.message);
    }
    const clubs=apiFriendlyClubs(result.catalog);
    if(clubs.length<(realMatch?2:1))throw new Error(realMatch
      ?'Pertandingan nyata membutuhkan dua klub API dengan minimal 11 pemain termasuk penjaga gawang.'
      :'Belum ada klub API dengan minimal 11 pemain dan penjaga gawang.');
    // A fresh fetched catalog replaces the prior candidate atomically.
    // The 11v11 lab never edits career or the original 5v5 match save.
    apiCatalog=result.catalog;apiClubs=clubs;
    populateApiOptions();
    $('api-status').textContent=clubs.length+' klub nyata terverifikasi di katalog API.'
      +(result.status==='partial'?' Sebagian data masih menggunakan cache.':'')
      +' Penempatan posisi sesuai kelompok posisi sementara; OVR belum dinilai.';
    if((practiceEleven||realMatch)&&sim.state.phase==='ready')
      $('api-friendly').checked=true;
    if($('api-friendly').checked&&sim.state.phase==='ready')resetMatch();
  }catch(error){
    $('api-status').textContent=error?.name==='TimeoutError'
      ?'Sumber API tidak merespons. Periksa konfigurasi server.'
      :error?.message||'Sumber API belum tersedia. Periksa konfigurasi server.';
    if(realMatch&&sim.state.phase==='ready'){
      apiCatalog=null;apiClubs=[];realReady=false;
      populateApiOptions();resetMatch();
    }
  }finally{
    apiLoading=false;show();
    // Refresh quota readout only AFTER any real roster request has finished.
    // /api/roster-status performs no outbound API-Football call.
    void refreshApiQuota();
  }
};

const resetMatch=()=>{
  // Real 11v11 is the primary match mode; both teams must come from the
  // CURRENT validated API response. Demo teams are a labelled, locked
  // preview until there are two real clubs, never a fake "real" match.
  let bound=null,setup=null;
  let friendly=!realMatch&&$('api-friendly').checked&&apiCatalog&&apiClubs.length>0;
  fixtureProblem='';
  realReady=false;
  if(realMatch && apiCatalog && apiClubs.length>=2){
    try {
      setup=buildRealMatchSetup({
        catalog:apiCatalog,homeId:$('api-home').value,awayId:$('api-away').value,
        homeFormation:$('home-formation').value,
        awayFormation:$('away-formation').value,
      });
      realReady=true;
    }catch(error){
      $('api-status').textContent='Pertandingan nyata belum dapat dimulai: '+error.message;
    }
  }
  if(friendly){
    try {
      setup=buildApiFriendlySetup({
        catalog:apiCatalog,homeId:$('api-home').value,awayId:$('api-away').value,
        offlineHome:apiOfflineHome,offlineAway:apiOfflineAway,
        homeFormation:$('home-formation').value,
        awayFormation:$('away-formation').value,
      });
    }catch(error){
      $('api-status').textContent='Klub persahabatan belum valid: '+error.message;
      $('api-friendly').checked=false;friendly=false;
    }
  }
  if(!setup){
    if(!practiceEleven && !realMatch){
      try {bound=nextCareerMatch(league,career);}
      catch(error){fixtureProblem=error.message;}
    }
    setup=fullMatchSetup({
      home:bound?.home||clubFor('home'),away:bound?.away||clubFor('away'),
      homeFormation:$('home-formation').value,
      awayFormation:$('away-formation').value,
    });
  }
  fixtureBinding=(friendly||practiceEleven||realMatch)?null:bound;
  matchRecorded=false;
  sim=new FullMatchSimulation({setup,duration:540,
    localMultiplayer:$('two-player').checked});
  lastEventId=0;
  pressed.clear();edges.home={};edges.away={};
  syncTeamNames();
  refreshSubs();
  $('fixture-status').textContent=realMatch
    ?realReady
      ?'PERTANDINGAN NYATA · '+setup.teams.home.name+' vs '+setup.teams.away.name+
        ' · sumber API-Football; hasil tidak disimpan ke karier demo.'
      :'DATA NYATA BELUM SIAP · perlukan 2 klub nyata dari API-Football.'+
        ' Tim demo pada lapangan hanyalah pratinjau terkunci.'
    :practiceEleven
      ?'LATIHAN 11V11 · '+(friendly?'KLUB API':'TIM DEMO')+': '+
        setup.teams.home.name+' vs '+setup.teams.away.name+
        ' · tanpa mencatat hasil ke liga atau karier.'
      :friendly
        ?'PERSAHABATAN API: '+setup.teams.home.name+' vs '+setup.teams.away.name+
          ' · tidak memengaruhi hasil liga atau karier.'
      :fixtureProblem
        ?'CATATAN: '+fixtureProblem+' · hasil pertandingan tidak dapat dicatat.'
        :bound
          ?'RONDE '+bound.round+' · '+bound.home.name+' vs '+bound.away.name+
            ' · hanya hasil pertandingan ini yang dapat dicatat.'
          :'Musim selesai. Gunakan MUSIM BARU untuk melanjutkan karier.';
  table();
  show();
};
const syncTeamNames=()=>{
  $('home-name').textContent=sim.state.teams.home.name;
  $('away-name').textContent=sim.state.teams.away.name;
};
const formatMinute=value=>String(Math.min(90,Math.floor(value))).padStart(2,'0')+"'";
const homeBase=['#42d6ca','#1b7187'];
const awayBase=['#f3aa77','#a45849'];
const drawing={
  cx:canvas.width/2, cy:canvas.height/2,
  scale:Math.min((canvas.height-48)/FULL_FIELD.length,
    (canvas.width-200)/FULL_FIELD.width),
};
const at=({x,z})=>({
  x:drawing.cx+x*drawing.scale,
  y:drawing.cy-z*drawing.scale,
});
const boxRect=(x,z,w,l)=>{
  const a=at({x,z});
  ctx.strokeRect(a.x-w*drawing.scale/2,a.y-l*drawing.scale/2,
    w*drawing.scale,l*drawing.scale);
};
const lines=()=>{
  ctx.fillStyle='#101e26';ctx.fillRect(0,0,canvas.width,canvas.height);
  const yTop=at({x:0,z:FULL_FIELD.length/2}).y;
  const yBottom=at({x:0,z:-FULL_FIELD.length/2}).y;
  const xLeft=at({x:-FULL_FIELD.width/2,z:0}).x;
  const xRight=at({x:FULL_FIELD.width/2,z:0}).x;
  ctx.fillStyle='#234c42';ctx.fillRect(xLeft,yTop,xRight-xLeft,yBottom-yTop);
  ctx.fillStyle='#23584b';
  for(let i=0;i<10;i+=2)
    ctx.fillRect(xLeft,yTop+i*(yBottom-yTop)/10,xRight-xLeft,(yBottom-yTop)/10);
  ctx.strokeStyle='#e6f3e4ad';ctx.lineWidth=1.6;ctx.beginPath();
  ctx.rect(xLeft,yTop,xRight-xLeft,yBottom-yTop);
  ctx.moveTo(xLeft,drawing.cy);ctx.lineTo(xRight,drawing.cy);
  ctx.arc(drawing.cx,drawing.cy,9.15*drawing.scale,0,Math.PI*2);
  ctx.stroke();
  boxRect(0,FULL_FIELD.length/2-FULL_FIELD.penaltyDepth/2,FULL_FIELD.penaltyWidth,
    FULL_FIELD.penaltyDepth);
  boxRect(0,-FULL_FIELD.length/2+FULL_FIELD.penaltyDepth/2,FULL_FIELD.penaltyWidth,
    FULL_FIELD.penaltyDepth);
  boxRect(0,FULL_FIELD.length/2-FULL_FIELD.goalAreaDepth/2,FULL_FIELD.goalAreaWidth,
    FULL_FIELD.goalAreaDepth);
  boxRect(0,-FULL_FIELD.length/2+FULL_FIELD.goalAreaDepth/2,FULL_FIELD.goalAreaWidth,
    FULL_FIELD.goalAreaDepth);
  ctx.fillStyle='#f0f6ed';
  for(const z of [0,FULL_FIELD.length/2-11,-FULL_FIELD.length/2+11]){
    const p=at({x:0,z});ctx.beginPath();ctx.arc(p.x,p.y,2.5,0,Math.PI*2);ctx.fill();
  }
  ctx.fillStyle='#ddeee5d3';
  ctx.fillRect(drawing.cx-FULL_FIELD.goalWidth*drawing.scale/2,yTop-8,
    FULL_FIELD.goalWidth*drawing.scale,8);
  ctx.fillRect(drawing.cx-FULL_FIELD.goalWidth*drawing.scale/2,yBottom,
    FULL_FIELD.goalWidth*drawing.scale,8);
};
const badge=(p)=>{
  const point=at(p),home=p.team==='home';
  const color=home?homeBase[0]:awayBase[0];
  const controlled=sim.state.controlledId===p.id||sim.state.awayControlledId===p.id;
  if(controlled){
    ctx.strokeStyle='#f9eda5';ctx.lineWidth=3;ctx.beginPath();
    ctx.arc(point.x,point.y,13.5,0,Math.PI*2);ctx.stroke();
  }
  ctx.fillStyle=color;
  ctx.beginPath();
  ctx.arc(point.x,point.y,p.role==='keeper'?9.5:8.5,0,Math.PI*2);
  ctx.fill();
  ctx.strokeStyle=home?homeBase[1]:awayBase[1];ctx.lineWidth=2;ctx.stroke();
  ctx.fillStyle='#101b27';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='bold 9px Arial';
  const n=Number.isInteger(p.number)?p.number:(p.slot==='GK'?'GK':'');
  ctx.fillText(String(n),point.x,point.y+0.5);
  if(controlled) {
    ctx.fillStyle='#fafbdc';
    ctx.font='bold 10px Arial';
    ctx.fillText(p.name.slice(0,16),point.x,point.y-21);
  }
};
const renderCanvas=()=>{
  lines();
  for(const player of sim.activePlayers)badge(player);
  const ball=at(sim.state.ball);
  ctx.fillStyle='#fff';ctx.strokeStyle='#101b20';
  ctx.beginPath();ctx.arc(ball.x,ball.y,4.2,0,Math.PI*2);ctx.fill();ctx.stroke();
  // Explicit evidence of the 22 active 11v11 footballers.
  ctx.font='bold 13px Arial';ctx.textAlign='left';ctx.textBaseline='top';
  ctx.fillStyle='#bcd8c6';
  ctx.fillText('22 PEMAIN AKTIF · 11 VS 11',16,14);
  ctx.font='11px Arial';ctx.fillStyle='#9cc4bf';
  ctx.fillText('BIRU: HOME · ORANYE: AWAY',16,34);
};
const listSelect=(select,players)=>{
  const prior=select.value;
  select.replaceChildren();
  for(const player of players){
    const opt=document.createElement('option');
    opt.value=player.id;
    opt.textContent=player.name+' · '+(player.slot??player.position);
    select.append(opt);
  }
  if(players.some(p=>p.id===prior))select.value=prior;
};
const refreshSubs=()=>{
  const side=$('sub-team').value;
  listSelect($('sub-out'),sim._team(side));
  const off=sim._actor($('sub-out').value);
  // Only present bench players eligible for the selected starter's role.
  // Keep the simulation's referee/eligibility validation authoritative.
  const goalkeeper=off?.role==='keeper';
  listSelect($('sub-in'),sim.state.players.filter(p=>p.team===side&&p.bench
    &&((p.position==='GK'||p.positionGroup==='goalkeeper')===goalkeeper)));
  $('substitute').disabled=!['stoppage','halftime','ready'].includes(sim.state.phase)
    ||!$('sub-out').value||!$('sub-in').value;
};
const renderCareer=()=>{
  const manager=career.clubs.find(c=>c.id===career.managerClubId);
  const rival=career.clubs.find(c=>c.id!==career.managerClubId);
  const xp=manager.players.reduce((n,p)=>n+(p.developmentXP||0),0);
  $('career-status').textContent='MANAJER: '+manager.name+
    ' · KREDIT VIRTUAL: '+career.budgets[manager.id].toLocaleString('id-ID')+
    ' · TOTAL XP: '+xp;
  listSelect($('career-train-player'),manager.players.map(p=>({...p,slot:p.primaryPosition})));
  listSelect($('career-transfer-player'),rival.players.map(p=>({...p,slot:p.primaryPosition})));
  $('career-transfer').disabled=rival.players.length<=11
    ||career.budgets[manager.id]<250||!career.transferWindowOpen;
};
const saveManager=()=>{
  try {
    localStorage.setItem(careerKey,saveCareer(career));
    $('career-save-status').textContent='Karier dan jadwal disimpan pada browser ini.';
    return true;
  } catch {
    $('career-save-status').textContent='Penyimpanan browser tidak tersedia.';
    return false;
  }
};
const table=()=>{
  const root=$('table');
  root.replaceChildren();
  const add=(cells,heading=false)=>{
    const row=document.createElement('div');row.className='rank';
    for(let index=0;index<cells.length;index++){
      const cell=document.createElement('span');
      if(index)cell.className='numeric';
      cell.textContent=String(cells[index]);
      row.append(cell);
    }
    if(heading)row.setAttribute('role','row');
    root.append(row);
  };
  add(['KLUB','MAIN','SG','PTS'],true);
  for(const club of leagueTable(league))
    add([club.name,club.played,club.goalDifference,club.points]);
  $('record-result').disabled=sim?.state.phase!=='finished'
    ||!fixtureBinding||matchRecorded||Boolean(fixtureProblem);
  $('clear-season').disabled=Boolean(pendingLeagueFixtures(league).length
    ||careerFixtures(career).length);
};
const store=()=>{
  // Save BOTH result ledgers together under one canonical career key before
  // writing the optional old league-only backup. A backup failure cannot
  // desynchronise reloads or overwrite the authoritative career snapshot.
  if(!saveManager()){
    $('save-status').textContent='Karier belum disimpan. Data masih tersedia selama halaman terbuka.';
    return;
  }
  try {
    localStorage.setItem(saveKey,serializeCompetition(league));
    $('save-status').textContent='Liga dan karier disimpan secara lokal.';
  } catch {
    $('save-status').textContent='Karier tersimpan; backup liga lama tidak tersedia.';
  }
};
const show=()=>{
  if(!sim)return;
  const state=sim.state;
  $('score').textContent=state.score.home+' — '+state.score.away;
  $('clock').textContent=state.match.displayClock||formatMinute(state.minute);
  const ongoing=state.phase==='playing',idle=state.phase==='ready';
  $('start').disabled=!idle||(realMatch&&!realReady);
  $('continue').disabled=!['halftime','stoppage'].includes(state.phase);
  $('add-time').disabled=!['playing','stoppage'].includes(state.phase);
  $('home-formation').disabled=!idle;
  $('away-formation').disabled=!idle;
  $('two-player').disabled=!idle;
  $('api-load').disabled=!idle||apiLoading;
  $('api-friendly').disabled=realMatch||!idle||!apiClubs.length;
  $('api-home').disabled=!idle||(!realMatch&&!$('api-friendly').checked);
  $('api-away').disabled=!idle||(!realMatch&&!$('api-friendly').checked);
  $('stats-team').disabled=!idle||statsLoading||!apiClubs.length;
  $('stats-load').disabled=!idle||statsLoading||!statsClub();
  $('stats-next').disabled=!idle||statsLoading||!statsClub()
    ||statsPage>=statsAvailablePages;
  $('real-match-gate').hidden=!realMatch||realReady;
  $('record-result').disabled=practiceEleven||state.phase!=='finished'
    ||!fixtureBinding||matchRecorded||Boolean(fixtureProblem);
  const candidate=state.phase==='stoppage'?state.refereeReviewCandidate:null;
  const review=$('referee-review');
  review.hidden=!candidate;
  if(candidate){
    const categories={
      'goal':'gol','penalty':'penalti','direct-red':'kartu merah',
      'second-caution':'kartu kuning kedua','corner':'tendangan sudut',
    };
    const label=categories[candidate.incident]||'keputusan wasit';
    review.textContent='BUKTI POSISI TERSIMPAN · '+label.toUpperCase()
      +' · '+(candidate.evidence?.players.length??0)
      +' pemain terekam · simulasi replay, BUKAN keputusan VAR otomatis.';
  }
  if(state.lastEvent.id!==lastEventId){
    lastEventId=state.lastEvent.id;
    $('event').textContent=state.lastEvent.text+' · '+state.phase.toUpperCase();
    refreshSubs();
  }
  if(!visual3dActive)renderCanvas();
};
async function enable3D(){
  if(visual3dLoading)return;
  visual3dLoading=true;
  $('view-3d').disabled=true;
  try {
    canvas3d.hidden=false;canvas.hidden=true;
    if(!visual3d){
      const {createFullMatch3DRenderer}=await import('./full-match-3d-renderer.js');
      const lowPower=window.matchMedia?.('(pointer: coarse)').matches;
      visual3d=createFullMatch3DRenderer(canvas3d,{
        quality:lowPower?'low':'medium',pixelRatio:lowPower?1:1.5,
        cameraMode:$('camera-3d').value,
      });
    }
    visual3dActive=true;
    $('view-3d').setAttribute('aria-pressed','true');
    $('view-2d').setAttribute('aria-pressed','false');
    $('view-status').textContent='WebGL aktif · 11 pemain per tim · model prosedural, bukan scan wajah.';
    visual3d.update(sim.state,0);
  }catch(error){
    visual3dActive=false;canvas3d.hidden=true;canvas.hidden=false;
    visual3d?.dispose();visual3d=null;
    $('view-3d').setAttribute('aria-pressed','false');
    $('view-2d').setAttribute('aria-pressed','true');
    $('view-status').textContent='WebGL tidak tersedia; permainan tetap menggunakan tampilan 2D.';
    renderCanvas();
  }finally{
    visual3dLoading=false;
    $('view-3d').disabled=false;
  }
}
function enable2D(){
  visual3dActive=false;canvas3d.hidden=true;canvas.hidden=false;
  $('view-3d').setAttribute('aria-pressed','false');
  $('view-2d').setAttribute('aria-pressed','true');
  $('view-status').textContent='Tampilan taktis 2D aktif.';
  renderCanvas();
}
$('view-3d').addEventListener('click',()=>{void enable3D();});
$('view-2d').addEventListener('click',enable2D);
$('camera-3d').addEventListener('change',()=>visual3d?.setCamera($('camera-3d').value));
canvas3d.addEventListener('webglcontextlost',event=>{
  event.preventDefault();visual3dActive=false;visual3d=null;
  canvas3d.hidden=true;canvas.hidden=false;
  $('view-3d').setAttribute('aria-pressed','false');
  $('view-2d').setAttribute('aria-pressed','true');
  $('view-status').textContent='Konteks GPU terputus; tampilan 2D tersedia.';
});
window.addEventListener('pagehide',()=>visual3d?.dispose(),{once:true});
$('start').addEventListener('click',()=>{if(realMatch&&!realReady)return;sim.start();show()});
$('continue').addEventListener('click',()=>{sim.continuePlay();show()});
$('add-time').addEventListener('click',()=>{
  const half=sim.state.period===1?'first':'second';
  // One visual football minute in the 90-minute match display, scaled to
  // the configured playable match duration; announcement is monotonic.
  const oneMinute=sim.duration/90;
  const next=sim.state.match.addedTime[half]+oneMinute;
  if(sim.announceAddedTime(next))show();
});
$('reset').addEventListener('click',resetMatch);
$('home-formation').addEventListener('change',resetMatch);
$('away-formation').addEventListener('change',resetMatch);
$('two-player').addEventListener('change',resetMatch);
$('api-load').addEventListener('click',loadApiClubs);
$('api-quota-refresh').addEventListener('click',refreshApiQuota);
$('api-friendly').addEventListener('change',resetMatch);
$('api-home').addEventListener('change',()=>{
  renderClubProfiles();updateStatsTeamLabels();resetStats();resetMatch();
});
$('api-away').addEventListener('change',()=>{
  renderClubProfiles();updateStatsTeamLabels();resetStats();resetMatch();
});
$('stats-team').addEventListener('change',()=>{resetStats();show();});
$('stats-load').addEventListener('click',()=>fetchStatsPage(1));
$('stats-next').addEventListener('click',()=>fetchStatsPage(statsPage+1));
$('sub-team').addEventListener('change',refreshSubs);
$('sub-out').addEventListener('change',refreshSubs);
$('substitute').addEventListener('click',()=>{
  const result=sim.substitute($('sub-team').value,$('sub-out').value,$('sub-in').value);
  if(!result.allowed)$('event').textContent='Ganti pemain gagal: '+result.reason;
  else $('event').textContent='Pergantian berhasil.';
  refreshSubs();show();
});
$('record-result').addEventListener('click',()=>{
  if(matchRecorded||!fixtureBinding||sim.state.phase!=='finished')return;
  try {
    // Make both changes before assigning either state so failures are atomic.
    const played=recordPlayedCareerMatch(league,career,{
      fixtureId:fixtureBinding.id,
      homeClubId:sim.state.teams.home.id,
      awayClubId:sim.state.teams.away.id,
      score:sim.state.score,
    });
    league=played.league;career=played.career;matchRecorded=true;
    $('fixture-status').textContent='Hasil ronde '+fixtureBinding.round+
      ' dicatat sekali. Tekan ULANG untuk memuat pertandingan berikutnya.';
    store();renderCareer();table();
  } catch(error){
    $('save-status').textContent='Hasil tidak disimpan: '+error.message;
  }
});
$('clear-season').addEventListener('click',()=>{
  try {
    const following=finishCareerSeason(league,career);
    league=following.league;career=following.career;
    store();renderCareer();resetMatch();
  } catch(error){
    $('save-status').textContent='Musim tidak diubah: '+error.message;
  }
});
$('career-train').addEventListener('click',()=>{
  try {
    career=trainCareerPlayer(career,$('career-train-player').value,{sessions:1});
    saveManager();renderCareer();
  }catch(error){$('career-save-status').textContent=error.message;}
});
$('career-transfer').addEventListener('click',()=>{
  try {
    const playerId=$('career-transfer-player').value;
    const rival=career.clubs.find(c=>c.id!==career.managerClubId);
    career=careerTransfer(career,{playerId,fromClubId:rival.id,
      toClubId:career.managerClubId,fee:250});
    saveManager();renderCareer();
    if(sim.state.phase==='ready')resetMatch();
  }catch(error){$('career-save-status').textContent=error.message;}
});
window.addEventListener('keydown',event=>{
  if(event.target instanceof HTMLElement&&['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName))
    return;
  if(watched.has(event.code))event.preventDefault();
  if(event.code==='Enter'&&!event.repeat){
    // Keyboard kickoff must honor exactly the same real-data gate as the
    // disabled start button. A preview with fictional teams is never real.
    if(sim.state.phase==='ready'){
      if(!realMatch||realReady)sim.start();
    } else sim.continuePlay();
  }
  if(!event.repeat&&actions[event.code]){
    const [side,key]=actions[event.code];
    edges[side][key]=true;
  }
  pressed.add(event.code);
});
window.addEventListener('keyup',event=>pressed.delete(event.code));
window.addEventListener('blur',()=>{
  pressed.clear();edges.home={};edges.away={};
});
const tick=now=>{
  const dt=Math.min(.06,Math.max(0,(now-prior)/1000));
  prior=now;
  if(sim?.state.phase==='playing')sim.step(dt,selectionInput());
  else {edges.home={};edges.away={};}
  show();
  if(visual3dActive&&visual3d)visual3d.update(sim.state,dt);
  requestAnimationFrame(tick);
};
if(realMatch){
  $('lab-brand-mode').textContent='MATCHDAY · 11V11';
  $('lab-heading').textContent='PERTANDINGAN 11V11 · KLUB NYATA';
  $('lab-practice-hint').hidden=false;
  $('lab-practice-hint').textContent='MODE UTAMA 11V11: kedua tim dan pemain berasal dari API-Football yang lolos validasi. Perlu dua klub nyata. Pilih tampilan 3D eksperimental atau 2D; OVR/wajah belum diverifikasi. Mode demo tersedia terpisah.';
  $('lab-competition').hidden=true;
  $('api-friendly-row').hidden=true;
  $('api-load').textContent='MUAT DATA KLUB NYATA';
  $('start').textContent='MULAI PERTANDINGAN 11V11';
}
if(practiceEleven){
  $('lab-heading').textContent='LATIHAN 11V11';
  $('lab-practice-hint').hidden=false;
  $('lab-competition').hidden=true;
  $('start').textContent='MULAI LATIHAN 11V11';
}
window.__E11_DIAG__=Object.freeze({
  snapshot:()=>sim?.snapshot(),
  roster:()=>({active:sim?.activePlayers.length,bench:sim?.state.players.filter(p=>p.bench).length}),
  competition:()=>structuredClone(league),
  career:()=>structuredClone(career),
  fixture:()=>structuredClone(fixtureBinding),
  realReady:()=>realReady,
  realMatch:()=>realMatch,
  visual:()=>({webgl:visual3dActive,actors:visual3d?.actorCount??0,mode:visual3d?.camera??null}),
});
resetMatch();
table();
renderCareer();
requestAnimationFrame(tick);
if(realMatch)void enable3D();
if(practiceEleven||realMatch)void loadApiClubs();
