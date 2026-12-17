import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import { createGameServer } from '../app.js';
import { validateProfile } from '@decisionlab/platform/shared/onboarding.js';
import { researchId, csv } from '@decisionlab/platform/server/tracking/store.js';

const key=Buffer.alloc(32,19);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){for(let i=0;i<150;i++){if(fn())return;await pause(20);}throw new Error('Condition timed out');}
async function fixture(t,aiPartner={apiKey:''},aiInsights={apiKey:''}){
  const runtime=await createGameServer({aiPartner,aiInsights,databaseOptions:{url:'',directory:'memory://'},accessKey:key,teacherPassword:'test-secret',serverId:randomUUID()});
  await runtime.listen(0,'127.0.0.1');const base=`http://127.0.0.1:${runtime.server.address().port}`;
  const sockets=[];
  t.after(async()=>{for(const s of sockets)s.disconnect();await runtime.game.coordinator.idle();await runtime.close();});
  async function request(path,{body,cookie,teacher=false,method=body?'POST':'GET'}={}){
    const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','X-MindLab-Client':teacher?'teacher':'onboarding',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}
    return {status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0]};
  }
  async function register(n=1){const body={firstName:'Alex',birthYear:2016,nickname:`Капитан ${n}`,registrationId:randomBytes(32).toString('hex')};const result=await request('/api/participants/register',{body});assert.equal(result.status,201);return {...result,body};}
  async function connect(cookie,teacher=false){
    const s=io(base,{autoConnect:false,transports:['websocket'],extraHeaders:cookie?{Cookie:cookie}:{},reconnection:false});s.state=null;s.errors=[];
    s.on('state',p=>s.state=p);s.on('join_error',p=>s.errors.push(p));s.on('teacher_auth_error',p=>s.errors.push(p));sockets.push(s);
    await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect();});
    s.emit(teacher?'join_as_teacher':'join_game');await until(()=>s.state||s.errors.length);return s;
  }
  async function teacher(){const r=await request('/api/teacher/login',{body:{password:'test-secret'},teacher:true});assert.equal(r.status,200);return {cookie:r.cookie,socket:await connect(r.cookie,true)};}
  async function command(s,event,payload={},id=randomUUID()){
    const body={...payload,_commandId:id,_context:s.state.tracking.context};
    const response=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Command timeout: '+event)),5000);s.emit(event,body,r=>{clearTimeout(timer);resolve(r);});});
    return {response,body};
  }
  return {runtime,request,register,connect,teacher,command};
}

test('FreeKiosk can detect the game and its screen is visible before a player joins', async t=>{
  const f=await fixture(t);
  const base='http://127.0.0.1:'+f.runtime.server.address().port;
  const probe=await fetch(base+'/api/info?waiting=1',{headers:{Origin:'null'}});
  assert.equal(probe.headers.get('access-control-allow-origin'),'null');
  assert.equal(probe.headers.get('cache-control'),'no-store');
  assert.equal((await probe.json()).mdns,'doroga.local');
  const {socket}=await f.teacher();
  assert.equal(socket.state.playerScreenCount,0);
  const screen=io(base+'/tablets',{forceNew:true,transports:['websocket'],reconnection:false});
  t.after(()=>screen.disconnect());
  await until(()=>socket.state.playerScreenCount===1);
  assert.equal(socket.state.playerCount,0);
  const player=await f.connect((await f.register()).cookie);
  await until(()=>socket.state.humanPlayerCount===1);
  assert.equal(socket.state.playerScreenCount,1);
  assert.equal(player.state.playerScreenCount,undefined);
  screen.disconnect();
  await until(()=>socket.state.playerScreenCount===0);
});

test('reduced profile validates years, preserves nickname rules, rejects discarded fields',()=>{
  const data={firstName:'Alex',birthYear:2016,nickname:'Капитан Фраппе'};
  assert.equal(validateProfile(data,'2026-10-15').valid,true);
  for(const birthYear of [2027,201,0,'2016-01-01','201x']) assert.equal(validateProfile({...data,birthYear},'2026-10-15').valid,false);
  for(const name of ['sex','lastName','birthDate']) assert.equal(validateProfile({...data,[name]:'hidden'}).valid,false);
  assert.equal(validateProfile({...data,nickname:'12345'}).valid,false);
});

