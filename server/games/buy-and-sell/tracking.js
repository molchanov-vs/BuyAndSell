import { randomUUID } from 'node:crypto';
import { experiments } from './intro.js';
import { digest } from '@decisionlab/platform/server/tracking/store.js';

const pick=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x?.[k]??null]));
const date=v=>v?new Date(v).toISOString():null;
const settings=s=>({...pick(s.settings,['roundsTotal','buyerMax','sellerMin','dealSeconds']),scenario_id:s.scenarioKey,
  product_id: Object.hasOwn(experiments,s.scenarioKey) ? null : s.productPulse?.selectedProductId??null});
const actionMethods=new Set(['submitOffer','acceptOffer','rejectOffer','postMarketOffer','acceptMarketOffer','submitProductPulseResponse','submitMarketPulseResponse']);
const total=(state,actor)=>(state.history||[]).reduce((sum,r)=>sum+(r.market?.deals||r.pairs||[]).reduce((n,p)=>{
  const d=r.market?p:p.deal;
  return n+(p.buyer?.id===actor?d?.buyerBenefit||0:p.seller?.id===actor?d?.sellerBenefit||0:0);
},0),0);
const cleanTiming=t=>{
  if(!t||typeof t!=='object') return {};
  const result={};
  for(const key of ['client_response_ms','client_first_action_ms','input_change_count']) if(Number.isFinite(t[key])&&t[key]>=0&&t[key]<=86400000) result[key]=t[key];
  if(typeof t.page_hidden==='boolean') result.page_hidden=t.page_hidden;
  if(typeof t.document_id==='string'&&/^[a-f0-9-]{36}$/.test(t.document_id)) result.document_id=t.document_id;
  return result;
};

