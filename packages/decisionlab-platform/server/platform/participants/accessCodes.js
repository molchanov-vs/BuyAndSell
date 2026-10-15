import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultDirectory } from './database.js';

// Keep the encryption key outside the database and back it up separately.
export async function loadAccessKey({
  key = process.env.PARTICIPANT_ACCESS_KEY,
  directory = process.env.PROFILE_DATA_DIR || defaultDirectory,
  production = process.env.NODE_ENV === 'production',
} = {}) {
  if (!key) {
    if (production) throw new Error('PARTICIPANT_ACCESS_KEY is required in production (64 hex characters).');
    const file = `${path.resolve(directory)}.access-key`;
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    try { key = (await readFile(file, 'utf8')).trim(); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try { await writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); }
      catch (writeError) { if (writeError.code !== 'EEXIST') throw writeError; }
      key = (await readFile(file, 'utf8')).trim();
    }
  }
  if (!/^[a-fA-F0-9]{64}$/.test(key)) throw new Error('PARTICIPANT_ACCESS_KEY must contain 64 hex characters.');
  return Buffer.from(key, 'hex');
}

export function createAccessCodec(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('A 256-bit access-code key is required.');
  return {
    encrypt(code, participantId) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(Buffer.from(participantId));
      const ciphertext = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
      return ['v1', nonce.toString('hex'), cipher.getAuthTag().toString('hex'), ciphertext.toString('hex')].join('.');
    },
    decrypt(value, participantId) {
      if (!/^v1\.[a-f0-9]{24}\.[a-f0-9]{32}\.(?:[a-f0-9]{2}){1,65536}$/.test(value)) throw new Error('Invalid access-code envelope.');
      const [, nonce, tag, ciphertext] = value.split('.');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'hex'));
      decipher.setAAD(Buffer.from(participantId));
      decipher.setAuthTag(Buffer.from(tag, 'hex'));
      return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'hex')), decipher.final()]).toString('utf8');
    },
  };
}