test('registration retries, cards and revocation keep a single identity and private fields',async t=>{
  const f=await fixture(t),p=await f.register(),teacher=await f.teacher();
  const retry=await f.request('/api/participants/register',{body:p.body});assert.equal(retry.data.participant.id,p.data.participant.id);
  const invalid=await f.request('/api/participants/register',{body:{...p.body,sex:'male'}});assert.equal(invalid.status,400);
  const rows=(await f.runtime.platform.db.query('SELECT p.profile_version,d.* FROM participants p JOIN participant_private d ON d.participant_id=p.id')).rows;
  assert.equal(rows.length,1);assert.equal(rows[0].profile_version,2);assert.equal(rows[0].birth_year,2016);
  for(const field of ['last_name','birth_date','sex'])assert.equal(rows[0][field],null);
  const cardPath=`/api/teacher/participants/${p.data.participant.id}/card`;
  assert.equal((await f.request(cardPath,{cookie:p.cookie})).status,401);
  const card=await f.request(cardPath,{cookie:teacher.cookie});const reprint=await f.request(cardPath,{cookie:teacher.cookie});
  assert.equal(card.data.accessCode,reprint.data.accessCode);assert.equal(card.data.manualCode,reprint.data.manualCode);
  assert.deepEqual(Object.keys(card.data.participant).sort(),['firstName','id','nickname']);
  for(const accessCode of [card.data.manualCode,card.data.accessCode]){
    const login=await f.request('/api/participants/login',{body:{accessCode}});assert.equal(login.data.participant.id,p.data.participant.id);
  }
  await f.request(cardPath+'/replace',{cookie:teacher.cookie,teacher:true,body:{confirm:true}});
  assert.equal((await f.request('/api/participants/login',{body:{accessCode:card.data.manualCode}})).status,401);
  assert.equal((await f.request('/api/participants/me',{cookie:p.cookie})).data.participant,null);
  const after=await f.request(cardPath,{cookie:teacher.cookie});assert.equal(after.data.participant.id,p.data.participant.id);
});

test('verified socket identity, one connection, game actions, CSV privacy and reconnect',async t=>{
  const f=await fixture(t),p1=await f.register(1),p2=await f.register(2),teacher=await f.teacher();
  const a=await f.connect(p1.cookie),b=await f.connect(p2.cookie);
  const denied=await f.connect();assert.equal(denied.errors[0].code,'PROFILE_REQUIRED');
  const duplicate=await f.connect(p1.cookie);assert.equal(duplicate.errors[0].code,'PROFILE_IN_USE');
  assert.equal((await f.command(teacher.socket,'teacher_start')).response.ok,true);
  await until(()=>a.state.phase==='decision'&&b.state.phase==='decision');
  const buyer=a.state.me.role==='buyer'?a:b,seller=buyer===a?b:a;
  const posted=await f.command(buyer,'offer_price',{price:75,playerId:p2.data.participant.id,telemetry:{client_response_ms:123,input_change_count:1}});assert.equal(posted.response.ok,true);
  await until(()=>seller.state.pair?.currentOffer);
  const accepted=await f.command(seller,'accept_offer');assert.equal(accepted.response.ok,true);
  await until(()=>teacher.socket.state.phase==='result');
  // Retransmit byte-for-byte after the step changed: exactly the original operation.
  const replay=await new Promise(resolve=>seller.emit('accept_offer',accepted.body,resolve));assert.equal(replay.ok,true);
  const sessions=await f.request('/api/teacher/game-data',{cookie:teacher.cookie});const sid=sessions.data.sessions[0].id;
  const actions=await f.runtime.platform.tracking.exportRows(sid,'actions');assert.equal(actions.length,2);
  const rows=await f.runtime.platform.tracking.exportRows(sid);assert.equal(rows.filter(r=>!r.is_bot).length,2);
  assert.deepEqual(rows.filter(r=>!r.is_bot).map(r=>r.round_result).sort((a,b)=>a-b),[15,25]);
  assert.ok(rows.some(r=>r.research_id===researchId(p1.data.participant.id,key)));
  const text=JSON.stringify({rows,actions});
  for(const secret of [p1.data.participant.id,p2.data.participant.id,'Капитан','Alex','birth_date','"sex"',p1.data.accessCode])assert.equal(text.includes(secret),false,secret);
  assert.equal(rows.find(r=>!r.is_bot).age_years_in_session_year,10);
  assert.equal((await f.request(`/api/teacher/game-data/${sid}/export`)).status,401);
  const csvResponse=await f.request(`/api/teacher/game-data/${sid}/export`,{cookie:teacher.cookie});assert.equal(csvResponse.status,200);
  a.disconnect();await until(()=>!f.runtime.game.engine.snapshot().players[p1.data.participant.id].connected);
  const again=await f.connect(p1.cookie);assert.equal(again.state.me.playerId,p1.data.participant.id);assert.ok(again.state.me.lastResult);
  assert.equal(Number((await f.runtime.platform.db.query('SELECT count(*) n FROM decisionlab_tracking_v1.participations WHERE participant_id=$1',[p1.data.participant.id])).rows[0].n),1);
});

