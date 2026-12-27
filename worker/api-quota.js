/**
 * API-Football Free: 100 calls/day, 10 calls/minute.
 * Hyperfootball deliberately caps its OWN Worker at 80/day and 8/minute,
 * keeping 20/day and 2/minute in reserve for other API users/tools.
 *
 * Atomic SQLite/D1 updates are shared by Worker instances. Every attempt
 * (including 429 and failed responses) counts against the local budget;
 * rendering or reading cached squads does not. The same roster_cache table
 * is used, so a new D1 migration is not required.
 *
 * This local ledger cannot account for calls made directly from the user's
 * API-Football dashboard or other services using the same provider key.
 */
export const FREE_PLAN_DAY_LIMIT = 100;
export const APP_DAY_LIMIT = 80;
export const APP_MINUTE_LIMIT = 8;
export const PROVIDER_DAY_RESERVE = 20;
const MINUTE_MS=60_000;
const DAY_MS=86_400_000;

function keys(now) {
  if(!Number.isFinite(now)||now<0)throw new TypeError('Invalid quota clock');
  const minute=Math.floor(now/MINUTE_MS)*MINUTE_MS;
  const day=Math.floor(now/DAY_MS)*DAY_MS;
  return {
    minute:'quota:api-football:minute:'+new Date(minute).toISOString().slice(0,16),
    day:'quota:api-football:day:'+new Date(day).toISOString().slice(0,10),
    nextMinute:minute+MINUTE_MS,nextDay:day+DAY_MS,
  };
}
const count=row=>Number.isSafeInteger(row?.fetched_at)&&row.fetched_at>=0?row.fetched_at:0;
const read=(db,key)=>db.prepare(
  'SELECT fetched_at, retry_after FROM roster_cache WHERE cache_key = ?',
).bind(key).first();

export async function getProviderQuotaStatus(db,now=Date.now()) {
  const slots=keys(now);
  const [daily,minute]=await Promise.all([
    read(db,slots.day),read(db,slots.minute),
  ]);
  const workerRequestsToday=count(daily),workerRequestsThisMinute=count(minute);
  return {
    workerRequestsToday,workerRequestsThisMinute,
    workerDailyLimit:APP_DAY_LIMIT,workerMinuteLimit:APP_MINUTE_LIMIT,
    workerRemainingToday:Math.max(0,APP_DAY_LIMIT-workerRequestsToday),
    workerRemainingThisMinute:Math.max(0,APP_MINUTE_LIMIT-workerRequestsThisMinute),
    providerNearLimit:Boolean(daily?.retry_after>now),
    nextDailyResetAt:new Date(slots.nextDay).toISOString(),
    // The provider's actual remaining quota is NOT known from local D1 alone.
    source:'worker-local-reservations',
  };
}

/**
 * Reserve the right to make exactly ONE external HTTP attempt.
 * UPDATE's predicate is evaluated atomically by D1/SQLite even when
 * concurrent visitors trigger different expired team caches.
 */
export async function reserveProviderRequest(db,now=Date.now()) {
  const slots=keys(now);
  const init=async(key,expires)=>db.prepare(
    'INSERT OR IGNORE INTO roster_cache (cache_key, fetched_at, expires_at) VALUES (?, 0, ?)',
  ).bind(key,expires).run();
  await Promise.all([init(slots.minute,slots.nextMinute),init(slots.day,slots.nextDay)]);
  // Fast reject: a closed daily budget must not use up a minute slot when
  // no upstream request will be made. Atomic UPDATE predicates below remain
  // authoritative if several Worker isolates arrive at once.
  const dayState=await read(db,slots.day);
  if(count(dayState)>=APP_DAY_LIMIT||Number(dayState?.retry_after)>now)
    return {allowed:false,reason:'daily-budget'};
  const claim=async(key,limit)=>db.prepare(
    'UPDATE roster_cache SET fetched_at = fetched_at + 1 '+
    'WHERE cache_key = ? AND fetched_at < ? AND retry_after <= ?',
  ).bind(key,limit,now).run();
  const minute=await claim(slots.minute,APP_MINUTE_LIMIT);
  if(!minute.meta?.changes)return {allowed:false,reason:'minute-budget'};
  const daily=await claim(slots.day,APP_DAY_LIMIT);
  if(!daily.meta?.changes) {
    // The daily claim did not authorize an upstream attempt. Release just
    // this reservation so denied requests never inflate per-minute usage.
    await db.prepare(
      'UPDATE roster_cache SET fetched_at = fetched_at - 1 '+
      'WHERE cache_key = ? AND fetched_at > 0',
    ).bind(slots.minute).run();
    return {allowed:false,reason:'daily-budget'};
  }
  return {allowed:true,reason:'reserved'};
}

/**
 * Provider responses report the real remaining-day counter; do not continue
 * consuming it when only the user's 20-call safety reserve remains.
 * Store only the pause deadline, never the API credential or raw response.
 */
export async function observeProviderRemaining(db,now,rawRemaining) {
  if(rawRemaining==null||!/^\d+$/.test(String(rawRemaining)))return false;
  const remaining=Number(rawRemaining);
  if(!Number.isSafeInteger(remaining)||remaining>PROVIDER_DAY_RESERVE)return false;
  const slots=keys(now);
  await db.prepare(
    'UPDATE roster_cache SET retry_after = ? WHERE cache_key = ? AND retry_after < ?',
  ).bind(slots.nextDay,slots.day,slots.nextDay).run();
  return true;
}
