import { randomUUID } from 'node:crypto';
import { digest } from './store.js';

// Adapter prepares only allowlisted observations. Engine snapshots never enter the DB.
export function createCoordinator({ engine, adapter, store, onState=()=>{} }) {
  let tail=Promise.resolve(), pending=null, fatal=false;
  const deferred=[];
  const status=()=>({paused:Boolean(pending)||fatal,restartRequired:fatal});
  const serial=fn=>{const task=tail.then(fn);tail=task.catch(()=>{});return task;};
  async function save() {
    try {
      await store.commit(pending.batch);
      if(pending.failedAt && adapter.recover) {
        // Recovery is its own durable operation. Never edit a possibly committed batch.
        pending.recovery ||= adapter.recover(pending);
        await store.commit(pending.recovery.batch);
      }
    } catch(error) {
      pending.failedAt ||= new Date().toISOString();
      if(error.code==='TRACKING_LEASE_LOST') fatal=true;
      onState();
      return {error:'Игра на паузе: не удалось сохранить действие.',code:'TRACKING_PAUSED'};
    }
    const completed=pending;pending=null;
    const restored=completed.recovery||completed;
    engine.restore(restored.after);adapter.accept(restored.projection);
    // Application callbacks are outside the storage error handler: a callback
    // failure cannot turn an already committed operation into a failed write.
    try { await completed.onCommit?.(completed.result); }
    finally {onState();for(const fn of deferred.splice(0)) queueMicrotask(fn);}
    return completed.result;
  }
  return {
    status,
    retry:()=>serial(async()=>{
      if(fatal)return {error:'Перезапустите сервер: потеряна блокировка.'};
      if(pending)return save();
      return {ok:true};
    }),
    execute(command, mutate, onCommit, authorize) {
      return serial(async()=>{
        if(status().paused) return {error:'Игра на паузе. Дождитесь сохранения.',code:'TRACKING_PAUSED'};
        const id=command.id||randomUUID();
        const fingerprint=digest({type:command.type,actor:command.actor??null,payload:command.payload??{},context:command.context??null});
        let repeated;
        try {
          const denied=await authorize?.();if(denied)return denied;
          repeated=await store.operation(id,fingerprint);
        }catch(error){
          if(error.code==='COMMAND_CONFLICT')throw error;
          if(error.code==='TRACKING_LEASE_LOST')fatal=true;
          // No choice was evaluated. Preserve the pause itself and let the client
          // retry its original command after storage and the decision timer resume.
          const after=engine.snapshot(),at=new Date().toISOString(),pauseId=randomUUID();
          const projection=adapter.prepare({before:after,after,command:{id:pauseId,type:'storage_unavailable',at},result:{ok:true}});
          pending={after,projection,failedAt:at,result:{ok:true},batch:{...projection.batch,id:pauseId,digest:digest({pauseId,at}),result:{ok:true}}};
          onState();
          return {error:'Игра на паузе: хранилище недоступно.',code:'TRACKING_PAUSED'};
        }
        if(repeated) return repeated;
        const before=engine.snapshot();
        let result,after,projection;
        try {
          result=mutate()??{ok:true};
          if(result?.then) throw new Error('Engine mutations must be synchronous');
          after=engine.snapshot();
          projection=adapter.prepare({before,after,command:{...command,id,at:command.at||new Date().toISOString()},result});
        } finally {engine.restore(before);}
        pending={after,result,onCommit,projection,batch:{...projection.batch,id,digest:fingerprint,result:result?.error?{error:result.error}:{ok:true}}};
        return save();
      });
    },
    defer(fn){if(status().paused) deferred.push(fn);else fn();},
    idle:()=>tail,
  };
}