test('uncertain commit pauses publication and retry preserves the exact deal once',async t=>{
  const f=await fixture(t),a=await f.connect((await f.register(1)).cookie),b=await f.connect((await f.register(2)).cookie),teacher=await f.teacher();
  const start=await f.command(teacher.socket,'teacher_start');assert.deepEqual(start.response,{ok:true});await until(()=>a.state.phase==='decision');
  const buyer=a.state.me.role==='buyer'?a:b,seller=buyer===a?b:a;
  await f.command(buyer,'offer_price',{price:75});await until(()=>seller.state.pair.currentOffer);
  const commit=f.runtime.platform.tracking.commit;let fail=true;
  f.runtime.platform.tracking.commit=async batch=>{const r=await commit(batch);if(fail){fail=false;throw new Error('Lost commit acknowledgement');}return r;};
  await f.command(seller,'accept_offer');
  assert.equal(f.runtime.game.coordinator.status().paused,true);assert.equal(f.runtime.game.engine.snapshot().phase,'decision');
  assert.equal(teacher.socket.state.tracking.paused,true);
  assert.equal(buyer.state.me.walletBalance,0);
  assert.equal(seller.state.me.walletBalance,0);
  await f.runtime.game.coordinator.retry();assert.equal(f.runtime.game.engine.snapshot().phase,'result');
  await until(()=>buyer.state.phase==='result' && seller.state.phase==='result');
  assert.equal(buyer.state.me.walletBalance,25);
  assert.equal(seller.state.me.walletBalance,15);
  const session=(await f.runtime.platform.tracking.list())[0];const rows=await f.runtime.platform.tracking.exportRows(session.id,'actions');
  assert.equal(rows.filter(r=>r.type==='acceptOffer').length,1);
});

test('CSV escapes formula-like text and preserves numeric negative results',()=>{
  const text=csv([{label:'=HYPERLINK("bad")',result:-10,missing:null}]);
  assert.ok(text.includes("'=HYPERLINK"));assert.ok(text.includes('"-10"'));assert.ok(text.startsWith('\uFEFF'));
});

test('failed write freezes remaining time, retry needs explicit teacher resume',async t=>{
  const f=await fixture(t),teacher=await f.teacher();
  const a=await f.connect((await f.register(1)).cookie),b=await f.connect((await f.register(2)).cookie);
  await f.command(teacher.socket,'teacher_start');await until(()=>a.state.phase==='decision');
  const buyer=a.state.me.role==='buyer'?a:b;
  const original=f.runtime.platform.tracking.commit;let fail=true;
  f.runtime.platform.tracking.commit=async batch=>{if(fail){fail=false;throw new Error('Storage unavailable');}return original(batch);};
  await f.command(buyer,'offer_price',{price:75});assert.equal(f.runtime.game.coordinator.status().paused,true);
  assert.equal(f.runtime.game.engine.snapshot().round.pairs[0].currentOffer,null);
  await pause(40);await f.runtime.game.coordinator.retry();
  const state=f.runtime.game.engine.snapshot();assert.equal(state.isPaused,true);assert.equal(state.timerEndsAt,null);
  assert.equal(state.round.pairs[0].currentOffer.price,75);
  await until(()=>teacher.socket.state.isPaused);await f.command(teacher.socket,'teacher_toggle_pause');
  assert.equal(f.runtime.game.engine.snapshot().isPaused,false);
});

