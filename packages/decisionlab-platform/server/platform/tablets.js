import express from 'express';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { hashSecret } from './participants/store.js';
import { getSessionToken } from './participants/http.js';
import { getTeacherToken } from './teacherAuth.js';

export const TABLET_COOKIE = 'mindlab_tablet';
export const ONLINE_MS = 35000;
export const BATTERY_FRESH_MS = 90000;
export const tabletToken = (cookie = '') => cookie.split(';').map(p => p.trim()).find(p => p.startsWith(`${TABLET_COOKIE}=`))?.slice(TABLET_COOKIE.length + 1) || '';
export function normalizeTabletNumber(value) {
  if (typeof value !== 'string' || !/^\d{1,3}$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= 1 && n <= 999 ? String(n).padStart(2, '0') : null;
}
// Only a directly connected LAN client can supply an address to the poller.
// Never trust forwarded headers, hostnames, URLs, ports or redirects from clients.
export function tabletIP(value = '') {
  const ip = value.replace(/^::ffff:/, '');
  if (isIP(ip) !== 4) return null;
  const [a, b, , d] = ip.split('.').map(Number);
  return d !== 0 && d !== 255 && (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) ? ip : null;
}

export function createTabletStore(db, { accessKey, now = Date.now, fetchBattery = fetch } = {}) {
  const started = now();
  let polling = null;
  const seal = (key, id) => {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', accessKey, nonce);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
    return [nonce, cipher.getAuthTag(), body].map(v => v.toString('hex')).join('.');
  };
  const unseal = (value, id) => {
    const [nonce, tag, body] = value.split('.').map(v => Buffer.from(v, 'hex'));
    const cipher = createDecipheriv('aes-256-gcm', accessKey, nonce);
    cipher.setAAD(Buffer.from(id)); cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(body), cipher.final()]).toString('utf8');
  };
  async function identify(token) {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return (await db.query('SELECT * FROM tablets WHERE token_hash = $1', [hashSecret(token)])).rows[0] || null;
  }
  async function pollOne(row) {
    if (!tabletIP(row.ip)) return;
    let error = null;
    let battery;
    try {
      const response = await fetchBattery(`http://${row.ip}:8080/api/battery`, {
        headers: { 'X-Api-Key': unseal(row.api_key, row.id) },
        signal: AbortSignal.timeout(4000), redirect: 'error',
      });
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'auth' : 'unavailable');
      const payload = await response.json();
      battery = payload?.success === true ? payload.data : null;
      if (!Number.isInteger(battery?.level) || battery.level < 0 || battery.level > 100 || typeof battery.charging !== 'boolean') throw new Error('invalid');
    } catch (failure) { error = ['auth', 'invalid'].includes(failure.message) ? failure.message : 'unavailable'; }
    // Do not apply a response from a previous address or key after reconfiguration.
    if (error) await db.query('UPDATE tablets SET battery_error = $2 WHERE id = $1 AND ip = $3 AND api_key = $4', [row.id, error, row.ip, row.api_key]);
    else await db.query(`UPDATE tablets SET battery_level = $2, battery_charging = $3, battery_at = $4, battery_error = NULL
      WHERE id = $1 AND ip = $5 AND api_key = $6`, [row.id, battery.level, battery.charging, new Date(now()), row.ip, row.api_key]);
  }
  return {
    identify,
    async enroll({ token, number, ip, apiKey, recover = false }) {
      number = normalizeTabletNumber(number);
      if (!number) throw Object.assign(new Error('Введите номер от 01 до 999.'), { status: 400 });
      if (apiKey !== undefined && (typeof apiKey !== 'string' || !/^[\x21-\x7e]{16,128}$/.test(apiKey))) {
        throw Object.assign(new Error('Ключ FreeKiosk: от 16 до 128 латинских символов без пробелов.'), { status: 400 });
      }
      try {
        return await db.transaction(async tx => {
          let existing = /^[a-f0-9]{64}$/.test(token) ? (await tx.query('SELECT * FROM tablets WHERE token_hash = $1 FOR UPDATE', [hashSecret(token)])).rows[0] : null;
          let recovered = false;
          if (!existing && recover) {
            const reserved = (await tx.query('SELECT * FROM tablets WHERE number = $1 FOR UPDATE', [number])).rows[0];
            // Recovery also requires the teacher password at the HTTP boundary.
            // Never reclaim a label using only its number or a client-supplied IP.
            if (!reserved || !apiKey || !tabletIP(ip) || reserved.ip !== tabletIP(ip)
                || !timingSafeEqual(Buffer.from(hashSecret(apiKey)), Buffer.from(hashSecret(unseal(reserved.api_key, reserved.id))))) {
              throw Object.assign(new Error('Не подтверждена прежняя привязка этого планшета. Номер не изменён.'), { status: 403 });
            }
            existing = reserved;
            recovered = true;
          }
          const id = existing?.id || randomUUID();
          const secret = existing && !recovered ? token : randomBytes(32).toString('hex');
          const key = apiKey || (existing ? unseal(existing.api_key, id) : randomBytes(24).toString('hex'));
          if (recovered) await tx.query('UPDATE tablets SET token_hash = $2, participant_id = NULL, last_seen = NULL WHERE id = $1', [id, hashSecret(secret)]);
          if (existing) await tx.query(`UPDATE tablets SET number = $2, api_key = $3, ip = $4::varchar,
            battery_level = CASE WHEN ip = $4::varchar AND $5 = false THEN battery_level ELSE NULL END,
            battery_at = CASE WHEN ip = $4::varchar AND $5 = false THEN battery_at ELSE NULL END,
            battery_error = NULL WHERE id = $1`, [id, number, seal(key, id), tabletIP(ip), Boolean(apiKey)]);
          else await tx.query('INSERT INTO tablets (id, number, token_hash, api_key, ip) VALUES ($1,$2,$3,$4,$5)',
            [id, number, hashSecret(secret), seal(key, id), tabletIP(ip)]);
          return { id, number, token: secret, apiKey: key };
        });
      } catch (error) {
        if (error.code === '23505') throw Object.assign(new Error(`Номер ${number} уже занят другим планшетом. Выберите другой номер.`), { status: 409 });
        throw error;
      }
    },
    async heartbeat(token, { ip, participantId }) {
      const tablet = await identify(token);
      if (!tablet) return null;
      const address = tabletIP(ip);
      await db.query(`UPDATE tablets SET last_seen = $2, participant_id = $3, ip = $4::varchar,
        battery_at = CASE WHEN ip = $4::varchar THEN battery_at ELSE NULL END,
        battery_level = CASE WHEN ip = $4::varchar THEN battery_level ELSE NULL END WHERE id = $1`,
      [tablet.id, new Date(now()), participantId || null, address]);
      return { number: tablet.number };
    },
    async list() {
      const rows = (await db.query(`SELECT t.*, p.nickname, d.first_name
        FROM tablets t LEFT JOIN participants p ON p.id = t.participant_id
        LEFT JOIN participant_private d ON d.participant_id = t.participant_id ORDER BY t.number::integer`)).rows;
      return rows.map(row => {
        const online = Boolean(row.last_seen && +new Date(row.last_seen) >= started && now() - new Date(row.last_seen) <= ONLINE_MS);
        return { id: row.id, number: row.number, online, lastSeen: row.last_seen, ip: row.ip,
          participant: row.participant_id ? { id: row.participant_id, firstName: row.first_name, nickname: row.nickname } : null,
          battery: { level: row.battery_level, charging: row.battery_charging, updatedAt: row.battery_at,
            stale: Boolean(row.battery_error) || !row.battery_at || now() - new Date(row.battery_at) > BATTERY_FRESH_MS,
            error: row.battery_error },
        };
      });
    },
    async key(number) {
      const row = (await db.query('SELECT id, api_key FROM tablets WHERE number = $1', [number])).rows[0];
      return row ? unseal(row.api_key, row.id) : null;
    },
    poll() {
      if (polling) return polling;
      polling = (async () => {
        const rows = (await db.query('SELECT id, ip, api_key FROM tablets WHERE ip IS NOT NULL')).rows;
        for (let i = 0; i < rows.length; i += 8) await Promise.all(rows.slice(i, i + 8).map(pollOne));
      })().finally(() => { polling = null; });
      return polling;
    },
  };
}

