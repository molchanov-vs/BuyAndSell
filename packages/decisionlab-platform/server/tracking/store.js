import { createHmac, createHash } from 'node:crypto';
import { createAccessCodec } from '../platform/participants/accessCodes.js';

export const RESEARCH_ID_VERSION = 'decisionlab-v1';
export const researchId = (id, key) => createHmac('sha256', key).update(`research:risk:v1:${id}`).digest('hex').slice(0,32);
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const S = 'decisionlab_tracking_v1';
const json = value => JSON.stringify(value);
const iso = value => value instanceof Date ? value.toISOString() : value;

export function createTrackingStore(db, { accessKey, gameId, serverId, timezone = 'Asia/Nicosia' }) {
  const scope = `${gameId}:${serverId}`;
  const privateCodec = createAccessCodec(accessKey);
  return {
    async health() { await db.transaction(tx=>tx.query('SELECT 1')); },
    async initialize() {
      await db.acquireLease?.(`decisionlab-tracking:${scope}`);
      await db.transaction(async tx => {
        await tx.query(`UPDATE ${S}.outcomes o SET data=o.data || jsonb_build_object(
          'quality_flags',COALESCE(o.data->'quality_flags','[]'::jsonb) || '["incomplete_round"]'::jsonb,
          'missing_reason',CASE WHEN o.data->>'decision_source'='pending' THEN 'server_interrupted' ELSE o.data->>'missing_reason' END,
          'decision_source',CASE WHEN o.data->>'decision_source'='pending' THEN 'missing' ELSE o.data->>'decision_source' END)
          WHERE round_id IN (SELECT r.id FROM ${S}.rounds r JOIN ${S}.sessions s ON s.id=r.session_id
            WHERE r.status='open' AND s.game_id=$1 AND s.server_id=$2 AND s.status='active')`,[gameId,serverId]);
        await tx.query(`UPDATE ${S}.rounds SET status='aborted',closed_at=CURRENT_TIMESTAMP,
          data=data || '{"resolution_reason":"server_interrupted"}'::jsonb
          WHERE status='open' AND session_id IN (SELECT id FROM ${S}.sessions WHERE game_id=$1 AND server_id=$2 AND status='active')`, [gameId,serverId]);
        await tx.query(`UPDATE ${S}.sessions SET status='interrupted',ended_at=CURRENT_TIMESTAMP WHERE game_id=$1 AND server_id=$2 AND status='active'`, [gameId,serverId]);
      });
    },
    async operation(id, expectedDigest) {
      const op=(await db.query(`SELECT scope,digest,result FROM ${S}.operations WHERE id=$1`,[id])).rows[0];
      if (op && (op.scope!==scope || op.digest!==expectedDigest)) throw Object.assign(new Error('Повтор команды содержит другие данные.'),{code:'COMMAND_CONFLICT'});
      return op?.result;
    },
    async commit(batch) {
      return db.transaction(async tx => {
        const old=(await tx.query(`SELECT scope,digest,result FROM ${S}.operations WHERE id=$1`,[batch.id])).rows[0];
        if (old) {
          if(old.scope!==scope || old.digest!==batch.digest) throw new Error('Operation conflict');
          return old.result;
        }
        for (const s of batch.sessions) await tx.query(`INSERT INTO ${S}.sessions (id,game_id,server_id,created_at,ended_at,status,data)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET ended_at=EXCLUDED.ended_at,status=EXCLUDED.status,data=EXCLUDED.data`,
          [s.id,gameId,serverId,s.createdAt,s.endedAt,s.status,json(s.data)]);
        for (const p of batch.participations) {
          const metadata={...p.data};
          if (!p.isBot) {
            const person=(await tx.query(`SELECT p.profile_version,d.birth_year FROM participants p JOIN participant_private d ON p.id=d.participant_id WHERE p.id=$1`,[p.participantId])).rows[0];
            if(!person) throw new Error('Verified participant missing');
            const year=Number(new Intl.DateTimeFormat('en',{timeZone:timezone,year:'numeric'}).format(new Date(p.joinedAt)));
            metadata.age_years_in_session_year=person.birth_year===null?null:year-person.birth_year;
            metadata.age_precision='year'; metadata.profile_version=person.profile_version;
            metadata.game_participation_number=Number((await tx.query(`SELECT count(*) AS n FROM ${S}.participations p JOIN ${S}.sessions s ON s.id=p.session_id WHERE p.participant_id=$1 AND s.game_id=$2 AND p.id<>$3`,[p.participantId,gameId,p.id])).rows[0].n)+1;
          }
          await tx.query(`INSERT INTO ${S}.participations(id,session_id,participant_id,is_bot,joined_at,data)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING`,[p.id,p.sessionId,p.participantId,p.isBot,p.joinedAt,json(metadata)]);
        }
        for (const r of batch.rounds) await tx.query(`INSERT INTO ${S}.rounds(id,session_id,sequence,status,opened_at,closed_at,data)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,closed_at=EXCLUDED.closed_at,data=EXCLUDED.data`,
          [r.id,r.sessionId,r.sequence,r.status,r.openedAt,r.closedAt,json(r.data)]);
        for (const o of batch.outcomes) await tx.query(`INSERT INTO ${S}.outcomes(session_id,round_id,participation_id,data)
          VALUES($1,$2,$3,$4) ON CONFLICT(round_id,participation_id) DO UPDATE SET data=EXCLUDED.data`,[o.sessionId,o.roundId,o.participationId,json(o.data)]);
        for (const table of ['actions','events']) for (const a of batch[table]) await tx.query(`INSERT INTO ${S}.${table}(id,session_id,round_id,participation_id,received_at,data)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING`,[a.id,a.sessionId,a.roundId,a.participationId,a.at,json(a.data)]);
        for(const observation of batch.privateObservations||[]) await tx.query(`INSERT INTO platform_private_observations(action_id,session_id,encrypted_content)
          VALUES($1,$2,$3)`,[observation.actionId,observation.sessionId,privateCodec.encrypt(json(observation.data),observation.actionId)]);
        await tx.query(`INSERT INTO ${S}.operations(id,scope,digest,result) VALUES($1,$2,$3,$4)`,[batch.id,scope,batch.digest,json(batch.result)]);
        return batch.result;
      });
    },
    async privateObservations(sessionId) {
      const rows=(await db.query('SELECT * FROM platform_private_observations WHERE session_id=$1',[sessionId])).rows;
      return rows.map(row=>({action_id:row.action_id,...JSON.parse(privateCodec.decrypt(row.encrypted_content,row.action_id))}));
    },
    async list({gameId:filter,offset=0,status,from,to}={}) {
      return (await db.query(`SELECT s.id,s.game_id,s.status,s.created_at,s.ended_at,
        (SELECT count(*) FROM ${S}.participations p WHERE p.session_id=s.id AND NOT p.is_bot) AS humans,
        (SELECT count(*) FROM ${S}.participations p WHERE p.session_id=s.id AND p.is_bot) AS bots,
        (SELECT count(*) FROM ${S}.rounds r WHERE r.session_id=s.id) AS rounds
        FROM ${S}.sessions s WHERE ($1::text IS NULL OR game_id=$1) AND ($3::text IS NULL OR status=$3)
        AND ($4::timestamptz IS NULL OR created_at >= $4) AND ($5::timestamptz IS NULL OR created_at <= $5)
        ORDER BY created_at DESC,id LIMIT 50 OFFSET $2`,[filter||null,offset,status||null,from||null,to||null])).rows;
    },
    async exportRows(sessionId, table='rounds') {
      return db.transaction(async tx => {
        if(db.kind==='postgres') await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const session=(await tx.query(`SELECT * FROM ${S}.sessions WHERE id=$1`,[sessionId])).rows[0];
        if(!session) return null;
        const members=(await tx.query(`SELECT * FROM ${S}.participations WHERE session_id=$1`,[sessionId])).rows;
        const memberMap=new Map(members.map(p=>[p.id,p]));
        const rounds=(await tx.query(`SELECT * FROM ${S}.rounds WHERE session_id=$1 ORDER BY sequence`,[sessionId])).rows;
        const roundMap=new Map(rounds.map(r=>[r.id,r]));
        const rows=table==='rounds' ? (await tx.query(`SELECT * FROM ${S}.outcomes WHERE session_id=$1 ORDER BY round_id,participation_id`,[sessionId])).rows
          : (await tx.query(`SELECT * FROM ${S}.${table==='actions'?'actions':'events'} WHERE session_id=$1 ORDER BY (data->>'sequence')::bigint,received_at,id`,[sessionId])).rows;
        const exportedAt=new Date().toISOString();
        return rows.map(row=>{
          const p=memberMap.get(row.participation_id),r=roundMap.get(row.round_id);
          return {export_version:'decisionlab-tracking-v1',platform_contract_version:1,game_data_version:1,research_id_version:RESEARCH_ID_VERSION,
            exported_at:exportedAt,game_id:session.game_id,...session.data,
            session_id:session.id,session_status:session.status,session_started_at:iso(session.created_at),
            research_id:p?(p.is_bot?`bot_${p.id}`:researchId(p.participant_id,accessKey)):null,
            participation_id:p?.id??null,is_bot:p?.is_bot??null,...p?.data,
            round_id:r?.id??null,round_status:r?.status??null,round_sequence:r?.sequence??null,opened_at:iso(r?.opened_at??null),closed_at:iso(r?.closed_at??null),...r?.data,
            ...(table==='rounds'?{}:{[table==='actions'?'action_id':'event_id']:row.id,received_at:iso(row.received_at)}),...row.data};
        });
      });
    },
  };
}

export function csv(rows) {
  const keys=rows.length?[...new Set(rows.flatMap(Object.keys))]:['export_version','game_id','session_id','research_id','participation_id','round_id'];
  const cell=value=>{
    let text=value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);
    if(typeof value==='string' && /^[\s]*[=+@-]/.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  return '\uFEFF'+[keys.map(cell).join(','),...rows.map(row=>keys.map(key=>cell(row[key])).join(','))].join('\r\n')+'\r\n';
}
