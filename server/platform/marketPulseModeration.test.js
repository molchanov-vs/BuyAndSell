import assert from 'node:assert/strict';
import test from 'node:test';
import { moderateMarketPulseText } from './marketPulseModeration.js';

test('Luna normalizes a short survey answer with a strict schema', async () => {
  let body;
  const result = await moderateMarketPulseText('ценаа', {
    apiKey: 'test-key', model: 'gpt-6-luna', field: 'market', phase: 'before',
    fetchImpl: async (url, request) => {
      body = JSON.parse(request.body);
      return { ok: true, json: async () => ({
        status: 'completed',
        output_text: JSON.stringify({ status: 'normalized', publicText: 'цена', reason: 'Опечатка' })
      }) };
    }
  });
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.store, false);
  assert.deepEqual(body.reasoning, { effort: 'none' });
  assert.equal(body.text.format.strict, true);
  assert.equal(body.text.format.name, 'market_association_pulse_moderation');
  assert.equal(result.status, 'normalized');
  assert.equal(result.publicText, 'цена');
});

test('without a complete moderation result only the facilitator can review the answer', async () => {
  const partial = { status: 'incomplete', output_text: '{"status":"approved","publicText":"partial"}' };
  for (const options of [
    { apiKey: '' },
    { apiKey: 'test-key', fetchImpl: async () => ({ ok: true, json: async () => partial }) },
    { apiKey: 'test-key', fetchImpl: async () => { throw new Error('test-key'); } }
  ]) {
    const result = await moderateMarketPulseText('пример', options);
    assert.equal(result.status, 'needs_facilitator_review');
    assert.equal(result.publicText, '');
    assert.doesNotMatch(result.reason, /test-key/);
  }
});
