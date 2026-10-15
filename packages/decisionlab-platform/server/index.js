import express from 'express';
import { hostname } from 'node:os';
import { openDatabase, migrateDatabase } from './platform/participants/database.js';
import { loadAccessKey } from './platform/participants/accessCodes.js';
import { createParticipantStore } from './platform/participants/store.js';
import { participantRouter, getSessionToken } from './platform/participants/http.js';
import { createTeacherAuth, getTeacherToken } from './platform/teacherAuth.js';
import { teacherRouter } from './platform/participants/teacherHttp.js';
import { createTabletStore, tabletRouter, teacherTabletsRouter } from './platform/tablets.js';
import { createTabletReload } from './platform/tabletReload.js';
import { createTrackingStore, csv } from './tracking/store.js';
export { createCoordinator } from './tracking/coordinator.js';
export { openDatabase, migrateDatabase, getSessionToken, getTeacherToken };

export async function createPlatform({gameId,serverId=process.env.TRACKING_SERVER_ID||`${hostname()}:${process.env.PORT||3000}`,
  databaseOptions={},accessKey,teacherPassword,buildId='development'}={}) {
  if(!gameId) throw new Error('gameId required');
  const db=await openDatabase(databaseOptions);
  try {
    if(!accessKey && (databaseOptions.url||process.env.DATABASE_URL) && !process.env.PARTICIPANT_ACCESS_KEY)
      throw new Error('Set the existing PARTICIPANT_ACCESS_KEY when connecting to PostgreSQL; never generate a new key for a shared registry.');
    const key=accessKey||await loadAccessKey({directory:databaseOptions.directory});
    await migrateDatabase(db);
    const participants=createParticipantStore(db,{accessKey:key});
    const auth=createTeacherAuth(db,teacherPassword);
    const tracking=createTrackingStore(db,{accessKey:key,gameId,serverId});
    await tracking.initialize();
    const tablets=createTabletStore(db,{accessKey:key});
    let poll;
    return {db,participants,auth,tracking,buildId,
      install(app,io,{origin,canReload=()=>false}={}) {
        const disconnectToken=(token,teacher=false)=>{
          if(!token)return;
          for(const s of io.sockets.sockets.values()) if((teacher?getTeacherToken:getSessionToken)(s.handshake.headers.cookie)===token) s.disconnect(true);
        };
        const reload=createTabletReload(io);
        app.use('/api/participants',participantRouter({store:participants,onLogout:token=>disconnectToken(token)}));
        app.use('/api/tablets',tabletRouter({store:tablets,participants,auth}));
        app.use('/api/teacher/tablets',teacherTabletsRouter({store:tablets,auth}));
        app.use('/api/teacher',teacherRouter({auth,store:participants,getCardOrigin:()=>origin(),tabletReload:reload,
          canReloadTablets:canReload,onLogout:token=>disconnectToken(token,true),
          onCodeReplaced:id=>{for(const s of io.sockets.sockets.values()) if(s.data.participantId===id) s.disconnect(true);}}));
        const archive=express.Router();
        archive.use(async(req,res,next)=>{
          res.set('Cache-Control','no-store');
          try {if(!await auth.authenticate(getTeacherToken(req.headers.cookie))) return res.status(401).json({error:'Войдите в панель ведущего.'});next();}
          catch {res.status(503).json({error:'Хранилище недоступно.'});}
        });
        archive.get('/',async(req,res,next)=>{
          try {
            const offset=Number(req.query.offset||0);
            if(!Number.isSafeInteger(offset)||offset<0) return res.status(400).json({error:'Некорректная страница.'});
            for(const k of ['from','to']) if(req.query[k]&&!Number.isFinite(Date.parse(req.query[k]))) return res.status(400).json({error:'Некорректная дата.'});
            res.json({sessions:await tracking.list({gameId:req.query.gameId,offset,status:req.query.status,from:req.query.from,to:req.query.to}),offset,limit:50});
          } catch(e){next(e);}
        });
        archive.param('id',(req,res,next,id)=>/^[0-9a-f-]{36}$/i.test(id)?next():res.status(400).json({error:'Некорректный ID.'}));
        archive.get('/:id/export',async(req,res,next)=>{
          try {
            const table=req.query.table||'rounds';if(!['rounds','actions','events'].includes(table)) return res.status(400).json({error:'Неизвестная таблица.'});
            const rows=await tracking.exportRows(req.params.id,table);if(!rows) return res.status(404).json({error:'Занятие не найдено.'});
            res.type('text/csv').attachment(`${gameId}-${req.params.id}-${table}.csv`).send(csv(rows));
          }catch(e){next(e);}
        });
        archive.get('/:id/private-observations',async(req,res,next)=>{
          try{res.json({observations:await tracking.privateObservations(req.params.id)});}catch(e){next(e);}
        });
        archive.get('/:id',async(req,res,next)=>{
          try{const rows=await tracking.exportRows(req.params.id);if(!rows)return res.status(404).json({error:'Занятие не найдено.'});res.json({rows});}catch(e){next(e);}
        });
        archive.use((e,req,res,next)=>res.status(503).json({error:'Не удалось загрузить архив.'}));
        app.use('/api/teacher/game-data',archive);
        poll=setInterval(()=>Promise.all([tablets.poll(),participants.cleanup(),auth.cleanup()]).catch(()=>{}),30000);poll.unref();
      },
      async close(){clearInterval(poll);await db.close();},
    };
  } catch(error){await db.close();throw error;}
}