test('counteroffers keep ordering and offer links, reset keeps the archive',async t=>{
  const f=await fixture(t),teacher=await f.teacher();
  await f.command(teacher.socket,'teacher_scenario',{scenarioId:'scenario-3'});
  const a=await f.connect((await f.register(1)).cookie),b=await f.connect((await f.register(2)).cookie);
  await f.command(teacher.socket,'teacher_start');await until(()=>a.state.phase==='decision');
  const buyer=a.state.me.role==='buyer'?a:b,seller=buyer===a?b:a;
  const pair=f.runtime.game.engine.snapshot().round.pairs[0];
  await f.command(buyer,'offer_price',{price:pair.buyerMax});await until(()=>seller.state.pair.currentOffer);
  await f.command(seller,'offer_price',{price:pair.sellerMin});await until(()=>buyer.state.pair.currentOffer.stage==='counter_offer');
  await f.command(buyer,pair.sellerMin<=pair.buyerMax?'accept_offer':'reject_offer');
  const sid=f.runtime.game.adapter.context().session_id;
  const actions=await f.runtime.platform.tracking.exportRows(sid,'actions');
  assert.equal(actions.length,3);assert.deepEqual(actions.map(a=>a.type).slice(0,2),['submitOffer','submitOffer']);
  assert.equal(actions[1].responds_to_offer_id,actions[0].offer_id);
  assert.equal(actions[2].offer_id,actions[1].offer_id);
  assert.ok(actions[0].sequence<actions[1].sequence&&actions[1].sequence<actions[2].sequence);
  await f.command(teacher.socket,'teacher_reset');
  assert.notEqual(f.runtime.game.adapter.context().session_id,sid);
  assert.equal((await f.runtime.platform.tracking.exportRows(sid))[0].session_status,'reset');
});

test('market replacements and matching persist without raw player identifiers',async t=>{
  const f=await fixture(t),teacher=await f.teacher();
  await f.command(teacher.socket,'teacher_scenario',{scenarioId:'digital-market'});
  const a=await f.connect((await f.register(1)).cookie),b=await f.connect((await f.register(2)).cookie);
  await f.command(teacher.socket,'teacher_start');await until(()=>a.state.phase==='decision');
  const s=f.runtime.game.engine.snapshot(),buyer=a.state.me.role==='buyer'?a:b,seller=buyer===a?b:a;
  const limits=s.round.participants;const max=limits.find(p=>p.role==='buyer').value,min=limits.find(p=>p.role==='seller').value;
  assert.ok(max>=min);
  await f.command(seller,'market_post_offer',{price:min});
  await f.command(seller,'market_post_offer',{price:Math.floor((min+max)/2)});
  const offer=f.runtime.game.engine.snapshot().round.offers.at(-1);
  await f.command(buyer,'market_accept_offer',{offerId:offer.id});
  if(f.runtime.game.engine.snapshot().phase==='decision')await f.command(teacher.socket,'teacher_finish_round');
  const sid=f.runtime.game.adapter.context().session_id,actions=await f.runtime.platform.tracking.exportRows(sid,'actions');
  assert.deepEqual(actions.map(a=>a.type),['postMarketOffer','postMarketOffer','acceptMarketOffer']);
  assert.equal(actions[2].offer_id,actions[1].offer_id);
  const rows=await f.runtime.platform.tracking.exportRows(sid);
  assert.equal(rows.length,2);
  assert.ok(rows.every(r=>!r.is_bot));
  assert.equal(new Set(rows.map(r=>r.deal_id)).size,1);assert.ok(rows.every(r=>r.round_result>=0));
});

test('survey text is encrypted separately and excluded from all research tables',async t=>{
  const f=await fixture(t),teacher=await f.teacher(),a=await f.connect((await f.register()).cookie);
  await f.command(teacher.socket,'teacher_market_pulse_settings',{freeTextEnabled:true});
  await f.command(teacher.socket,'teacher_market_pulse_start',{surveyPhase:'pre_game',pollStep:'association'});
  await until(()=>a.state.marketPulse?.activeStep==='association');
  const result=await f.command(a,'market_pulse_submit',{associationCustomText:'Private test text'});
  assert.equal(result.response.ok,true);
  const sid=f.runtime.game.adapter.context().session_id;
  const encrypted=(await f.runtime.platform.db.query('SELECT encrypted_content FROM platform_private_observations')).rows;
  assert.equal(encrypted.length,1);assert.equal(encrypted[0].encrypted_content.includes('Private'),false);
  assert.equal((await f.request(`/api/teacher/game-data/${sid}/private-observations`)).status,401);
  const privateData=await f.request(`/api/teacher/game-data/${sid}/private-observations`,{cookie:teacher.cookie});
  assert.equal(privateData.data.observations[0].associationCustomRaw,'Private test text');
  for(const table of ['rounds','actions','events'])assert.equal(JSON.stringify(await f.runtime.platform.tracking.exportRows(sid,table)).includes('Private test text'),false);
  const actions=await f.runtime.platform.tracking.exportRows(sid,'actions');assert.equal(actions[0].round_id,null);assert.ok(actions[0].step_id);
});

