import React, { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import ParticipantGate from './src/onboarding/ParticipantGate.jsx';
import TeacherWorkspace from './src/teacher/TeacherWorkspace.jsx';
import TabletIdentity from './src/onboarding/TabletIdentity.jsx';
import { attachTabletReload } from './src/onboarding/tabletReload.js';
import { teacherRequest } from './src/teacher/api.js';
export { ParticipantGate, TeacherWorkspace };

export function PlayerGate({socket,children}) {
  const [confirmed,setConfirmed]=useState(false);
  useEffect(()=>attachTabletReload(io('/tablets',{autoConnect:false})),[]);
  return <><TabletIdentity confirmed={confirmed}/><ParticipantGate socket={socket} onConfirmedChange={setConfirmed}>{children}</ParticipantGate></>;
}
export function TeacherGate({socket,children,playerScreenCount}) {
  const [authenticated,setAuthenticated]=useState(null),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const unauthorized=useCallback(()=>{socket.disconnect();setAuthenticated(false);},[socket]);
  useEffect(()=>{teacherRequest('/session').then(s=>setAuthenticated(s.authenticated)).catch(e=>{setError(e.message);setAuthenticated(false);});},[]);
  useEffect(()=>{
    if(!authenticated)return;
    const join=()=>socket.emit('join_as_teacher');socket.on('connect',join);socket.on('teacher_auth_error',unauthorized);socket.connect();
    return ()=>{socket.off('connect',join);socket.off('teacher_auth_error',unauthorized);socket.disconnect();};
  },[authenticated,socket,unauthorized]);
  async function login(e){e.preventDefault();setBusy(true);setError('');try{await teacherRequest('/login',{method:'POST',body:{password}});setPassword('');socket.disconnect();setAuthenticated(true);}catch(e){setError(e.message);}finally{setBusy(false);}}
  if(authenticated===null)return <main className="onboarding"><p>Проверяем вход…</p></main>;
  if(!authenticated)return <main className="onboarding"><section className="onboarding-card"><h1>Вход ведущего</h1><form onSubmit={login}>
    <label htmlFor="teacher-password">Пароль</label><input id="teacher-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
    <button className="onboarding-primary" disabled={busy}>{busy?'Подождите…':'Открыть панель'}</button>{error&&<p role="alert">{error}</p>}
  </form></section></main>;
  return <TeacherWorkspace onUnauthorized={unauthorized} onLogout={unauthorized} playerScreenCount={playerScreenCount}>{children}</TeacherWorkspace>;
}
export function TrackingNotice({state,socket,teacher=false}) {
  if(!state?.tracking?.paused)return null;
  return <div role="alert" style={{position:'fixed',inset:0,zIndex:20000,background:teacher?'#f3f7f5f5':'#07111fe8',display:'grid',placeContent:'center',padding:32,color:teacher?'#203b33':'#fff',textAlign:'center'}}>
    <h2>Игра на паузе</h2><p>{teacher?'Не удалось сохранить действие.':'Ведущий скоро продолжит.'}</p>
    {teacher&&(state.tracking.restartRequired?<p>Потеряна блокировка хранилища. Перезапустите сервер.</p>:<button onClick={()=>socket.emit('teacher_retry_tracking')}>Повторить сохранение</button>)}
  </div>;
}

export function installGameCommands(socket,{teacher=false,
  actionEvents=['offer_price','accept_offer','reject_offer','market_post_offer','market_accept_offer','market_pulse_submit','product_pulse_submit'],
  teacherEvents=null}={}) {
  const emit=socket.emit.bind(socket);
  let context=null,opened=performance.now(),first=null,changes=0,hidden=false,ready=false,blocked=false,displayed=false,frame=null;
  const randomId=()=>{const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
  const documentId=randomId();
  const pending=new Map();
  const transmit=item=>{if(ready&&socket.connected&&(!blocked||teacher))emit(item.event,item.body,ack=>{if(!ack?.retry)pending.delete(item.body._commandId);});};
  const stateChanged=state=>{
    blocked=state.tracking?.paused||state.isPaused;
    const next=state.tracking?.context??null;
    if(JSON.stringify(next)!==JSON.stringify(context)){
      context=next;opened=performance.now();first=null;changes=0;hidden=false;displayed=false;
      cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{opened=performance.now();displayed=true;});
    }
    ready=true;
  };
  socket.on('state',stateChanged);
  const disconnected=()=>{ready=false;};socket.on('disconnect',disconnected);
  const input=()=>{if(first===null)first=performance.now()-opened;changes++;};
  const visibility=()=>{if(document.hidden)hidden=true;};
  document.addEventListener('input',input);document.addEventListener('visibilitychange',visibility);
  const actions=new Set(actionEvents);
  const isTeacherCommand=event=>teacher&&(teacherEvents?teacherEvents.includes(event):event.startsWith('teacher_')&&!['teacher_retry_tracking','teacher_ai_insights'].includes(event));
  socket.emit=(event,payload={},...rest)=>{
    if(!actions.has(event)&&!isTeacherCommand(event))return emit(event,payload,...rest);
    // Avoid rapid duplicate taps. Retries reuse the original command ID and context.
    if(pending.size>=32||[...pending.values()].some(p=>p.event===event))return socket;
    const body={...payload,_commandId:randomId(),_context:context};
    if(actions.has(event))body.telemetry={document_id:documentId,client_response_ms:displayed?performance.now()-opened:null,client_first_action_ms:first,input_change_count:changes,page_hidden:hidden};
    const item={event,body};pending.set(body._commandId,item);transmit(item);return socket;
  };
  const retry=setInterval(()=>{if(socket.connected)for(const item of pending.values())transmit(item);},3000);
  return ()=>{clearInterval(retry);cancelAnimationFrame(frame);socket.emit=emit;socket.off('state',stateChanged);socket.off('disconnect',disconnected);document.removeEventListener('input',input);document.removeEventListener('visibilitychange',visibility);};
}