export function createBuyAndSellTracking({buildId='development'}) {
  let study=null;
  function context(playerId) {
    return {session_id:study?.session.id??null,round_id:study?.currentRound??null,step_id:study?.steps[playerId]?.id??null};
  }
  function prepare({before,after,command,result}) {
    const at=command.at;
    let next=study?structuredClone(study):null;
    const batch={sessions:[],participations:[],rounds:[],actions:[],events:[],outcomes:[],privateObservations:[]};
    const makeStudy=()=>({session:{id:randomUUID(),createdAt:at,endedAt:null,status:'active',data:{rules_version:'buy-and-sell-1',telemetry_version:1,build_id:buildId,language:'ru'}},
      engineSession:after.sessionId,members:{},rounds:[],outcomes:{},actions:[],sequence:0,steps:{},pauseStarted:null,pauseMs:0,currentRound:null});
    const ending=next&&(before.sessionId!==after.sessionId || (before.round && !after.round && before.scenarioKey!==after.scenarioKey));
    if(ending) {
      if(next.session.status==='active'){next.session.status=command.type==='teacher_reset'?'reset':'switched_game';next.session.endedAt=at;}
      const r=next.rounds.find(r=>r.id===next.currentRound);
      if(r?.status==='open'){
        r.status='aborted';r.closedAt=at;r.data.resolution_reason=next.session.status;
        for(const o of Object.values(next.outcomes).filter(o=>o.roundId===r.id)){
          o.data.quality_flags=[...new Set([...o.data.quality_flags,'incomplete_round'])];
          if(o.data.decision_source==='pending'){o.data.decision_source='missing';o.data.missing_reason=next.session.status;}
        }
      }
      batch.sessions.push(next.session);batch.rounds.push(...next.rounds);batch.outcomes.push(...Object.values(next.outcomes));
      batch.events.push({id:randomUUID(),sessionId:next.session.id,roundId:r?.id??null,participationId:null,at,data:{type:'session_ended',source:'server',sequence:++next.sequence,reason:next.session.status}});
      next=null;
    }
    if(!next) next=makeStudy();
    const sid=next.session.id;
    const event=(type,data={},actor=null)=>batch.events.push({id:randomUUID(),sessionId:sid,roundId:next.currentRound,participationId:next.members[actor]?.id??null,at,data:{type,source:'server',sequence:++next.sequence,...data}});
    for(const p of Object.values(after.players)) {
      // Lobby bots may leave before the round starts and never participate.
      if(p.isBot && after.phase==='lobby') continue;
      if(!next.members[p.id]) {
        const member={id:randomUUID(),sessionId:sid,participantId:p.isBot?null:p.id,isBot:Boolean(p.isBot),joinedAt:at,
          data:{language:'ru',bot_kind:p.botType??null,bot_strategy:p.botProfile??null}};
        next.members[p.id]=member;batch.participations.push(member);event('participant_joined',{},p.id);
      } else if(Boolean(before.players[p.id]?.connected)!==Boolean(p.connected)) event(p.connected?'participant_reconnected':'participant_disconnected',{},p.id);
    }
    const pid=id=>next.members[id]?.id??null;
    const roundKey=after.round?`${after.scenarioKey}:${after.round.number}:${after.round.startedAt}`:null;
    let round=next.rounds.find(r=>r.key===roundKey);
    if(after.round&&!round) {
      round={id:randomUUID(),key:roundKey,sessionId:sid,sequence:next.rounds.length+1,status:'open',openedAt:date(after.round.startedAt),closedAt:null,
        data:{scenario_id:after.scenarioKey,round_number:after.round.number,initial_rules:settings(after),effective_rules:settings(after),
          human_count:Object.values(after.players).filter(p=>!p.isBot&&p.connected).length,bot_count:Object.values(after.players).filter(p=>p.isBot&&p.connected).length}};
      next.rounds.push(round);next.currentRound=round.id;next.steps={};next.pauseMs=0;next.pauseStarted=null;
      event('round_opened',{initial_rules:round.data.initial_rules});
      for(const [actor,p] of Object.entries(next.members)) next.outcomes[`${round.id}:${p.id}`]={sessionId:sid,roundId:round.id,participationId:p.id,
        data:{present_at_round_start:Boolean(after.players[actor]?.connected),chosen_value:null,applied_value:null,decision_source:'pending',missing_reason:null,
          total_before:total(before,actor),total_after:null,round_result:null,quality_flags:[],disconnections:0,reconnections:0,
          score_metric:'cumulative_benefit',ranking_enabled:after.scenarioKey!=='scenario-1'}};
    }
    if(before.isPaused!==after.isPaused) {
      if(after.isPaused) next.pauseStarted=at;
      else if(next.pauseStarted){next.pauseMs+=Math.max(0,Date.parse(at)-Date.parse(next.pauseStarted));next.pauseStarted=null;}
      event(after.isPaused?'pause_started':'pause_ended');
    }
    if(JSON.stringify(settings(before))!==JSON.stringify(settings(after))) event('rules_changed',{before:settings(before),after:settings(after)});
    if(round?.status==='open') round.data.effective_rules=settings(after);
    for(const call of command.calls||[]) {
      if(!actionMethods.has(call.method)) continue;
      const actor=call.args[0],member=next.members[actor];if(!member) continue;
      const pair=before.round?.pairs?.find(p=>p.buyerId===actor||p.sellerId===actor);
      const timing=member.isBot?{}:cleanTiming(command.payload?.telemetry);
      const oldStep=next.steps[actor];
      const elapsed=oldStep?Math.max(0,Date.parse(at)-Date.parse(oldStep.openedAt)):null;
      const paused=oldStep?Math.max(0,next.pauseMs-oldStep.pauseMs):0;
      const survey=call.method.includes('Pulse');
      const data={type:call.method,source:member.isBot?'bot':'human',sequence:++next.sequence,
        status:call.result?.error?'rejected':'accepted',accepted_at:call.result?.error?null:at,
        rejection_reason:call.result?.error?(call.result.reason||'game_rule_rejected'):null,
        step_id:oldStep?.id??null,decision_opened_at:oldStep?.openedAt??round?.openedAt??null,
        server_decision_ms:elapsed,pause_ms_before_decision:paused,server_active_decision_ms:elapsed===null?null:Math.max(0,elapsed-paused),...timing,
        role:before.players[actor]?.role??null,pair_id:pair?.id??null,
        counterparty_participation_id:pair?pid(pair.buyerId===actor?pair.sellerId:pair.buyerId):null,
        offer_id:pair?.currentOffer?.id??null,
      };
      if(['submitOffer','postMarketOffer'].includes(call.method)) data.price=Number.isFinite(Number(call.args[1]))?Number(call.args[1]):null;
      if(call.method==='acceptMarketOffer') data.offer_id=before.round?.offers?.find(o=>o.id===call.args[1])?.id??null;
      if(command.type==='ai_partner_move') {
        data.bot_decision_source=command.source;
        data.bot_model=command.model;
      }
      if(survey) {
        const response=call.result?.response;
        // Only selections accepted by the engine enter research records.
        data.survey=call.method;data.survey_phase=response?.surveyPhase??null;
        data.poll_step=call.result?.step??response?.pollStep??null;
        data.answers=response?pick(response,['selectedProductIds','sellerInitialAskPrice','buyerInitialBidPrice','associationSelectedIds','emotionSelectedId']):null;
      }
      const action={id:randomUUID(),sessionId:sid,roundId:survey?null:round?.id??null,participationId:member.id,at,data};
      if(survey && !call.result?.error) {
        const response=call.result?.response;
        const content=pick(response,['associationCustomRaw','emotionCustomRaw']);
        if(Object.values(content).some(Boolean))batch.privateObservations.push({actionId:action.id,sessionId:sid,data:content});
      }
      if(!survey && !call.result?.error && ['submitOffer','postMarketOffer'].includes(call.method)) {
        const created=after.round?.pairs?.find(p=>p.buyerId===actor||p.sellerId===actor)?.currentOffer
          ||after.round?.offers?.filter(o=>o.playerId===actor).at(-1);
        data.responds_to_offer_id=data.offer_id;data.offer_id=created?.id??null;
      }
      batch.actions.push(action);next.actions.push(action);
      event(call.result?.error?'action_rejected':'action_accepted',{action_id:action.id},actor);
    }
    for(const [actor,member] of Object.entries(next.members)) {
      const p=after.players[actor];
      const row=round&&next.outcomes[`${round.id}:${member.id}`];
      if(!row||round.status!=='open') continue;
      const prior=before.players[actor];
      if(prior?.connected&&!p?.connected){row.data.disconnections++;row.data.quality_flags.push('disconnected');}
      if(prior&&!prior.connected&&p?.connected){row.data.reconnections++;row.data.quality_flags.push('reconnected');}
      const actions=next.actions.filter(a=>a.roundId===round.id&&a.participationId===member.id&&a.data.status==='accepted');
      const last=actions.at(-1);
      const pair=after.round?.pairs?.find(pair=>pair.buyerId===actor||pair.sellerId===actor);
      const market=after.round?.participants?.find(p=>p.playerId===actor);
      row.data.role=p?.role??null;row.data.pair_id=pair?.id??null;
      row.data.counterparty_participation_id=pair?pid(pair.buyerId===actor?pair.sellerId:pair.buyerId):null;
      row.data.private_limit=pair?(pair.buyerId===actor?pair.buyerMax:pair.sellerMin):market?.value??null;
      row.data.decision_rules=pair?pick(pair,['buyerMax','sellerMin','maxOffers','firstMoverRole','responderRole']):null;
      row.data.information_visibility=['scenario-1','dictator','ultimatum'].includes(after.scenarioKey)?'open':'private';
      row.data.chosen_value=actions.length?actions.map(a=>({action_id:a.id,type:a.data.type,price:a.data.price??null})):null;
      if(last) {
        row.data.decision_source=member.isBot?'bot':'human';
        Object.assign(row.data,pick(last.data,['accepted_at','decision_opened_at','server_decision_ms','server_active_decision_ms','pause_ms_before_decision','client_response_ms','client_first_action_ms','input_change_count']));
        if(!member.isBot&&last.data.client_response_ms===undefined) row.data.quality_flags.push('missing_client_timing');
        if(last.data.page_hidden) row.data.quality_flags.push('page_hidden');
        if(new Set(actions.map(a=>a.data.document_id).filter(Boolean)).size>1) row.data.quality_flags.push('multiple_documents');
      }
      if(round.data.initial_rules && JSON.stringify(round.data.initial_rules)!==JSON.stringify(round.data.effective_rules)) row.data.quality_flags.push('rules_changed');
      if(after.round?.result) {
        const own=p?.lastResult;
        row.data.round_result=own?.profit??own?.benefit??null;
        row.data.total_after=total(after,actor);
        row.data.applied_value=pick(own,['dealSuccess','price','benefit','partnerBenefit','noDealReason']);
        row.data.feedback=pick(own,['dealSuccess','price','benefit','partnerBenefit','noDealReason']);
        row.data.deal_id=after.round.deals?.find(d=>d.buyerId===actor||d.sellerId===actor)?.id??(pair?.deal?`${round.id}:${pair.id}`:null);
        if (after.scenarioKey==='dictator' && pair?.sellerId===actor) {
          row.data.decision_source='not_applicable';
          row.data.missing_reason=null;
        } else if(!last){row.data.decision_source='missing';row.data.missing_reason=!row.data.present_at_round_start?'not_present_at_round_start':!p?.connected?'disconnected_no_response':after.round.result.finishReason==='timer'?'timeout':'teacher_forced';row.data.quality_flags.push('not_voluntary_choice');}
      }
      row.data.quality_flags=[...new Set(row.data.quality_flags)];
    }
    if(after.round?.result && round?.status==='open') {
      round.status='resolved';round.closedAt=at;round.data.resolution_reason=after.round.result.finishReason;event('round_resolved');
      event('feedback_sent',{mode:after.dashboardView});
    }
    if(after.phase==='game_over'){next.session.status='completed';next.session.endedAt=at;}
    // Window identity changes when the actionable offer or survey step changes.
    for(const actor of Object.keys(after.players)) {
      if(!next.members[actor]) continue;
      const pair=after.round?.pairs?.find(p=>p.buyerId===actor||p.sellerId===actor);
      const market=after.round?.participants?.find(p=>p.playerId===actor);
      const sig=JSON.stringify([next.currentRound,after.phase,pair?.currentOffer?.id,pair?.offers?.length,market?.activeOfferId,market?.status,after.productPulse?.activeStep,after.productPulse?.startedAt,after.marketPulse?.activePhase,after.marketPulse?.activeStep,after.marketPulse?.startedAt]);
      if(next.steps[actor]?.signature!==sig) {
        next.steps[actor]={id:randomUUID(),signature:sig,openedAt:at,pauseMs:next.pauseMs};
        if(after.phase==='decision'||after.productPulse?.activeStep||after.marketPulse?.activeStep)
          event('decision_opened',{step_id:next.steps[actor].id,phase:after.phase},actor);
      }
    }
    event(command.type,{phase:after.phase,dashboard_view:after.dashboardView,paused:after.isPaused},command.actor);
    batch.sessions.push(next.session);batch.rounds.push(...next.rounds);batch.outcomes.push(...Object.values(next.outcomes));
    return {next,batch};
  }
  function recover(pending) {
    const after=structuredClone(pending.after),next=structuredClone(pending.projection.next);
    const at=new Date().toISOString(),started=pending.failedAt;
    // Keep the remaining decision time. A teacher explicitly resumes after storage recovers.
    if(after.phase==='decision'&&!after.isPaused) {
      after.pausedRemainingMs=after.timerEndsAt?Math.max(0,after.timerEndsAt-Date.parse(started)):null;
      after.timerEndsAt=null;after.isPaused=true;next.pauseStarted=started;
    }
    const outcomes=Object.values(next.outcomes).filter(o=>o.roundId===next.currentRound);
    for(const o of outcomes)o.data.quality_flags=[...new Set([...o.data.quality_flags,'storage_pause'])];
    const id=randomUUID();
    const batch={id,digest:digest({id,started,at}),result:{ok:true},sessions:[],participations:[],rounds:[],actions:[],outcomes,
      events:[{id:randomUUID(),sessionId:next.session.id,roundId:next.currentRound,participationId:null,at,
        data:{type:'storage_recovered',source:'server',sequence:++next.sequence,pause_started_at:started,teacher_resume_required:after.isPaused}}]};
    return {after,projection:{next},batch};
  }
  return {context,prepare,recover,accept:projection=>{study=projection.next;}};
}