test('storage read failure pauses before evaluating a choice and preserves the timer',async t=>{
  const f=await fixture(t),teacher=await f.teacher();
  const a=await f.connect((await f.register(1)).cookie),b=await f.connect((await f.register(2)).cookie);
  await f.command(teacher.socket,'teacher_start');await until(()=>a.state.phase==='decision');
  const buyer=a.state.me.role==='buyer'?a:b,original=f.runtime.platform.tracking.operation;let fail=true;
  f.runtime.platform.tracking.operation=async(...args)=>{if(fail){fail=false;throw new Error('Database disconnected');}return original(...args);};
  const result=await f.command(buyer,'offer_price',{price:75});assert.equal(result.response.retry,true);
  assert.equal(f.runtime.game.engine.snapshot().round.pairs[0].currentOffer,null);assert.equal(f.runtime.game.coordinator.status().paused,true);
  await f.runtime.game.coordinator.retry();assert.equal(f.runtime.game.engine.snapshot().isPaused,true);
  await until(()=>teacher.socket.state.isPaused);await f.command(teacher.socket,'teacher_toggle_pause');
  await until(()=>!buyer.state.isPaused);
  const replay=await new Promise(resolve=>buyer.emit('offer_price',result.body,resolve));assert.equal(replay.ok,true);
  const rows=await f.runtime.platform.tracking.exportRows(f.runtime.game.adapter.context().session_id,'actions');assert.equal(rows.length,1);
});

test('resolved rules stay frozen and totals accumulate across rounds',async t=>{
  const f=await fixture(t),teacher=await f.teacher();
  const a=await f.connect((await f.register(1)).cookie),b=await f.connect((await f.register(2)).cookie);
  await f.command(teacher.socket,'teacher_start');
  for(let n=1;n<=2;n++){
    await until(()=>a.state.phase==='decision'&&a.state.roundNumber===n);
    const buyer=a.state.me.role==='buyer'?a:b,seller=buyer===a?b:a;
    await f.command(buyer,'offer_price',{price:80});await until(()=>seller.state.pair.currentOffer);
    await f.command(seller,'accept_offer');await until(()=>teacher.socket.state.phase==='result');
    if(n===1)await f.command(teacher.socket,'teacher_next_round');
  }
  const sid=f.runtime.game.adapter.context().session_id;
  const before=await f.runtime.platform.tracking.exportRows(sid);
  assert.ok(before.filter(r=>r.round_number===2&&!r.is_bot).every(r=>r.total_before===20&&r.total_after===40),JSON.stringify(before.map(r=>({round:r.round_number,before:r.total_before,after:r.total_after,result:r.round_result,source:r.decision_source}))));
  await f.command(teacher.socket,'teacher_settings',{buyerMax:120});
  const after=await f.runtime.platform.tracking.exportRows(sid);
  assert.deepEqual(after.map(r=>r.effective_rules),before.map(r=>r.effective_rules));
});

test('one player joining six test bots gets a fourth pair without teacher intervention', async t=>{
  const f=await fixture(t);
  const {socket}=await f.teacher();
  assert.equal((await f.command(socket,'teacher_bots_add',{pairs:3})).response.ok,true);
  await until(()=>socket.state.playerCount===6);
  assert.equal(socket.state.matchFillBotActive,false);
  const player=await f.connect((await f.register()).cookie);
  await until(()=>socket.state.humanPlayerCount===1);
  assert.equal(socket.state.playerCount,8);
  assert.equal(socket.state.bots.matchFillBotCount,1);
  assert.equal(socket.state.bots.testBotCount,6);
  assert.equal((await f.command(socket,'teacher_start')).response.ok,true);
  await until(()=>player.state.phase==='decision');
  assert.ok(player.state.me.partner.isBot);
  assert.equal(socket.state.pairs.length,4);
  const rows=await f.runtime.platform.tracking.exportRows(f.runtime.game.adapter.context().session_id);
  assert.equal(rows.length,8);
  assert.equal(rows.filter(r=>r.is_bot).length,7);
  assert.equal(rows.filter(r=>r.bot_kind==='match_fill_bot').length,1);
});

