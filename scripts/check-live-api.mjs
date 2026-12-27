import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createDemoCatalog} from '../src/roster.js';
import {fetchRosterSource,readBoundedSourceBody} from '../src/roster-source-client.js';
import {evaluateElevenReadiness} from '../src/eleven-live-readiness.js';
import {apiFriendlyClubs} from '../src/full-match-api-bridge.js';

/**
 * Safe deployed-Site verification. This tests THE SITE's public endpoints,
 * never queries API-Football directly and never takes or prints an API key.
 * A cached provider roster proves end-to-end data availability, NOT that the
 * provider would authenticate again right now.
 */
export async function verifyLiveApiSite({
  siteUrl, expectedRevision=null, fetcher=fetch,
}={}) {
  let origin;
  try {
    const url=new URL(siteUrl);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash
      ||!url.hostname)throw new Error('invalid-site-url');
    origin=url.origin;
  } catch {
    throw new TypeError('Gunakan alamat situs HTTPS publik tanpa key atau parameter URL.');
  }
  if(expectedRevision!=null
    && !(typeof expectedRevision==='string'
      && /^[0-9a-f]{7,40}$/i.test(expectedRevision)))
    throw new TypeError('Revisi yang diharapkan harus commit SHA heksadesimal.');
  const get=async(path,{allow503=false}={})=>{
    const response=await fetcher(origin+path,{
      method:'GET',headers:{Accept:'application/json'},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(22000),
    });
    if(!response.ok&&!(allow503&&response.status===503))
      throw new Error(path+' mengembalikan HTTP '+response.status);
    const text=await readBoundedSourceBody(response);
    try {return JSON.parse(text);}
    catch {throw new TypeError(path+' tidak mengembalikan JSON valid.');}
  };
  const version=await get('/api/version');
  if(typeof version?.revision!=='string'
    || !/^(?:unknown|[0-9a-f]{7,40})$/.test(version.revision))
    throw new TypeError('Revisi deployment tidak valid.');
  if(expectedRevision && !version.revision.startsWith(expectedRevision.toLowerCase()))
    throw new Error('Revisi situs tidak sesuai commit yang diharapkan.');
  const readiness=await get('/api/roster-status',{allow503:true});
  const gate=evaluateElevenReadiness(readiness);
  if(!gate.canFetch)
    throw new Error('Konfigurasi server data belum siap: '+gate.message);
  const roster=await fetchRosterSource(createDemoCatalog(),{
    fetcher:(path,options)=>fetcher(origin+path,options),
    signal:AbortSignal.timeout(22000),
  });
  if(!['ready','partial'].includes(roster.status)||roster.importedClubs<1)
    throw new Error('Situs belum menyediakan skuad API valid.');
  const eligible=apiFriendlyClubs(roster.catalog);
  if(eligible.length<2)
    throw new Error('Pertandingan 11v11 membutuhkan dua klub API berbeda dengan minimal 11 pemain dan penjaga gawang.');
  return Object.freeze({
    deployRevision:version.revision,
    siteResponding:true,rosterReadable:true,
    // No direct auth attempt is made, and a fresh cache does not prove one.
    providerCurrentAuthVerified:false,
    rosterStatus:roster.status,
    elevenMatchReady:true,
    eligibleElevenClubs:eligible.length,
    clubsConfigured:readiness.clubsConfigured,
    importedClubs:roster.importedClubs,
    staleClubs:roster.staleClubs,
    lastFetchedAt:roster.retrievedAt,
    oldestRetrievedAt:roster.oldestRetrievedAt,
  });
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const data=await verifyLiveApiSite({
      siteUrl:process.env.HYPERFOOTBALL_SITE_URL??process.argv[2],
      expectedRevision:process.env.HYPERFOOTBALL_EXPECT_REVISION??null,
    });
    console.log(JSON.stringify(data,null,2));
  } catch(error) {
    console.error('Pemeriksaan API Site gagal:',error?.message??'Unknown error');
    process.exitCode=1;
  }
}
