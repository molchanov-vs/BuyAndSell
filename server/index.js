import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import http from 'node:http';
import { createRequire } from 'node:module';
import { Server } from 'socket.io';
import { Bonjour } from 'bonjour-service';
import { attachBuyAndSellGame } from './games/buy-and-sell/attachBuyAndSellGame.js';
import { getLocalIp } from './platform/network.js';
import { loadEnvFile } from './platform/env.js';

const require = createRequire(import.meta.url);
const nicknames = require('../data/player-nicknames.json');
const level = require('../data/level-1.json');
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
loadEnvFile(path.resolve(rootDir, '.env'));
const port = Number(process.env.PORT || 3000);
const mdnsHost = process.env.MDNS_HOST || 'mindlab.local';
const disableMdns = process.env.DISABLE_MDNS === '1';
const publicBaseUrl = normalizeBaseUrl(process.env.PUBLIC_GAME_URL || process.env.MINDLAB_GAME_URL);

function normalizeBaseUrl(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');
  return trimmed || null;
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true
  }
});

app.use(express.json());

app.get('/api/info', (req, res) => {
  const host = req.headers.host || `localhost:${port}`;
  const localIp = getLocalIp();
  const mdnsBaseUrl = `http://${mdnsHost}:${port}`;
  const ipBaseUrl = `http://${localIp}:${port}`;
  const joinBaseUrl = publicBaseUrl || ipBaseUrl;
  res.json({
    name: level.title,
    port,
    host,
    localIp,
    joinUrl: `${joinBaseUrl}/`,
    teacherUrl: `${joinBaseUrl}/teacher`,
    dashboardUrl: `${joinBaseUrl}/dashboard`,
    ipJoinUrl: `${ipBaseUrl}/`,
    ipTeacherUrl: `${ipBaseUrl}/teacher`,
    ipDashboardUrl: `${ipBaseUrl}/dashboard`,
    mdnsJoinUrl: `${mdnsBaseUrl}/`,
    mdnsTeacherUrl: `${mdnsBaseUrl}/teacher`,
    mdnsDashboardUrl: `${mdnsBaseUrl}/dashboard`,
    mdnsHost
  });
});

app.get('/api/teacher-hints', (req, res) => {
  if (Array.isArray(level.teacherHints)) {
    res.json(level.teacherHints);
    return;
  }

  try {
    const hintsPath = path.resolve(rootDir, level.teacherHintsFile || 'data/level-1-hints.json');
    const hints = JSON.parse(fs.readFileSync(hintsPath, 'utf8'));
    res.json(Array.isArray(hints) ? hints : []);
  } catch {
    res.json([]);
  }
});

app.get('/api/player-nicknames', (req, res) => {
  res.json(nicknames);
});

const clientDist = path.join(rootDir, 'client', 'dist');
const mediaDir = path.join(rootDir, 'media');
app.use('/media', express.static(mediaDir));
app.use(express.static(clientDist));
app.get(['/', '/teacher', '/dashboard'], (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

attachBuyAndSellGame(io);

server.listen(port, '0.0.0.0', () => {
  console.log(`Buy & Sell classroom game: http://localhost:${port}`);
  if (publicBaseUrl) {
    console.log(`Student URL: ${publicBaseUrl}/`);
  }
  console.log(`Fallback IP URL: http://${getLocalIp()}:${port}/`);
  if (disableMdns) {
    console.log('mDNS discovery is disabled. Use the fallback IP URL from student devices.');
  } else {
    console.log(`Local network URL: http://${mdnsHost}:${port}/`);
  }
});

if (!disableMdns) {
  try {
    const bonjour = new Bonjour({}, (error) => {
      console.warn('mDNS discovery is unavailable:', error.message);
    });
    bonjour.publish({ name: 'MindLab Buy and Sell', host: mdnsHost, type: 'http', port });
    process.on('exit', () => bonjour.destroy());
  } catch (error) {
    console.warn('mDNS discovery is unavailable:', error.message);
  }
}