test('teacher can opt in to one AI partner, exported actions distinguish the model and local fallback', async t=>{
  let calls=0;
  const f=await fixture(t,{apiKey:'test-only',model:'test-fast',delayMs:5,fetchImpl:async()=>{
    calls++;
    if(calls>1)return {ok:false};
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:'{"action":"accept","price":null}'}]}]})};
  }});
  const {socket}=await f.teacher();
  const player=await f.connect((await f.register()).cookie);
  await until(()=>socket.state.matchFillBotActive);
  assert.equal(socket.state.aiPartnerEnabled,false);
  assert.ok((await f.command(player,'teacher_partner_ai',{enabled:true})).response.error);
  assert.equal((await f.command(socket,'teacher_partner_ai',{enabled:true})).response.ok,true);
  await until(()=>socket.state.aiPartnerEnabled);
  assert.equal(calls,0);
  assert.equal((await f.command(socket,'teacher_start')).response.ok,true);
  await until(()=>player.state.phase==='decision');
  assert.ok((await f.command(socket,'teacher_partner_ai',{enabled:false})).response.error);
  await f.command(player,'offer_price',{price:80});
  await until(()=>socket.state.phase==='result');
  assert.equal(socket.state.bots.aiPartner.lastSource,'openai');
  await f.command(socket,'teacher_next_round');
  await until(()=>socket.state.bots.aiPartner.lastSource==='local_fallback');
  const sid=f.runtime.game.adapter.context().session_id;
  const rows=(await f.runtime.platform.tracking.exportRows(sid,'actions')).filter(r=>r.is_bot);
  assert.deepEqual(rows.map(r=>r.bot_decision_source),['openai','local_fallback']);
  assert.ok(rows.every(r=>r.bot_model==='test-fast'&&r.bot_strategy==='ai_partner_v1'));
  assert.equal(calls,2);
});

test('without an API key the teacher sees local mode and the game can still start', async t=>{
  const f=await fixture(t);
  const {socket}=await f.teacher();
  assert.equal(socket.state.bots.aiPartner.available,false);
  assert.match((await f.command(socket,'teacher_partner_ai',{enabled:true})).response.error,/OpenAI/);
  const player=await f.connect((await f.register()).cookie);
  await until(()=>socket.state.matchFillBotActive);
  assert.equal(socket.state.aiPartnerEnabled,false);
  assert.equal((await f.command(socket,'teacher_start')).response.ok,true);
  await until(()=>player.state.phase==='decision');
  assert.equal(player.state.me.partner.botType,'match_fill_bot');
});

