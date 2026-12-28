/** Server-only durable JSON store and controlled periodic roster refresh. */
import {readFile, writeFile, rename, mkdir, unlink} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';

export function fileRosterStore(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw Error('Persistent file path required');
  let queued = Promise.resolve();
  return {
    async read() {
      await queued;
      try {return JSON.parse(await readFile(filePath, 'utf8'));}
      catch (error) {if (error?.code === 'ENOENT') return null; throw error;}
    },
    async write(value) {
      const op = queued.then(async () => {
        await mkdir(dirname(filePath), {recursive: true});
        const tmp = `${filePath}.${randomUUID()}.tmp`;
        try {await writeFile(tmp, JSON.stringify(value), {encoding:'utf8',mode:0o600,flag:'wx'});await rename(tmp,filePath);}
        finally {await unlink(tmp).catch(error=>{if(error?.code!=='ENOENT')throw error;});}
      });
      queued = op.catch(()=>{});
      return op;
    },
  };
}

/** One scheduled worker per deployment. Multi-process deployments require distributed leader lock. */
export function startRosterSchedule({synchronizer, teamIds, intervalMs=7*86400_000, onResult=()=>{}, onError=()=>{}, immediate=true}) {
  if (!synchronizer?.refresh || !Array.isArray(teamIds) || !teamIds.length || !Number.isSafeInteger(intervalMs) || intervalMs<1000) throw Error('Invalid roster schedule');
  let closed=false, running=false;
  const tick=async()=>{
    if(closed||running)return;
    running=true;
    try {const result=await synchronizer.refresh(teamIds,{force:true});await onResult(result);}
    catch(error){await onError(error);}
    finally{running=false;}
  };
  const interval=setInterval(()=>{void tick();},intervalMs);
  interval.unref?.();
  if(immediate)void tick();
  return {tick,stop(){closed=true;clearInterval(interval);}};
}
