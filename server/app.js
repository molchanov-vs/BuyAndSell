import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import express from 'express';
import http from 'node:http';
import {Server} from 'socket.io';
import {createPlatform} from '@decisionlab/platform';
import {attachBuyAndSellGame} from './games/buy-and-sell/attachBuyAndSellGame.js';
import {getLocalIp} from './platform/network.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

export async function createGameServer(options={}) {
  const app=express(),server=http.createServer(app);
  const publicOrigin=(options.publicOrigin||process.env.PUBLIC_ORIGIN||process.env.PUBLIC_GAME_URL||process.env.MINDLAB_GAME_URL)?.replace(/\/+$/,'');
  const io=new Server(server,{maxHttpBufferSize:32*1024,allowRequest:(req,done)=>{
    const origin=req.headers.origin;
    let allowed=!origin;
    try{allowed ||= new URL(origin).host===req.headers.host || (publicOrigin&&new URL(origin).origin===new URL(publicOrigin).origin);}catch{}
    done(null,Boolean(allowed));
  }});
  const platform=await createPlatform({gameId:'buy-and-sell',...options});
  const game=attachBuyAndSellGame(io,platform,options.aiPartner,options.aiInsights);
  const origin=()=>publicOrigin||`http://${getLocalIp()}:${server.address()?.port||options.port||3000}`;
  platform.install(app,io,{origin,canReload:game.canReload});
  app.use(express.json({limit:'8kb'}));
  app.get('/api/info',(req,res)=>{
    const port=server.address()?.port||3000,localIp=getLocalIp(),mdnsHost=process.env.MDNS_HOST||'mindlab.local';
    const ip=`http://${localIp}:${port}`,mdns=`http://${mdnsHost}:${port}`;
    // Installed FreeKiosk data: pages probe this public endpoint without credentials.
    // Their legacy readiness marker is independent of the actual Bonjour hostname.
    res.set({'Access-Control-Allow-Origin':'null','Cache-Control':'no-store'});
    res.json({name:'Купи-Продай',gameId:'buy-and-sell',mdns:'doroga.local',port,host:req.headers.host,localIp,mdnsHost,
      joinUrl:origin()+'/',teacherUrl:origin()+'/teacher',dashboardUrl:origin()+'/dashboard',
      ipJoinUrl:ip+'/',ipTeacherUrl:ip+'/teacher',ipDashboardUrl:ip+'/dashboard',
      mdnsJoinUrl:mdns+'/',mdnsTeacherUrl:mdns+'/teacher',mdnsDashboardUrl:mdns+'/dashboard'});
  });
  app.get('/api/teacher-hints',async(req,res)=>{
    try{const level=JSON.parse(await readFile(path.join(root,'data/level-1.json'),'utf8'));
      res.json(level.teacherHints||JSON.parse(await readFile(path.join(root,level.teacherHintsFile||'data/level-1-hints.json'),'utf8')));
    }catch{res.json([]);}
  });
  app.get('/api/player-nicknames',async(req,res)=>{const {CYPRUS_NICKNAMES}=await import('@decisionlab/platform/shared/onboarding.js');res.json(CYPRUS_NICKNAMES);});
  app.use('/media',express.static(path.join(root,'media')));
  app.use(express.static(path.join(root,'client/dist')));
  app.get(['/', '/teacher', '/dashboard'],(req,res)=>res.sendFile(path.join(root,'client/dist/index.html')));
  return {app,server,io,platform,game,
    async listen(port=3000,host='0.0.0.0'){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.off('error',reject);resolve();});});return server.address();},
    async close(){await game.close();await new Promise(resolve=>io.close(resolve));await platform.close();},
  };
}