test('one automatic brief per committed final survives chart changes, pending joins and manual refresh',async t=>{
  const inputs=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const f=await fixture(t,undefined,{apiKey:'test-only',fetchImpl:async(url,request)=>{
    inputs.push(JSON.parse(JSON.parse(request.body).input[1].content[0].text));
    await gate;
    return {ok:true,json:async()=>({status:'completed',output_text:'{"headline":"Готово"}'})};
  }});
  const {socket,cookie}=await f.teacher();
  const a=await f.connect((await f.register(1)).cookie);
  const b=await f.connect((await f.register(2)).cookie);
  await f.command(socket,'teacher_settings',{roundsTotal:2});
  await f.command(socket,'teacher_start');
  await f.command(socket,'teacher_finish_round');
  await until(()=>socket.state.phase==='result');
  assert.equal(inputs.length,0);
  await f.command(socket,'teacher_next_round');
  await until(()=>a.state.roundNumber===2 && b.state.roundNumber===2);
  const [buyer,seller]=a.state.me.role==='buyer'?[a,b]:[b,a];
  await f.command(buyer,'offer_price',{price:80});
  await until(()=>seller.state.pair.currentOffer);
  await f.command(seller,'accept_offer');
  await until(()=>socket.state.phase==='game_over' && socket.state.aiLoading);
  assert.equal(inputs.length,1);
  assert.equal(inputs[0].summary.roundsPlayed,2);
  assert.equal(inputs[0].summary.completedDeals,1);
  assert.ok(!JSON.stringify(inputs[0]).includes('Капитан'));
  await f.command(socket,'teacher_dashboard_view',{view:'lesson',chart:{kind:'prices'}});
  const second=await f.connect(cookie,true);
  assert.ok(second.state.aiLoading);
  second.emit('teacher_ai_insights');
  await f.command(second,'teacher_dashboard_view',{view:'summary'});
  release();
  await until(()=>socket.state.aiInsights && second.state.aiInsights);
  assert.deepEqual(socket.state.aiInsights,second.state.aiInsights);
  assert.equal(socket.state.aiInsights.automatic,true);
  assert.equal(socket.state.aiInsights.headline,'Готово');
  assert.equal(socket.state.aiInsights.historyCount,2);
  assert.equal(socket.state.aiLoading,false);
  assert.equal(a.state.aiInsights,undefined);
  assert.equal(b.state.aiLoading,undefined);
  assert.equal(f.runtime.game.engine.publicStateForDashboard().aiInsights,undefined);
  const again=await f.connect(cookie,true);
  assert.deepEqual(again.state.aiInsights,socket.state.aiInsights);
  assert.equal(inputs.length,1);
  again.emit('teacher_ai_insights');
  await until(()=>socket.state.aiInsights?.automatic===false);
  assert.equal(inputs.length,2);
  await f.command(socket,'teacher_scenario',{scenarioId:'scenario-2'});
  await until(()=>socket.state.phase==='lobby');
  assert.equal(socket.state.aiInsights,null);
});

test('final brief waits for successful storage recovery and ignores late replies after reset',async t=>{
  let calls=0,release;
  const f=await fixture(t,undefined,{apiKey:'test-only',fetchImpl:async()=>{
    calls++;
    await new Promise(resolve=>{release=resolve;});
    return {ok:false,json:async()=>({})};
  }});
  const {socket}=await f.teacher();
  await f.connect((await f.register()).cookie);
  await f.command(socket,'teacher_settings',{roundsTotal:1});
  await f.command(socket,'teacher_start');
  const commit=f.runtime.platform.tracking.commit;
  f.runtime.platform.tracking.commit=async()=>{throw new Error('test outage');};
  const result=await f.command(socket,'teacher_finish_round');
  assert.equal(result.response.retry,true);
  assert.equal(calls,0);
  f.runtime.platform.tracking.commit=commit;
  await f.runtime.game.coordinator.retry();
  await until(()=>socket.state.aiLoading);
  assert.equal(calls,1);
  await f.command(socket,'teacher_reset');
  release();
  await f.command(socket,'teacher_dashboard_view',{view:'join'});
  assert.equal(socket.state.aiInsights,null);
  assert.equal(socket.state.aiLoading,false);
  assert.equal(calls,1);
});

test('intro brief starts without a connected host, stays local without a key and respects filters',async t=>{
  const f=await fixture(t);
  const {socket,cookie}=await f.teacher();
  const a=await f.connect((await f.register(1)).cookie);
  const b=await f.connect((await f.register(2)).cookie);
  await f.command(socket,'teacher_scenario',{scenarioId:'dictator'});
  await f.command(socket,'teacher_settings',{roundsTotal:1});
  await f.command(socket,'teacher_start');
  await until(()=>a.state.phase==='decision' && b.state.phase==='decision');
  socket.disconnect();
  await f.command(a.state.me.role==='buyer'?a:b,'offer_price',{price:40});
  await until(()=>a.state.phase==='game_over');
  const again=await f.connect(cookie,true);
  assert.equal(again.state.aiInsights?.status,'not_configured');
  assert.equal(again.state.aiInsights.automatic,true);
  await f.command(again,'teacher_intro_bots',{enabled:false});
  assert.equal(again.state.aiInsights,null);
  again.emit('teacher_ai_insights');
  await until(()=>again.state.aiInsights?.automatic===false);
  await f.command(again,'teacher_intro_bots',{enabled:true});
  assert.equal(again.state.aiInsights.automatic,true);
});
