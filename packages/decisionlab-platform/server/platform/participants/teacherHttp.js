import express from 'express';
import { TEACHER_COOKIE, TEACHER_SESSION_SECONDS, getTeacherToken } from '../teacherAuth.js';

export function cardOrigin({ publicOrigin, localIP, port, hostname }) {
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin without a path, query or credentials.');
    }
    return url.origin;
  }
  // Use the LAN address instead of localhost, which would point at the player's phone.
  const host = localIP || (hostname === '::1' ? '[::1]' : hostname);
  return `http://${host}:${port}`;
}

export function teacherRouter({ auth, store, getCardOrigin, onLogout = () => {}, onCodeReplaced = () => {}, tabletReload, canReloadTablets = () => true, production = process.env.NODE_ENV === 'production' }) {
  const router = express.Router();
  const attempts = new Map();
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: production, path: '/', maxAge: TEACHER_SESSION_SECONDS * 1000 };
  const run = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-MindLab-Client') !== 'teacher') {
      return res.status(403).json({ error: 'Обновите страницу и попробуйте ещё раз.' });
    }
    next();
  });
  router.use(express.json({ limit: '4kb' }));
  router.get('/session', run(async (req, res) => res.json({ authenticated: await auth.authenticate(getTeacherToken(req.headers.cookie)) })));
  router.post('/login', run(async (req, res) => {
    const now = Date.now();
    for (const [ip, entry] of attempts) if (entry.until <= now) attempts.delete(ip);
    const entry = attempts.get(req.ip) || { count: 0, until: now + 15 * 60 * 1000 };
    if (entry.count >= 15) {
      res.set('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
      return res.status(429).json({ error: 'Слишком много попыток. Повторите вход через 15 минут.' });
    }
    entry.count += 1;
    attempts.set(req.ip, entry);
    const token = await auth.login(req.body?.password);
    if (!token) return res.status(401).json({ error: 'Неверный пароль ведущего.' });
    attempts.delete(req.ip);
    const oldToken = getTeacherToken(req.headers.cookie);
    await auth.logout(oldToken);
    onLogout(oldToken);
    res.cookie(TEACHER_COOKIE, token, cookieOptions).json({ authenticated: true });
  }));
  router.post('/logout', run(async (req, res) => {
    const token = getTeacherToken(req.headers.cookie);
    await auth.logout(token);
    onLogout(token);
    const { maxAge, ...clearOptions } = cookieOptions;
    res.clearCookie(TEACHER_COOKIE, clearOptions).json({ ok: true });
  }));
  router.use(run(async (req, res, next) => {
    if (!await auth.authenticate(getTeacherToken(req.headers.cookie))) return res.status(401).json({ error: 'Войдите в панель ведущего заново.' });
    next();
  }));
  router.post('/tablets/reload', run(async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Подтвердите обновление экранов: несохранённый ввод будет потерян.' });
    if (!tabletReload) return res.status(503).json({ error: 'Обновление экранов недоступно. Перезапустите сервер игры.' });
    if (!canReloadTablets()) return res.status(409).json({ error: 'Сейчас идёт раунд. Завершите его, затем обновите экраны планшетов.' });
    res.json(await tabletReload.reload());
  }));
  router.get('/participants', run(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const offset = Number(req.query.offset ?? 0);
    if (search.length > 120 || !Number.isSafeInteger(offset) || offset < 0) return res.status(400).json({ error: 'Проверьте параметры поиска.' });
    res.json(await store.list({ search, offset }));
  }));
  router.param('id', (req, res, next, id) => {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) {
      return res.status(400).json({ error: 'Некорректный ID участника.' });
    }
    req.params.id = id.toLowerCase();
    next();
  });
  const sendCard = async (req, res) => {
    const card = await store.accessCard(req.params.id);
    if (!card) return res.status(404).json({ error: 'Участник не найден.' });
    const origin = getCardOrigin(req);
    res.json({ ...card, origin, loginUrl: card.accessCode ? `${origin}/#access_code=${card.accessCode}` : null });
  };
  router.get('/participants/:id/card', run(sendCard));
  router.post('/participants/:id/card/replace', run(async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Подтвердите замену: прежний код перестанет работать.' });
    if (!await store.replaceAccessCode(req.params.id)) return res.status(404).json({ error: 'Участник не найден.' });
    onCodeReplaced(req.params.id);
    await sendCard(req, res);
  }));
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') return res.status(400).json({ error: 'Не удалось прочитать запрос.' });
    console.error('Teacher request failed:', error.code || 'storage_unavailable');
    res.status(503).json({ error: 'Не удалось загрузить данные. Попробуйте ещё раз.' });
  });
  return router;
}
