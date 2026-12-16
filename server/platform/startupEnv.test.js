import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('server imports only the shared OpenAI key and two model settings and respects game overrides', t => {
  const root = mkdtempSync(join(tmpdir(), 'decisionlab-env-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'games', 'example');
  const platform = join(cwd, 'server', 'platform');
  mkdirSync(platform, { recursive: true });
  writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
  for (const file of ['env.js', 'startupEnv.js', 'openAiModels.js']) {
    copyFileSync(new URL(file, import.meta.url), join(platform, file));
  }
  const read = (env = {}) => JSON.parse(execFileSync(process.execPath, [
    '--import', './server/platform/startupEnv.js', '--input-type=module', '-e', `
      import { teacherModel, surveyModel } from './server/platform/openAiModels.js';
      const { OPENAI_API_KEY, OPENAI_MODEL_DEEP, PORT } = process.env;
      console.log(JSON.stringify([OPENAI_API_KEY, teacherModel(), surveyModel(), OPENAI_MODEL_DEEP, PORT]));
    `
  ], { cwd, env, encoding: 'utf8' }));

  assert.deepEqual(read(), [null, 'gpt-6.1-terra', 'gpt-6-luna', null, null]);
  mkdirSync(join(root, '.secrets'));
  writeFileSync(join(root, '.secrets', 'openai.env'), [
    'OPENAI_API_KEY="shared"', 'OPENAI_MODEL_STANDARD=standard', 'OPENAI_MODEL_FAST=fast',
    'OPENAI_MODEL_DEEP=unused', 'PORT=9999'
  ].join('\n'));
  assert.deepEqual(read(), ['shared', 'standard', 'fast', null, null]);
  writeFileSync(join(cwd, '.env'), 'OPENAI_API_KEY=\nOPENAI_MODEL_FAST=\nPORT=3000\n');
  assert.deepEqual(read(), ['shared', 'standard', 'fast', null, '3000']);
  writeFileSync(join(cwd, '.env'), 'OPENAI_API_KEY=local\nOPENAI_MODEL_FAST=local-fast\n');
  assert.deepEqual(read(), ['local', 'standard', 'local-fast', null, null]);
  assert.deepEqual(read({ OPENAI_API_KEY: 'shell', OPENAI_MODEL_FAST: 'other' }),
    ['shell', 'standard', 'other', null, null]);
  writeFileSync(join(cwd, '.env'), 'OPENAI_MODEL=legacy\nOPENAI_MODEL_STANDARD=local-standard\n');
  assert.deepEqual(read(), ['shared', 'local-standard', 'legacy', null, null]);
});
