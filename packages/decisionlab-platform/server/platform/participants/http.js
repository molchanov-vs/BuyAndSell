import express from 'express';
import { validateProfile, validateNickname } from '../../../shared/onboarding.js';
import { SESSION_SECONDS, normalizeAccessCode } from './store.js';

export const COOKIE_NAME = 'mindlab_participant';
export function getSessionToken(cookie = '') {
  const pair = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return pair ? pair.slice(COOKIE_NAME.length + 1) : '';
}

export function participantRouter({ store, onLogout = () => {}, production = process.env.NODE_ENV === 'production', clock = Date.now }) {
  const router = express.Router();
  const attempts = new Map();
  const manualAttempts = new Map();
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: production, path: '/', maxAge: SESSION_SECONDS * 1000 };
  const run = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-MindLab-Client') !== 'onboarding') {
      return res.status(403).json({ error: 'Обновите страницу и попробуйте ещё раз.' });
    }
    next();
  });
  router.use(express.json({ limit: '8kb' }));
  const limit = (req, res, next) => {
    const now = Date.now();
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const key = `${req.ip}:${req.path}`;
    const entry = attempts.get(key) || { count: 0, until: now + 15 * 60 * 1000 };
    entry.count += 1;
    attempts.set(key, entry);
    if (entry.count > 200) {
      res.set('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
      return res.status(429).json({ error: 'Слишком много попыток. Попробуйте немного позже.' });
    }
    next();
  };
  const authenticate = async (req, res) => {
    const participant = await store.authenticate(getSessionToken(req.headers.cookie));
    if (!participant) res.status(401).json({ error: 'Войдите в профиль по персональному коду.' });
    return participant;
  };

  router.get('/me', run(async (req, res) => {
    res.json({ participant: await store.authenticate(getSessionToken(req.headers.cookie)) });
  }));
  router.post('/register', limit, run(async (req, res) => {
    const existing = await store.authenticate(getSessionToken(req.headers.cookie));
    const registrationId = req.body?.registrationId;
    if (!/^[a-f0-9]{64}$/.test(registrationId || '')) return res.status(400).json({error:'Обновите форму регистрации.'});
    if (existing) {
      const saved = await store.registrationOwner(registrationId);
      if (saved !== existing.id) return res.status(409).json({error:'Сначала выйдите из текущего профиля.'});
    }
    const validation = validateProfile(req.body);
    if (!validation.valid) return res.status(400).json({ error: 'Проверьте поля анкеты.', fields: validation.errors });
    const { participant, token, accessCode, manualCode } = await store.register(validation.data, registrationId);
    if (existing && existing.id !== participant.id) return res.status(409).json({error:'Сначала выйдите из текущего профиля.'});
    res.cookie(COOKIE_NAME, token, cookieOptions).status(201).json({ participant, accessCode, manualCode });
  }));
  router.post('/login', limit, run(async (req, res) => {
    // QR secrets keep their own route through this handler even after a manual-code lockout.
    const isQrSecret = /^[A-F0-9]{24}$/.test(normalizeAccessCode(req.body?.accessCode));
    let reservation;
    if (!isQrSecret) {
      const now = clock();
      for (const [ip, entry] of manualAttempts) if (entry.until <= now) manualAttempts.delete(ip);
      reservation = manualAttempts.get(req.ip) || { count: 0, until: now + 15 * 60 * 1000 };
      if (reservation.count >= 10) {
        res.set('Retry-After', String(Math.ceil((reservation.until - now) / 1000)));
        return res.status(429).json({ error: 'Слишком много ошибок в коде. Войдите по QR или повторите через 15 минут.' });
      }
      // Reserve before awaiting the database so simultaneous requests cannot bypass the limit.
      reservation.count++;
      manualAttempts.set(req.ip, reservation);
    }
    let result;
    try { result = await store.login(req.body?.accessCode); }
    catch (error) { if (reservation) reservation.count--; throw error; }
    if (result && reservation) reservation.count--;
    if (!result) return res.status(401).json({ error: 'Код не найден. Проверьте его и попробуйте ещё раз.' });
    const oldToken = getSessionToken(req.headers.cookie);
    await store.logout(oldToken);
    onLogout(oldToken);
    res.cookie(COOKIE_NAME, result.token, cookieOptions).json({ participant: result.participant });
  }));
  router.patch('/me/nickname', run(async (req, res) => {
    const participant = await authenticate(req, res);
    if (!participant) return;
    const { nickname, error } = validateNickname(req.body?.nickname);
    if (error) return res.status(400).json({ error, fields: { nickname: error } });
    res.json({ participant: await store.updateNickname(participant.id, nickname) });
  }));
  router.post('/logout', run(async (req, res) => {
    const token = getSessionToken(req.headers.cookie);
    await store.logout(token);
    onLogout(token);
    const { maxAge, ...clearOptions } = cookieOptions;
    res.clearCookie(COOKIE_NAME, clearOptions).json({ ok: true });
  }));
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(400).json({ error: 'Не удалось прочитать анкету. Проверьте введённые данные.' });
    }
    if (error.status === 409) return res.status(409).json({error:'Эта отправка уже завершена или изменена. Обновите форму.'});
    console.error('Profile request failed:', error.code || 'database_unavailable');
    res.status(503).json({ error: 'Не удалось связаться с хранилищем профилей. Попробуйте ещё раз.' });
  });
  return router;
}
