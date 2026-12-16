import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInsightSnapshot, generateAiInsights } from './aiInsights.js';

const state = {
  phase: 'game_over',
  roundNumber: 2,
  scenario: {
    title: 'Сценарий 2. Закрытые данные',
    shortTitle: 'Закрытые данные',
    openData: false,
    scoring: 'profit'
  },
  settings: {
    roundsTotal: 2,
    buyerMax: 100,
    sellerMin: 60,
    dealSeconds: 45
  },
  players: [
    { id: 'buyer-1', name: 'Buyer 1', isBot: true },
    { id: 'seller-1', name: 'Seller 1', isBot: true },
    { id: 'buyer-2', name: 'Buyer 2', isBot: true },
    { id: 'seller-2', name: 'Seller 2', isBot: true }
  ],
  history: [
    {
      roundNumber: 1,
      totalPairs: 2,
      completedPairs: 1,
      averagePrice: 80,
      averageBuyerBenefit: 5,
      averageSellerBenefit: 10,
      possibleButRejected: 1,
      impossibleOffers: 0,
      pairs: [
        {
          number: 1,
          buyer: { id: 'buyer-1', name: 'Buyer 1', isBot: true },
          seller: { id: 'seller-1', name: 'Seller 1', isBot: true },
          totalSurplus: 20,
          deal: {
            price: 80,
            buyerBenefit: 10,
            sellerBenefit: 10
          }
        },
        {
          number: 2,
          buyer: { id: 'buyer-2', name: 'Buyer 2', isBot: true },
          seller: { id: 'seller-2', name: 'Seller 2', isBot: true },
          totalSurplus: 14,
          firstOffer: { price: 72 },
          noDealReason: 'possible_but_rejected'
        }
      ]
    }
  ]
};

test('buildInsightSnapshot summarizes dashboard metrics for teacher AI brief', () => {
  const snapshot = buildInsightSnapshot(state);

  assert.equal(snapshot.session.openData, false);
  assert.equal(snapshot.summary.roundsPlayed, 1);
  assert.equal(snapshot.summary.totalPairs, 2);
  assert.equal(snapshot.summary.completedDeals, 1);
  assert.equal(snapshot.summary.possibleButRejected, 1);
  assert.equal(snapshot.summary.tradingVolume, 80);
  assert.equal(snapshot.players[0].name, 'Buyer 1');
  assert.equal(snapshot.highlights.bestBuyer.buyerBenefit, 10);
});

test('generateAiInsights returns local fallback when OpenAI key is not configured', async () => {
  const result = await generateAiInsights(state, { apiKey: '' });

  assert.equal(result.ok, true);
  assert.equal(result.source, 'local');
  assert.equal(result.status, 'not_configured');
  assert.ok(result.configHint.includes('OPENAI_API_KEY'));
  assert.ok(result.observations.length >= 2);
  assert.ok(result.teacherActions.length >= 2);
});

test('generateAiInsights parses structured OpenAI response', async () => {
  const result = await generateAiInsights(state, {
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: async (url, request) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(request.headers.Authorization, 'Bearer test-key');
      const body = JSON.parse(request.body);
      assert.equal(body.text.format.type, 'json_schema');

      return {
        ok: true,
        json: async () => ({
          model: 'test-model',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    headline: 'Сделки идут, но есть спорные отказы.',
                    severity: 'watch',
                    observations: ['Сделалась половина пар.', 'Один возможный обмен был отклонен.'],
                    teacherActions: ['Разберите отказ.', 'Покажите баланс выгоды.'],
                    discussionQuestions: ['Почему цену не приняли?', 'Что было бы честной ценой?'],
                    doNotReveal: ['Не раскрывайте приватные значения конкретных игроков.']
                  })
                }
              ]
            }
          ]
        })
      };
    }
  });

  assert.equal(result.source, 'openai');
  assert.equal(result.status, 'ready');
  assert.equal(result.model, 'test-model');
  assert.equal(result.headline, 'Сделки идут, но есть спорные отказы.');
});

test('Terra gets metrics without player names and uses the short response budget', async () => {
  let body;
  const result = await generateAiInsights(state, {
    apiKey: 'test-key',
    model: 'gpt-6.1-terra',
    fetchImpl: async (url, request) => {
      body = JSON.parse(request.body);
      return { ok: true, json: async () => ({ status: 'completed', output_text: '{"headline":"Разбор"}' }) };
    }
  });
  assert.equal(result.source, 'openai');
  assert.equal(body.model, 'gpt-6.1-terra');
  assert.equal(body.store, false);
  assert.deepEqual(body.reasoning, { effort: 'none' });
  assert.equal(body.text.format.strict, true);
  const input = body.input[1].content[0].text;
  assert.doesNotMatch(input, /Buyer 1|Seller 1|buyer-1|seller-1/);
  assert.equal(JSON.parse(input).summary.completedDeals, 1);
});

test('failed or incomplete analysis stays local without exposing provider errors', async () => {
  for (const status of ['failed', 'incomplete']) {
    const result = await generateAiInsights(state, {
      apiKey: 'test-key',
      fetchImpl: async () => ({
        ok: status === 'incomplete',
        json: async () => ({ status, error: { message: 'test-key' }, output_text: '{"headline":"partial"}' })
      })
    });
    assert.equal(result.source, 'local');
    assert.equal(result.status, 'fallback');
    assert.doesNotMatch(JSON.stringify(result), /partial|test-key/);
  }
});
