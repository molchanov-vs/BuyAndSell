import { randomUUID } from 'node:crypto';
import { createCoordinator, getSessionToken, getTeacherToken } from '@decisionlab/platform';
import { createBuyAndSellGame, PHASES } from './engine.js';
import { createAiPartner } from './aiPartner.js';
import { createBuyAndSellBotController } from './bots.js';
import { createBuyAndSellTracking } from './tracking.js';
import { generateAiInsights } from '../../platform/aiInsights.js';
import { moderateMarketPulseText } from '../../platform/marketPulseModeration.js';

const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
export function attachBuyAndSellGame(io, platform, partnerOptions, insightOptions) {
  const engine=createBuyAndSellGame();
  const adapter=createBuyAndSellTracking({buildId:platform.buildId});
  const students=new Map(), teachers=new Set(), dashboards=new Set();
  // PlayerGate connects here even before sign-in. A tab is not a player or a registered device.
  const screens=io.of('/tablets');
  function publishTeachers() {
    if(closed)return;
    for(const id of teachers)io.to(id).emit('state',stateFor('teacher'));
  }
  screens.on('connection',socket=>{
    publishTeachers();
    socket.once('disconnect',publishTeachers);
  });
  let recording=null,bots,closed=false;
  // Only the most recent completed round is relevant. The two experiment
  // filters have separate results, neither of which belongs in public state.
  const briefs=new Map();
  let resolvedRoundId=null, automaticRoundId=null;
  const filterFor=state=>state.scenario.division ? state.includeIntroBots : null;
  const game=new Proxy(engine,{get(target,key){
    const fn=target[key];if(typeof fn!=='function') return fn;
    if(String(key).startsWith('public')||['snapshot','restore','logContext'].includes(key)) return fn;
    return (...args)=>{const result=fn(...args);recording?.push({method:key,args,result:structuredClone(result)});return result;};
  }});
  const coordinator=createCoordinator({engine,adapter,store:platform.tracking,onState:publish});
  function stateFor(kind,actor) {
    const state=kind==='teacher'?{...game.publicStateForTeacher(),bots:bots?.publicState(),playerScreenCount:screens.sockets.size}:kind==='dashboard'?game.publicStateForDashboard():game.publicStateForPlayer(actor);
    if(kind==='teacher') {
      const brief=briefs.get(filterFor(state));
      state.aiInsights=brief?.result ?? null;
      state.aiLoading=Boolean(brief?.loading);
    }
    return {...state,tracking:{...coordinator.status(),context:adapter.context(actor)}};
  }
  function publish() {
    if(closed)return;
    if(coordinator.status().paused)aiPartner.cancel();
    else {
      syncBriefs();
      bots?.handleStateChanged();
    }
    publishTeachers();
    for(const id of dashboards)io.to(id).emit('state',stateFor('dashboard'));
    for(const [id,actor] of students)io.to(id).emit('state',stateFor('player',actor));
  }
  // The coordinator publishes after the final result has been committed.
  // Reference equality is unreliable because every command restores a clone.
  function syncBriefs() {
    const {phase}=engine.logContext();
    if(phase===PHASES.LOBBY) {
      briefs.clear();
      resolvedRoundId=automaticRoundId=null;
      return;
    }
    if(phase!==PHASES.RESULT && phase!==PHASES.GAME_OVER) return;
    const {round_id:roundId}=adapter.context();
    if(roundId!==resolvedRoundId) {
      briefs.clear();
      resolvedRoundId=roundId;
    }
    if(phase===PHASES.GAME_OVER && roundId && automaticRoundId!==roundId) {
      automaticRoundId=roundId;
      void requestInsights(true);
    }
  }

  async function requestInsights(automatic) {
    const state=game.publicStateForTeacher();
    const round=state.history.at(-1);
    if(!round) return;
    const filter=filterFor(state);
    const previous=briefs.get(filter);
    if(previous?.loading) return;
    const brief={loading:true,result:previous?.result};
    briefs.set(filter,brief);
    if(!automatic) publishTeachers();
    for(const id of teachers) io.to(id).emit('ai_insights_loading',{automatic});
    try {
      const result=await generateAiInsights(state,insightOptions);
      brief.result={...result,automatic,roundNumber:round.roundNumber,historyCount:state.history.length};
    } catch {
      brief.result={headline:'Не удалось подготовить анализ. Повторите запрос.',status:'fallback',automatic};
    }
    brief.loading=false;
    if(closed || briefs.get(filter)!==brief || filterFor(game.publicStateForTeacher())!==filter) return;
    publishTeachers();
    for(const id of teachers) io.to(id).emit('ai_insights',brief.result);
  }
  function run(command,fn,onCommit,authorize) {
    const calls=[];
    return coordinator.execute({...command,calls},()=>{recording=calls;try{return fn();}finally{recording=null;}},onCommit,authorize);
  }
  const aiPartner=createAiPartner({...partnerOptions,game,commit:run});
  bots=createBuyAndSellBotController({game,aiPartner,onStateChange:()=>{},onLog:()=>{},
    setTimer:(fn,ms)=>setTimeout(()=>coordinator.defer(()=>run({type:'bot_tick'},()=>{fn();}).catch(()=>{})),ms)});
  const tick=setInterval(()=>{
    if(closed||coordinator.status().paused)return;
    const s=engine.snapshot();if(s.phase!==PHASES.DECISION||s.isPaused||!s.timerEndsAt||s.timerEndsAt>Date.now())return;
    run({type:'round_timeout'},()=>game.maybeExpireRound()).catch(()=>{});
  },500);
  tick.unref();
  const teacherToken=s=>getTeacherToken(s.handshake.headers.cookie);
  const participantToken=s=>getSessionToken(s.handshake.headers.cookie);
  async function authorized(socket,role) {
    if(role==='teacher') {
      if(!teachers.has(socket.id)||!await platform.auth.authenticate(teacherToken(socket))) {
        teachers.delete(socket.id);socket.emit('teacher_auth_error',{message:'Войдите в панель ведущего заново.'});return {error:'Нужен вход ведущего.'};
      }
    } else {
      const p=await platform.participants.authenticate(participantToken(socket));
      if(!p||students.get(socket.id)!==p.id){socket.emit('join_error',{code:'PROFILE_REQUIRED',message:'Сначала войдите в профиль участника.'});return {error:'Нужен вход участника.'};}
    }
    return null;
  }
  function register(socket,event,role,fn,after) {
    socket.on(event,async(payload={},ack)=>{
      try {
        if(!payload||typeof payload!=='object'||!uuid(payload._commandId))return socket.emit('join_error',{message:'Обновите страницу игры.'});
        const actor=role==='player'?students.get(socket.id):null;
        const command={id:payload._commandId,type:event,actor,payload,context:payload._context};
        const result=await run(command,()=>{
          const current=adapter.context(actor);
          if(JSON.stringify(payload._context)!==JSON.stringify(current))return {error:'Этот шаг уже завершён. Дождитесь обновления экрана.'};
          return fn(payload,actor);
        },async result=>{if(!result?.error)await after?.(result,actor);},()=>authorized(socket,role));
        if(result?.error)socket.emit('join_error',{message:result.error,code:result.code});
        if(typeof ack==='function')ack(result?.code==='TRACKING_PAUSED'?{retry:true}:result?.error?{error:result.error}:{ok:true});
      } catch(error) {socket.emit('join_error',{message:error.code==='COMMAND_CONFLICT'?error.message:'Не удалось сохранить действие. Попробуйте ещё раз.'});}
    });
  }
  io.on('connection',socket=>{
    for(const event of ['join_game','reconnect_player'])socket.on(event,async(_payload={},ack)=>{
      try {
        let participant;
        const result=await run({type:event},()=>game.addOrReconnectPlayer({playerId:participant.id,name:participant.nickname}),result=>{
          if(result?.error)return;
          students.set(socket.id,participant.id);socket.data.participantId=participant.id;
          socket.emit(event==='join_game'?'join_ack':'reconnect_ack',{playerId:participant.id,name:participant.nickname});
        },async()=>{
          participant=await platform.participants.authenticate(participantToken(socket));
          if(!participant)return {error:'Сначала войдите в профиль участника.',code:'PROFILE_REQUIRED'};
          if([...students].some(([id,p])=>id!==socket.id&&p===participant.id&&io.sockets.sockets.has(id)))return {error:'Этот профиль открыт на другом устройстве. Выйдите из него там.',code:'PROFILE_IN_USE'};
          if(!socket.connected)return {error:'Соединение закрыто.'};
          return null;
        });
        if(result?.error)socket.emit('join_error',{message:result.error,code:result.code});
        if(typeof ack==='function')ack(result?.error?{error:result.error}:{ok:true});
      }catch{socket.emit('join_error',{message:'Хранилище профилей временно недоступно.'});}
    });
    socket.on('join_as_teacher',async()=>{
      try {
        if(!await platform.auth.authenticate(teacherToken(socket)))return socket.emit('teacher_auth_error',{message:'Войдите в панель ведущего.'});
        teachers.add(socket.id);
        await run({type:'teacher_settings_reload'},()=>game.reloadSettingsFromFile());
        socket.emit('state',stateFor('teacher'));
      }catch{socket.emit('teacher_auth_error',{message:'Хранилище недоступно.'});}
    });
    socket.on('join_dashboard',()=>{dashboards.add(socket.id);socket.emit('state',stateFor('dashboard'));});
    socket.on('teacher_retry_tracking',async()=>{
      try{if(!await authorized(socket,'teacher')){const r=await coordinator.retry();if(r?.error)socket.emit('join_error',{message:r.error});}}catch{socket.emit('join_error',{message:'Повтор сохранения не удался.'});}
    });
    const commands={
      teacher_settings:p=>game.updateSettings(p),teacher_scenario:p=>game.selectScenario(p.scenarioId),
      teacher_intro_bots:p=>game.setIntroBots(p.enabled),
      teacher_dashboard_view:p=>game.updateDashboardView(p.view,p.chart),teacher_dashboard_analytics_view:p=>game.updateDashboardAnalyticsView(p.view),
      teacher_product_vote_start:()=>game.startProductVote(),teacher_product_price_start:p=>game.startProductPriceQuestion(p.step),
      teacher_product_pulse_close:()=>game.closeProductPulseStep(),teacher_product_select:p=>game.selectProductPulseProduct(p.productId),
      teacher_product_dashboard_view:p=>game.updateProductPulseDashboardView(p.view),teacher_product_pulse_settings:p=>game.updateProductPulseSettings(p),
      teacher_market_pulse_start:p=>game.startMarketPulse(p.surveyPhase,p.pollStep),teacher_market_pulse_close:()=>game.closeMarketPulse(),
      teacher_market_pulse_settings:p=>game.updateMarketPulseSettings(p),teacher_market_pulse_dashboard_focus:p=>game.updateMarketPulseDashboardFocus(p),
      teacher_market_pulse_override:p=>game.overrideMarketPulseResponse(p),teacher_market_pulse_discussion:p=>game.updateMarketPulseDiscussion(p),
      teacher_start:()=>game.start(),teacher_finish_round:()=>game.finishRound('teacher'),teacher_toggle_pause:()=>game.togglePause(),
      teacher_set_pause:p=>game.setPause(p.paused),teacher_next_round:()=>game.nextRound(),
      teacher_reset:()=>{game.reset();return {ok:true};},
      teacher_partner_ai:p=>p.enabled&&!aiPartner.available?{error:'ИИ недоступен. Проверьте настройку OpenAI на сервере.'}:game.setAiPartner(p.enabled),
      teacher_bots_add:p=>{const r=bots.addBots({pairs:p.pairs});if(r.ok)bots.setEnabled(true);return r;},
      teacher_bots_clear:()=>bots.clearBots(),teacher_bots_toggle:p=>bots.setEnabled(p.enabled),teacher_bots_auto_advance:p=>bots.setAutoAdvance(p.enabled),
    };
    for(const [event,fn]of Object.entries(commands))register(socket,event,'teacher',fn,event==='teacher_reset'?()=>{bots.resetRuntime();students.clear();io.emit('session_reset',{});}:null);
    const actions={offer_price:(p,id)=>game.submitOffer(id,p.price),accept_offer:(p,id)=>game.acceptOffer(id),reject_offer:(p,id)=>game.rejectOffer(id),
      market_post_offer:(p,id)=>game.postMarketOffer(id,p.price),market_accept_offer:(p,id)=>game.acceptMarketOffer(id,p.offerId),
      product_pulse_submit:(p,id)=>game.submitProductPulseResponse(id,p),market_pulse_submit:(p,id)=>game.submitMarketPulseResponse(id,p)};
    for(const [event,fn]of Object.entries(actions))register(socket,event,'player',fn,event==='market_pulse_submit'?async(result,actor)=>{
      const session=adapter.context(actor).session_id;
      for(const item of result.pendingModeration||[]) {
        // External moderation is the existing optional game feature; no profile fields are added.
        moderateMarketPulseText(item.rawText,{field:item.field,phase:item.surveyPhase}).then(moderation=>{
          coordinator.defer(()=>run({type:'market_pulse_moderated'},()=>{
            if(adapter.context(actor).session_id!==session)return {ok:false};
            return game.applyMarketPulseModeration(actor,item.surveyPhase,item.field,{...moderation,rawText:item.rawText});
          }).catch(()=>{}));
        }).catch(()=>{});
      }
    }:null);
    socket.on('teacher_ai_insights',async()=>{
      try{if(await authorized(socket,'teacher'))return;
        if(!game.publicStateForTeacher().history.length) return socket.emit('ai_insights_error',{message:'Дождитесь итогов раунда.'});
        await requestInsights(false);
      }catch{socket.emit('ai_insights_error',{message:'Не удалось подготовить анализ. Повторите запрос.'});}
    });
    socket.on('disconnect',()=>{
      if(closed)return;
      const actor=students.get(socket.id);teachers.delete(socket.id);dashboards.delete(socket.id);students.delete(socket.id);
      if(actor)coordinator.defer(()=>run({type:'participant_disconnected',actor},()=>{
        if(![...students.values()].includes(actor))game.markDisconnected(actor);
      }).catch(()=>{}));
    });
  });
  return {engine,adapter,coordinator,canReload:()=>!coordinator.status().paused&&[PHASES.LOBBY,PHASES.RESULT,PHASES.GAME_OVER].includes(engine.snapshot().phase),
    async close(){closed=true;clearInterval(tick);bots.resetRuntime();await coordinator.idle();}};
}
