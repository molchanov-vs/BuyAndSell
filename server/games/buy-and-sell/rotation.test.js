import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuyAndSellGame } from './engine.js';
import { tradingSchedule } from './rotation.js';

test('a cycle visits every partner once and keeps each player’s roles balanced', () => {
  for (let size = 2; size <= 32; size += 2) {
    const pairs = Array.from({length: size / 2}, (_, i) => ({buyerId: 2 * i, sellerId: 2 * i + 1}));
    const rounds = tradingSchedule(pairs, 2 * (size - 1));
    const seen = new Set();
    const balance = Array(size).fill(0);
    for (const [index, round] of rounds.entries()) {
      if (index % (size - 1) === 0) seen.clear();
      const present = new Set();
      for (const {buyerId, sellerId} of round) {
        const key = [buyerId, sellerId].sort((a,b) => a-b).join('/');
        assert.ok(!seen.has(key), 'repeated pair ' + key + ' in round ' + (index + 1));
        seen.add(key);
        present.add(buyerId);
        present.add(sellerId);
        balance[buyerId]++;
        balance[sellerId]--;
      }
      assert.equal(present.size, size);
      assert.equal(round.length, size / 2);
      assert.ok(balance.every(n => Math.abs(n) <= 1));
    }
  }
});

for (const scenarioId of ['scenario-1', 'scenario-2', 'scenario-3']) {
  test(scenarioId + ' keeps fresh partners through extension, reconnect, failed trades and bot fill', () => {
    for (const count of [2, 3, 4, 5, 6, 8, 10, 20]) {
      const game = createBuyAndSellGame({random: () => 0.5});
      game.selectScenario(scenarioId);
      game.updateSettings({roundsTotal: 2});
      const ids = Array.from({length: count}, (_, i) =>
        game.addOrReconnectPlayer({name: 'Игрок ' + i}).player.id);
      assert.ok(game.start().ok);
      const size = count + count % 2;
      const seen = new Map();
      const lastRole = new Map();
      for (let r = 1; r <= 5; r++) {
        const {pairs} = game.publicStateForTeacher();
        assert.equal(pairs.length, size / 2);
        for (const {buyer, seller} of pairs) {
          for (const [player, partner, role] of [[buyer,seller,'buyer'], [seller,buyer,'seller']]) {
            if (!seen.has(player.id)) seen.set(player.id, new Set());
            const partners = seen.get(player.id);
            partners.add(partner.id);
            assert.equal(partners.size, Math.min(r, size - 1));
            if (r % 2 === 0 || size >= 10) assert.notEqual(lastRole.get(player.id), role);
            lastRole.set(player.id, role);
          }
        }
        assert.equal(seen.size, size);
        if (r === 1) {
          const [p] = pairs;
          game.submitOffer(p.firstMoverId, p.sellerMin);
          assert.ok(game.acceptOffer(p.responderId).ok);
        }
        if (game.publicStateForTeacher().phase === 'decision') game.finishRound('teacher');
        if (r === 1) {
          game.updateSettings({roundsTotal: 5});
          game.markDisconnected(ids[0]);
          game.restore(game.snapshot());
          assert.ok(game.addOrReconnectPlayer({playerId: ids[0]}).reconnected);
          assert.ok(!('tradeSchedule' in game.publicStateForPlayer(ids[0])));
        }
        if (r < 5) assert.ok(game.nextRound().ok);
      }
      assert.equal(game.publicStateForTeacher().phase, 'game_over');
      assert.ok(game.selectScenario('scenario-4').ok);
      assert.equal(game.snapshot().tradeSchedule, null);
    }
  });
}