export function tabletRouter({ store, participants, auth, production = process.env.NODE_ENV === 'production' }) {
  const router = express.Router();
  const attempts = new Map();
  const run = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-MindLab-Client') !== 'tablet') return res.status(403).json({ error: 'Обновите страницу.' });
    next();
  });
  router.use(express.json({ limit: '2kb' }));
  router.get('/me', run(async (req, res) => {
    const row = await store.identify(tabletToken(req.headers.cookie));
    res.json({ number: row?.number || null });
  }));
  router.post('/enroll', run(async (req, res) => {
    const now = Date.now();
    for (const [ip, entry] of attempts) if (entry.until <= now) attempts.delete(ip);
    const entry = attempts.get(req.ip) || { count: 0, until: now + 15 * 60000 };
    if (entry.count >= 15) return res.status(429).json({ error: 'Слишком много попыток. Повторите через 15 минут.' });
    entry.count++; attempts.set(req.ip, entry);
    if (!auth.verifyPassword(req.body?.password)) return res.status(401).json({ error: 'Неверный пароль ведущего.' });
    attempts.delete(req.ip);
    const result = await store.enroll({ token: tabletToken(req.headers.cookie), number: req.body?.number,
      ip: req.socket.remoteAddress, apiKey: req.body?.apiKey, recover: req.body?.recover === true });
    res.cookie(TABLET_COOKIE, result.token, { httpOnly: true, sameSite: 'strict', secure: production, path: '/', maxAge: 400 * 24 * 60 * 60 * 1000 });
    res.json({ number: result.number, apiKey: result.apiKey });
  }));
  router.post('/heartbeat', run(async (req, res) => {
    if (typeof req.body?.confirmed !== 'boolean') return res.status(400).json({ error: 'Некорректное состояние планшета.' });
    const participant = req.body.confirmed ? await participants.authenticate(getSessionToken(req.headers.cookie)) : null;
    const result = await store.heartbeat(tabletToken(req.headers.cookie), { ip: req.socket.remoteAddress, participantId: participant?.id });
    res.json({ number: result?.number || null });
  }));
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status || (error.type ? 400 : 503)).json({ error: error.status ? error.message : 'Не удалось сохранить настройки планшета. Попробуйте ещё раз.' });
  });
  return router;
}

export function teacherTabletsRouter({ store, auth }) {
  const router = express.Router();
  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!await auth.authenticate(getTeacherToken(req.headers.cookie))) return res.status(401).json({ error: 'Войдите в панель ведущего заново.' });
      next();
    } catch (error) { next(error); }
  });
  router.get('/', async (req, res, next) => {
    try { res.json({ tablets: await store.list(), serverTime: new Date().toISOString() }); } catch (error) { next(error); }
  });
  router.get('/:number/key', async (req, res, next) => {
    try {
      const apiKey = await store.key(normalizeTabletNumber(req.params.number) || '');
      if (!apiKey) return res.status(404).json({ error: 'Планшет не найден.' });
      res.json({ apiKey });
    } catch (error) { next(error); }
  });
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(503).json({ error: 'Не удалось загрузить планшеты.' });
  });
  return router;
}
