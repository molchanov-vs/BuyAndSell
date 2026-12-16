import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { loadEnvFile } from './env.js';

loadEnvFile();

// Import only these settings. A legacy per-game OPENAI_MODEL overrides shared defaults.
const file = new URL('../../../../.secrets/openai.env', import.meta.url);
try {
  const shared = parseEnv(readFileSync(file, 'utf8'));
  const keys = ['OPENAI_API_KEY'];
  if (!process.env.OPENAI_MODEL?.trim()) keys.push('OPENAI_MODEL_FAST', 'OPENAI_MODEL_STANDARD');
  for (const key of keys) {
    const value = shared[key]?.trim();
    if (value && !process.env[key]?.trim()) process.env[key] = value;
  }
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('Не удалось прочитать общий файл настроек OpenAI.');
}
