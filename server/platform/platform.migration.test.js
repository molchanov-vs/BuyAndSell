import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {openDatabase,migrateDatabase} from '@decisionlab/platform';
import {createParticipantStore,hashSecret} from '@decisionlab/platform/server/platform/participants/store.js';
import {createAccessCodec} from '@decisionlab/platform/server/platform/participants/accessCodes.js';
import {createTrackingStore,researchId,digest} from '@decisionlab/platform/server/tracking/store.js';
const key=Buffer.alloc(32,19);

test('legacy v1 profile keeps UUID, QR, cookie and research identity after migration',async t=>{
  const db=await openDatabase({url:'',directory:'memory://'});t.after(()=>db.close());
  await db.exec('CREATE TABLE participant_migrations(name text PRIMARY KEY,applied_at timestamptz DEFAULT CURRENT_TIMESTAMP)');
  for(const name of ['001_profiles.sql','002_access_cards.sql','003_manual_codes.sql','005_tablets.sql']) {
    await db.exec(await readFile(new URL(`../../packages/decisionlab-platform/server/platform/participants/migrations/${name}`,import.meta.url),'utf8'));
    await db.query('INSERT INTO participant_migrations(name) VALUES($1)',[name]);
  }
  const id=randomUUID(),code='ABCDEF0123456789ABCDEF01',token='cd'.repeat(32),codec=createAccessCodec(key);
  await db.query('INSERT INTO participants(id,nickname,profile_version) VALUES($1,$2,1)',[id,'Капитан Фраппе']);
  await db.query("INSERT INTO participant_private(participant_id,first_name,last_name,birth_date,sex) VALUES($1,'Alex','Legacy','2013-04-02','not_specified')",[id]);
  await db.query('INSERT INTO participant_access(participant_id,code_hash,encrypted_code) VALUES($1,$2,$3)',[id,hashSecret(code),codec.encrypt(code,id)]);
  await db.query("INSERT INTO participant_sessions(token_hash,participant_id,expires_at) VALUES($1,$2,CURRENT_TIMESTAMP+INTERVAL '1 day')",[hashSecret(token),id]);
  const oldResearch=researchId(id,key);
  await migrateDatabase(db);await migrateDatabase(db);
  const store=createParticipantStore(db,{accessKey:key});
  const login=await store.login(code);assert.equal(login.participant.id,id);
  assert.equal((await store.authenticate(token)).id,id);assert.equal(researchId(login.participant.id,key),oldResearch);
  const card=await store.accessCard(id);assert.equal(card.accessCode.replaceAll('-',''),code);
  const manual=await store.login(card.manualCode);assert.equal(manual.participant.id,id);
  const person=(await store.list()).participants[0];assert.equal(person.birthYear,2013);
  for(const field of ['lastName','birthDate','sex'])assert.equal(field in person,false);
  assert.equal((await db.query('SELECT profile_version FROM participants')).rows[0].profile_version,2);
});

test('restart recovery affects only the same game and server instance',async t=>{
  const db=await openDatabase({url:'',directory:'memory://'});t.after(()=>db.close());await migrateDatabase(db);
  const make=(gameId,serverId)=>createTrackingStore(db,{accessKey:key,gameId,serverId});
  const a=make('buy-and-sell','room-a'),b=make('buy-and-sell','room-b'),c=make('other-game','room-a');
  const ids=[];
  for(const store of [a,b,c]){
    await store.initialize();const id=randomUUID();ids.push(id);const op=randomUUID();
    await store.commit({id:op,digest:digest(op),result:{ok:true},sessions:[{id,createdAt:new Date().toISOString(),endedAt:null,status:'active',data:{}}],participations:[],rounds:[],actions:[],events:[],outcomes:[]});
  }
  await make('buy-and-sell','room-a').initialize();
  const rows=(await db.query('SELECT id,status FROM decisionlab_tracking_v1.sessions')).rows;
  assert.deepEqual(ids.map(id=>rows.find(r=>r.id===id).status),['interrupted','active','active']);
});
