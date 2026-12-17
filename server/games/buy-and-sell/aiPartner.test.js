import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { createBuyAndSellGame } from './engine.js';
import { createBuyAndSellBotController } from './bots.js';
import { createAiPartner, partnerTurn, validDecision } from './aiPartner.js';

const reply = move => ({ ok: true, json: async () => ({
  status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(move) }] }]
}) });

function setup(scenario = 'scenario-1') {
  const game = createBuyAndSellGame({ random: () => 0.5 });
  game.selectScenario(scenario);
  assert.equal(game.publicStateForTeacher().aiPartnerEnabled, false);
  assert.equal(game.setAiPartner(true).ok, true);
  const human = game.addOrReconnectPlayer({ name: 'Частное имя' }).player;
  const bot = game.publicStateForTeacher().players.find(p => p.isBot);
  assert.equal(bot.botProfile, 'ai_partner_v1');
  assert.equal(game.start().ok, true);
  assert.ok(game.setAiPartner(false).error);
  const view = () => game.publicStateForPlayer(bot.id);
  return { game, human, bot, view };
}

function controller(t, game, fetchImpl, options = {}) {
  const commands = [];
  const partner = createAiPartner({
    game, apiKey: 'fake-key', fetchImpl, delayMs: 0, timeoutMs: 200,
    commit: (command, apply) => { commands.push(command); return apply(); },
    ...options
  });
  const update = () => partner.update(game.publicStateForTeacher());
  t.after(() => partner.cancel());
  return { commands, partner, update };
}

async function until(predicate) {
  for (let n = 0; n < 100; n++) {
    if (predicate()) return;
    await wait(5);
  }
  assert.fail('Timed out waiting for a move');
}

test('AI is off after reset, and local test bots keep their own strategy', () => {
  const game = createBuyAndSellGame();
  const bots = createBuyAndSellBotController({ game });
  bots.addBots({ pairs: 3 });
  game.setAiPartner(true);
  assert.equal(game.publicStateForTeacher().matchFillBotActive, false);
  const human = game.addOrReconnectPlayer({ name: 'Тест' }).player;
  const state = game.publicStateForTeacher();
  assert.equal(state.players.filter(p => p.botProfile === 'ai_partner_v1').length, 1);
  assert.equal(state.players.filter(p => p.botProfile === 'random_valid').length, 6);
  game.removePlayers([human.id]);
  assert.equal(game.publicStateForTeacher().botCount, 6);
  game.reset();
  assert.equal(game.publicStateForTeacher().aiPartnerEnabled, false);
});

test('one AI call per turn, no duplicate local move even with test automation enabled', async t => {
  const { game, human, bot } = setup();
  game.submitOffer(human.id, 78);
  const requests = [];
  const { partner, commands } = controller(t, game, async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return reply({ action: 'accept', price: null });
  });
  const queued = [];
  const bots = createBuyAndSellBotController({ game, aiPartner: partner, setTimer: fn => queued.push(fn) });
  bots.setEnabled(true);
  bots.handleStateChanged();
  bots.handleStateChanged();
  await until(() => commands.length);
  assert.equal(queued.length, 0);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].store, false);
  assert.equal(JSON.parse(requests[0].input).partnerLimit, 100);
  assert.ok([human.id, human.name, bot.id, bot.name].every(v => !requests[0].input.includes(v)));
  assert.equal(commands[0].source, 'openai');
  assert.equal(game.publicStateForTeacher().pairs[0].deal.price, 78);
});

test('private limits, profiles and surveys are excluded, counters and rejections obey the scenario', () => {
  for (const scenario of ['scenario-2','scenario-3','scenario-4']) {
    const { game, human, view } = setup(scenario);
    const pair = game.publicStateForTeacher().pairs[0];
    assert.equal(game.submitOffer(human.id, pair.sellerMin).ok, true);
    const state = view();
    const { input } = partnerTurn(state);
    assert.equal(input.limit, pair.sellerMin);
    assert.equal('partnerLimit' in input, false);
    assert.equal('history' in input, scenario === 'scenario-4');
    const changed = structuredClone(state);
    changed.pair.buyerMax = 123456;
    changed.pair.surplusShareIfAccepted = { buyer: 0.7 };
    changed.marketPulse = { text: 'private' };
    changed.history = [{ name: 'private' }];
    assert.deepEqual(partnerTurn(changed).input, input);
    assert.equal(validDecision(input, { action: 'offer', price: input.range.max }), scenario !== 'scenario-2');
    assert.equal(validDecision(input, { action: 'offer', price: input.incomingPrice }), false);
    assert.equal(validDecision(input, { action: 'reject', price: null }), scenario === 'scenario-2');
    assert.equal(validDecision(input, { action: 'offer', price: 9999 }), false);
  }
});

