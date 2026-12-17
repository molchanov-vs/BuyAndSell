import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuyAndSellGame } from './engine.js';

function setup(count = 2) {
  const game = createBuyAndSellGame();
  for (const name of ['Соня', 'Егор', 'Нина', 'Рома'].slice(0, count)) {
    game.addOrReconnectPlayer({ name });
  }
  return game;
}

test('wallet credits only confirmed benefits, immediately and privately, once per deal', () => {
  const game = setup(4);
  game.start();
  const [a, b] = game.publicStateForTeacher().pairs;
  const balance = id => game.publicStateForPlayer(id).me.walletBalance;
  assert.ok(game.submitOffer(a.buyer.id, 75).ok);
  assert.equal(balance(a.buyer.id), 0);
  assert.ok(game.acceptOffer(a.seller.id).ok);
  assert.equal(game.publicStateForTeacher().phase, 'decision');
  assert.equal(balance(a.buyer.id), 25);
  assert.equal(balance(a.seller.id), 15);
  assert.ok(game.acceptOffer(a.seller.id).error);
  assert.ok(game.submitOffer(b.buyer.id, 80).ok);
  assert.ok(game.rejectOffer(b.seller.id).ok);
  const teacher = game.publicStateForTeacher();
  assert.equal(teacher.phase, 'result');
  for (const { id, walletBalance } of teacher.players) assert.equal(walletBalance, balance(id));
  assert.equal(balance(a.buyer.id), 25);
  assert.equal(balance(a.seller.id), 15);
  assert.equal(balance(b.buyer.id), 0);
  assert.equal(balance(b.seller.id), 0);
  assert.doesNotMatch(JSON.stringify(game.publicStateForDashboard()), /walletBalance/);
  const { me: { walletBalance, ...me }, ...other } = game.publicStateForPlayer(a.buyer.id);
  assert.equal(walletBalance, 25);
  assert.doesNotMatch(JSON.stringify({ me, other }), /walletBalance/);
});

test('wallet follows the player across roles, reconnect and market, until a classroom reset', () => {
  const game = setup();
  game.updateSettings({ roundsTotal: 2 });
  game.start();
  const [{ buyer, seller }] = game.publicStateForTeacher().pairs;
  const balances = () => [buyer, seller].map(p => game.publicStateForPlayer(p.id).me.walletBalance);
  game.submitOffer(buyer.id, 75);
  assert.ok(game.acceptOffer(seller.id).ok);
  game.nextRound();
  assert.deepEqual(balances(), [25, 15]);
  assert.ok(game.submitOffer(seller.id, 90).ok);
  assert.ok(game.acceptOffer(buyer.id).ok);
  assert.deepEqual(balances(), [55, 25]);
  game.markDisconnected(buyer.id);
  game.restore(game.snapshot());
  assert.ok(game.addOrReconnectPlayer({ playerId: buyer.id, name: 'Софья' }).reconnected);
  assert.ok(game.selectScenario('digital-market').ok);
  game.start();
  assert.deepEqual(balances(), [55, 25]);
  const { offer } = game.postMarketOffer(buyer.id, 8);
  assert.ok(game.acceptMarketOffer(seller.id, offer.id).ok);
  assert.ok(game.acceptMarketOffer(seller.id, offer.id).error);
  assert.deepEqual(balances(), [57, 29]);
  game.nextRound();
  game.finishRound('teacher');
  assert.deepEqual(balances(), [57, 29]);
  game.reset();
  game.addOrReconnectPlayer({ playerId: buyer.id, name: 'Софья' });
  assert.equal(game.publicStateForPlayer(buyer.id).me.walletBalance, 0);
});

test('division experiments cannot credit the trading wallet', () => {
  for (const scenario of ['dictator', 'ultimatum']) {
    const game = setup();
    game.selectScenario(scenario);
    game.start();
    const [pair] = game.publicStateForTeacher().pairs;
    assert.ok(game.submitOffer(pair.buyer.id, 40).ok);
    if (scenario === 'ultimatum') assert.ok(game.acceptOffer(pair.seller.id).ok);
    assert.deepEqual(game.publicStateForTeacher().players.map(p => p.walletBalance), [0, 0]);
  }
});
