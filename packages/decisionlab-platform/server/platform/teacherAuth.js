import { randomBytes, timingSafeEqual } from 'node:crypto';
import { hashSecret } from './participants/store.js';

export const TEACHER_COOKIE = 'mindlab_teacher';
export const TEACHER_SESSION_SECONDS = 8 * 60 * 60;
export function getTeacherPassword() {
  const password = process.env.TEACHER_PASSWORD;
  if (process.env.NODE_ENV === 'production' && (!password || password === '1357' || password.length < 12)) {
    throw new Error('Set TEACHER_PASSWORD to a unique password of at least 12 characters in production.');
  }
  return password || '1357';
}
export function getTeacherToken(cookie = '') {
  const pair = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${TEACHER_COOKIE}=`));
  return pair ? pair.slice(TEACHER_COOKIE.length + 1) : '';
}

export function createTeacherAuth(db, password = getTeacherPassword()) {
  const expected = Buffer.from(hashSecret(password), 'hex');
  const verifyPassword = value => typeof value === 'string' && timingSafeEqual(expected, Buffer.from(hashSecret(value), 'hex'));
  return {
    verifyPassword,
    async login(value) {
      if (!verifyPassword(value)) return null;
      const token = randomBytes(32).toString('hex');
      await db.query(`INSERT INTO teacher_sessions (token_hash, expires_at)
        VALUES ($1, CURRENT_TIMESTAMP + INTERVAL '8 hours')`, [hashSecret(token)]);
      return token;
    },
    async authenticate(token) {
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
      const result = await db.query('SELECT token_hash FROM teacher_sessions WHERE token_hash = $1 AND expires_at > CURRENT_TIMESTAMP', [hashSecret(token)]);
      return result.rows.length === 1;
    },
    async logout(token) { await db.query('DELETE FROM teacher_sessions WHERE token_hash = $1', [hashSecret(token)]); },
    async cleanup() { await db.query('DELETE FROM teacher_sessions WHERE expires_at <= CURRENT_TIMESTAMP'); },
  };
}

export function attachTeacherSession(socket, auth, onJoined) {
  const token = getTeacherToken(socket.handshake.headers.cookie);
  socket.data.teacherTokenHash = token ? hashSecret(token) : null;
  socket.use(async ([event], next) => {
    if (event !== 'join_as_teacher' && !socket.rooms.has('teachers')) {
      if (event.startsWith('teacher_') || event === 'set_act') {
        socket.emit('teacher_auth_error', { message: 'Войдите в панель ведущего заново.' });
        return;
      }
      return next();
    }
    try {
      if (await auth.authenticate(token)) return next();
    } catch (_) { /* Deny access if the session store is unavailable. */ }
    socket.leave('teachers');
    socket.emit('teacher_auth_error', { message: 'Войдите в панель ведущего заново.' });
  });
  socket.on('join_as_teacher', () => { socket.join('teachers'); onJoined(); });
}

export function disconnectTeacherSession(io, token) {
  const tokenHash = hashSecret(token);
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.teacherTokenHash === tokenHash) socket.disconnect(true);
  }
}