test('repeated pairs remember the previous deal, not the other rooms', () => {
  const { game, human, bot, view } = setup('scenario-4');
  const pair = game.publicStateForTeacher().pairs[0];
  game.submitOffer(human.id, pair.sellerMin);
  game.acceptOffer(bot.id);
  game.nextRound();
  const { input } = partnerTurn(view());
  assert.equal(input.history.length, 1);
  assert.equal(input.history[0].price, pair.sellerMin);
  assert.equal(input.history[0].ownBenefit, 0);
  assert.ok(!JSON.stringify(input.history).includes(human.id));
});

test('invalid move, HTTP error and timeout each trigger a legal local fallback', async t => {
  for (const fetchImpl of [
    async () => reply({ action: 'offer', price: -1 }),
    async () => ({ ok: false }),
    (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('timeout'))))
  ]) {
    const { game, human } = setup();
    game.submitOffer(human.id, 80);
    const { update, commands } = controller(t, game, fetchImpl, { timeoutMs: 15 });
    update();
    await until(() => commands.length);
    assert.equal(commands[0].source, 'local_fallback');
    assert.equal(game.publicStateForTeacher().pairs[0].deal.price, 80);
  }
});

test('late response after pause, resume or reset cannot execute an old turn', async t => {
  const { game, human } = setup();
  game.submitOffer(human.id, 80);
  const pending = [];
  const { update, commands } = controller(t, game, () => new Promise(resolve => pending.push(resolve)));
  update();
  await until(() => pending.length === 1);
  game.setPause(true);
  update();
  game.setPause(false);
  update();
  await until(() => pending.length === 2);
  pending[0](reply({ action: 'accept', price: null }));
  await wait(5);
  assert.equal(game.publicStateForTeacher().phase, 'decision');
  game.reset();
  update();
  pending[1](reply({ action: 'accept', price: null }));
  await wait(5);
  assert.equal(commands.length, 0);
});

test('market accepts the best currently available quote without sending its owner or ID', async t => {
  const { game, human, view } = setup('digital-market');
  const { offer } = game.postMarketOffer(human.id, 9);
  const { input } = partnerTurn(view());
  assert.deepEqual(input.bids, [9]);
  assert.equal(input.bestAcceptablePrice, 9);
  assert.ok([human.name, human.id, offer.id].every(x => !JSON.stringify(input).includes(x)));
  const { update, commands } = controller(t, game, async () => reply({ action: 'accept', price: null }));
  update();
  await until(() => commands.length);
  assert.equal(game.publicStateForTeacher().market.deals[0].price, 9);
});

test('market spending stops after four requests and local bids continue', async t => {
  const { game, view } = setup('digital-market');
  let requests = 0;
  const { update, commands } = controller(t, game, async (_url, { body }) => {
    requests++;
    const { range } = JSON.parse(JSON.parse(body).input);
    return reply({ action: 'offer', price: range.max });
  });
  const firstPrice = view().market.offerRange.max;
  for (let i = 1; i <= 5; i++) {
    update();
    await until(() => commands.length === i);
  }
  assert.equal(requests, 4);
  assert.equal(commands.at(-1).source, 'local_limit');
  assert.equal(view().market.ownOffer.price, firstPrice - 4);
});

test('a late response cannot act in a subsequent round', async t => {
  const { game, human } = setup();
  game.submitOffer(human.id, 80);
  let resolveFirst;
  const { commands, update } = controller(t, game, () => new Promise(resolve => { resolveFirst = resolve; }));
  update();
  await until(() => resolveFirst);
  const old = resolveFirst;
  game.finishRound('teacher');
  game.nextRound();
  update();
  old(reply({ action: 'accept', price: null }));
  await wait(5);
  assert.equal(commands.length, 0);
  assert.equal(game.publicStateForTeacher().roundNumber, 2);
});
