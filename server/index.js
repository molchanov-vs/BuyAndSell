import {loadEnvFile} from './platform/env.js';
import {createGameServer} from './app.js';
import {Bonjour} from 'bonjour-service';
import {execFileSync} from 'node:child_process';
loadEnvFile();
const port=Number(process.env.PORT||3000);
if(process.env.NODE_ENV==='production'&&!/^https:\/\//.test(process.env.PUBLIC_ORIGIN||''))throw new Error('PUBLIC_ORIGIN with HTTPS is required in production.');
let buildId='development';try{buildId=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{}
const runtime=await createGameServer({buildId});
await runtime.listen(port);
console.log(`Buy & Sell: http://localhost:${port}/ · ведущий /teacher · общий экран /dashboard`);
let bonjour;
if(process.env.DISABLE_MDNS!=='1') {
  bonjour=new Bonjour({},()=>console.warn('mDNS unavailable; use direct IP.'));
  bonjour.publish({name:'MindLab Buy and Sell',host:process.env.MDNS_HOST||'mindlab.local',type:'http',port});
}
let closing=false;
async function close(){if(closing)return;closing=true;bonjour?.destroy();await runtime.close();process.exit(0);}
process.on('SIGINT',close);process.on('SIGTERM',close);
