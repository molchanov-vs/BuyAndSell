import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PROFILE_VERSION } from '../../../shared/onboarding.js';
import { createAccessCodec } from './accessCodes.js';

export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const hashSecret = (secret) => createHash('sha256').update(secret).digest('hex');
export const normalizeAccessCode = (value) => typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : '';
const profile = (row) => row ? { id: row.id, nickname: row.nickname } : null;
const formatCode = (code) => code.match(/.{4}/g).join('-');
const cardProfile = (row) => ({ id: row.id, nickname: row.nickname, firstName: row.first_name });

export function createParticipantStore(db, { accessKey, generateManualCode = () => String(randomInt(100_000_000)).padStart(8, '0') }) {
  const codec = createAccessCodec(accessKey);
  const manualHash = (code) => createHmac('sha256', accessKey).update(`manual-code:v1:${code}`).digest('hex');
  const formatManual = (code) => `${code.slice(0, 4)} ${code.slice(4)}`;
  // Call while holding the participant_access row lock (or during registration).
  async function ensureManualCode(tx, id) {
    const existing = await tx.query('SELECT encrypted_code FROM participant_manual_codes WHERE participant_id = $1 AND revoked_at IS NULL', [id]);
    if (existing.rows[0]) return formatManual(codec.decrypt(existing.rows[0].encrypted_code, `${id}:manual`));
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = generateManualCode();
      if (!/^\d{8}$/.test(code)) throw new Error('Invalid generated manual code.');
      const inserted = await tx.query(`INSERT INTO participant_manual_codes (code_hash, participant_id, encrypted_code)
        VALUES ($1, $2, $3) ON CONFLICT (code_hash) DO NOTHING RETURNING code_hash`,
      [manualHash(code), id, codec.encrypt(code, `${id}:manual`)]);
      if (inserted.rows[0]) return formatManual(code);
    }
    throw new Error('Could not allocate a unique manual code.');
  }
  async function createSession(tx, participantId) {
    const token = randomBytes(32).toString('hex');
    await tx.query(`INSERT INTO participant_sessions (token_hash, participant_id, expires_at)
      VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '7 days')`, [hashSecret(token), participantId]);
    return token;
  }
  return {
    async registrationOwner(registrationId) {
      const op = (await db.query('SELECT result FROM platform_registration_operations WHERE id=$1 AND expires_at>CURRENT_TIMESTAMP', [hashSecret(registrationId)])).rows[0];
      return op?.result ? JSON.parse(codec.decrypt(op.result, `registration:${hashSecret(registrationId)}`)).participant.id : null;
    },
    async register(data, registrationId) {
      const id = randomUUID();
      const code = randomBytes(12).toString('hex').toUpperCase();
      return db.transaction(async (tx) => {
        const requestHash = registrationId ? hashSecret(registrationId) : null;
        const digest = createHmac('sha256', accessKey).update(JSON.stringify(data)).digest('hex');
        if (requestHash) {
          await tx.query('INSERT INTO platform_registration_operations (id, digest) VALUES ($1,$2) ON CONFLICT DO NOTHING', [requestHash,digest]);
          const op = (await tx.query('SELECT *, expires_at > CURRENT_TIMESTAMP AS valid FROM platform_registration_operations WHERE id=$1 FOR UPDATE', [requestHash])).rows[0];
          if (op.digest !== digest || !op.valid) throw Object.assign(new Error('Registration request conflict'), {status:409});
          if (op.result) {
            const saved = JSON.parse(codec.decrypt(op.result, `registration:${requestHash}`));
            const active = await tx.query('SELECT 1 FROM participant_sessions WHERE token_hash=$1 AND expires_at>CURRENT_TIMESTAMP', [hashSecret(saved.token)]);
            if (!active.rows.length) throw Object.assign(new Error('Registration expired'), {status:409});
            return saved;
          }
        }
        await tx.query('INSERT INTO participants (id, nickname, profile_version) VALUES ($1, $2, $3)', [id, data.nickname, PROFILE_VERSION]);
        await tx.query(`INSERT INTO participant_private (participant_id, first_name, birth_year)
          VALUES ($1, $2, $3)`, [id, data.firstName, data.birthYear]);
        await tx.query('INSERT INTO participant_access (participant_id, code_hash, encrypted_code) VALUES ($1, $2, $3)',
          [id, hashSecret(code), codec.encrypt(code, id)]);
        const manualCode = await ensureManualCode(tx, id);
        const token = await createSession(tx, id);
        const result = { participant: { id, nickname: data.nickname }, token, accessCode: formatCode(code), manualCode };
        if (requestHash) await tx.query('UPDATE platform_registration_operations SET result=$2 WHERE id=$1', [requestHash,codec.encrypt(JSON.stringify(result), `registration:${requestHash}`)]);
        return result;
      });
    },
    async login(value) {
      const code = normalizeAccessCode(value);
      const manual = /^\d{8}$/.test(code);
      if (!manual && !/^[A-F0-9]{24}$/.test(code)) return null;
      return db.transaction(async (tx) => {
        const result = manual
          ? await tx.query(`SELECT p.id, p.nickname FROM participants p
              JOIN participant_access a ON a.participant_id = p.id
              JOIN participant_manual_codes m ON m.participant_id = p.id
              WHERE m.code_hash = $1 AND m.revoked_at IS NULL FOR UPDATE OF a, m`, [manualHash(code)])
          : await tx.query(`SELECT p.id, p.nickname FROM participants p
              JOIN participant_access a ON a.participant_id = p.id WHERE a.code_hash = $1 FOR UPDATE OF a`, [hashSecret(code)]);
        const participant = profile(result.rows[0]);
        if (!participant) return null;
        // Older profiles stored only a hash; a verified login can safely enable reprinting.
        if (!manual) await tx.query('UPDATE participant_access SET encrypted_code = $2 WHERE participant_id = $1 AND encrypted_code IS NULL',
          [participant.id, codec.encrypt(code, participant.id)]);
        const token = await createSession(tx, participant.id);
        return { participant, token };
      });
    },
    async authenticate(token) {
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
      const result = await db.query(`SELECT p.id, p.nickname FROM participants p
        JOIN participant_sessions s ON s.participant_id = p.id
        WHERE s.token_hash = $1 AND s.expires_at > CURRENT_TIMESTAMP`, [hashSecret(token)]);
      return profile(result.rows[0]);
    },
    async logout(token) {
      if (typeof token === 'string') await db.query('DELETE FROM participant_sessions WHERE token_hash = $1', [hashSecret(token)]);
    },
    async updateNickname(id, nickname) {
      const result = await db.query('UPDATE participants SET nickname = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, nickname', [id, nickname]);
      return profile(result.rows[0]);
    },
    async list({ search = '', offset = 0, limit = 50 } = {}) {
      const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      const where = `FROM participants p JOIN participant_private d ON d.participant_id = p.id
        LEFT JOIN participant_manual_codes m ON m.participant_id = p.id AND m.revoked_at IS NULL
        WHERE concat_ws(' ', d.first_name, p.nickname, p.id::text) ILIKE $1`;
      const total = Number((await db.query(`SELECT count(*) ${where}`, [pattern])).rows[0].count);
      const result = await db.query(`SELECT p.id, p.nickname, p.created_at, d.first_name,
        d.birth_year, m.encrypted_code AS manual_encrypted_code
        ${where} ORDER BY p.created_at DESC, p.id DESC LIMIT $2 OFFSET $3`, [pattern, limit, offset]);
      return { total, offset, limit, participants: result.rows.map((row) => ({
        ...cardProfile(row), birthYear: row.birth_year, createdAt: row.created_at,
        manualCode: row.manual_encrypted_code ? formatManual(codec.decrypt(row.manual_encrypted_code, `${row.id}:manual`)) : null,
      })) };
    },
    async accessCard(id) {
      return db.transaction(async (tx) => {
        const result = await tx.query(`SELECT p.id, p.nickname, d.first_name, a.encrypted_code
          FROM participants p JOIN participant_private d ON d.participant_id = p.id
          JOIN participant_access a ON a.participant_id = p.id WHERE p.id = $1 FOR UPDATE OF a`, [id]);
        const row = result.rows[0];
        if (!row) return null;
        return {
          participant: cardProfile(row),
          accessCode: row.encrypted_code ? formatCode(codec.decrypt(row.encrypted_code, id)) : null,
          manualCode: row.encrypted_code ? await ensureManualCode(tx, id) : null,
        };
      });
    },
    async replaceAccessCode(id) {
      // Explicit replacement only: viewing/reprinting a card never changes its code.
      return db.transaction(async (tx) => {
        const code = randomBytes(12).toString('hex').toUpperCase();
        const result = await tx.query(`UPDATE participant_access SET code_hash = $2, encrypted_code = $3
          WHERE participant_id = $1 RETURNING participant_id`, [id, hashSecret(code), codec.encrypt(code, id)]);
        if (!result.rows[0]) return false;
        await tx.query('UPDATE participant_manual_codes SET revoked_at = CURRENT_TIMESTAMP WHERE participant_id = $1 AND revoked_at IS NULL', [id]);
        await ensureManualCode(tx, id);
        await tx.query('DELETE FROM participant_sessions WHERE participant_id = $1', [id]);
        return true;
      });
    },
    async cleanup() {
      await db.query('DELETE FROM participant_sessions WHERE expires_at <= CURRENT_TIMESTAMP');
      await db.query('DELETE FROM platform_registration_operations WHERE expires_at <= CURRENT_TIMESTAMP');
    },
  };
}
