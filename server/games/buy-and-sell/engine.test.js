import assert from 'node:assert/strict';
import test from 'node:test';
import { createBuyAndSellBotController } from './bots.js';
import {
  createBuyAndSellGame,
  MARKET_PULSE_PHASES,
  MARKET_PULSE_STEPS,
  PRODUCT_PULSE_DASHBOARD_VIEWS,
  PRODUCT_PULSE_STEPS,
  normalizeSettings,
  normalizeSettingsConfig
} from './engine.js';

function createQueuedTimers() {
  const queue = [];
  return {
    setTimer(callback) {
      queue.push(callback);
      return callback;
    },
    clearTimer(callback) {
      const index = queue.indexOf(callback);
      if (index >= 0) queue.splice(index, 1);
    },
    runAll(limit = 200) {
      let count = 0;
      while (queue.length) {
        if (count >= limit) throw new Error('Queued timers did not settle');
        const callback = queue.shift();
        callback();
        count += 1;
      }
    }
  };
}

function assignmentsByPlayer(teacherState) {
  const assignments = new Map();
  for (const pair of teacherState.pairs || []) {
    assignments.set(pair.buyer.id, { role: 'buyer', partnerId: pair.seller.id });
    assignments.set(pair.seller.id, { role: 'seller', partnerId: pair.buyer.id });
  }
  return assignments;
}

function settleCurrentRound(game) {
  const teacherState = game.publicStateForTeacher();
  for (const pair of teacherState.pairs || []) {
    assert.equal(game.submitOffer(pair.firstMoverId, pair.sellerMin).ok, true);
    assert.equal(game.acceptOffer(pair.responderId).ok, true);
  }
}

test('normalizes training settings to a valid buyer seller range', () => {
  assert.deepEqual(normalizeSettings({ roundsTotal: 9, buyerMax: 3, sellerMin: 5, dealSeconds: 999 }), {
    roundsTotal: 5,
    buyerMax: 6,
    sellerMin: 5,
    dealSeconds: 120
  });
});

test('normalizes editable scenario settings config', () => {
  const config = normalizeSettingsConfig({
    defaultSettings: { roundsTotal: 3, buyerMax: 20, sellerMin: 4, dealSeconds: 45 },
    options: { roundsTotal: [1, 3], dealSeconds: [45, 60] },
    ranges: { buyerMax: { min: 5, max: 30 }, sellerMin: { min: 2, max: 10 } }
  });

  assert.deepEqual(config.defaultSettings, {
    roundsTotal: 3,
    buyerMax: 20,
    sellerMin: 4,
    dealSeconds: 45
  });
  assert.deepEqual(config.options.roundsTotal, [1, 3]);
  assert.deepEqual(config.options.dealSeconds, [45, 60]);
});

test('projector switches between surveys and returns to round results without losing answers', () => {
  const game = createBuyAndSellGame();
  const human = game.addOrReconnectPlayer({ name: 'Тест' }).player;
  game.startProductVote();
  game.closeProductPulseStep();
  assert.ok(game.publicStateForDashboard().productPulse.dashboardView);
  const surveyPhase = MARKET_PULSE_PHASES.PRE_GAME;
  const pollStep = MARKET_PULSE_STEPS.ASSOCIATION;
  assert.equal(game.startMarketPulse(surveyPhase, pollStep).ok, true);
  assert.equal(game.publicStateForDashboard().productPulse.dashboardView, null);
  game.submitMarketPulseResponse(human.id, { surveyPhase, pollStep, associationSelectedIds: ['prices'] });
  game.closeMarketPulse();
  game.updateMarketPulseDashboardFocus({ surveyPhase, pollStep });
  assert.ok(game.publicStateForDashboard().marketPulse.dashboardFocus);
  assert.equal(game.start().ok, true);
  game.finishRound('teacher');
  assert.equal(game.publicStateForDashboard().marketPulse.dashboardFocus, null);
  game.updateProductPulseDashboardView(PRODUCT_PULSE_DASHBOARD_VIEWS.PRODUCT_VOTE);
  game.updateDashboardView('summary');
  const result = game.publicStateForDashboard();
  assert.equal(result.productPulse.dashboardView, null);
  assert.equal(result.marketPulse.hasAnyResponses, true);
  assert.equal(result.history.length, 1);
});

test('market pulse stores selected answers and keeps pending custom text off dashboard', () => {
  const game = createBuyAndSellGame({ now: () => 1_000 });
  const player = game.addOrReconnectPlayer({ name: 'Аня' }).player;

  assert.equal(game.startMarketPulse(MARKET_PULSE_PHASES.PRE_GAME).ok, true);
  const submitted = game.submitMarketPulseResponse(player.id, {
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    pollStep: MARKET_PULSE_STEPS.ASSOCIATION,
    associationSelectedIds: ['prices', 'money', 'trust', 'risk'],
    associationCustomText: 'договариватся'
  });

  assert.equal(submitted.ok, true);
  assert.equal(submitted.response.pollStep, MARKET_PULSE_STEPS.ASSOCIATION);
  assert.equal(submitted.response.associationCompleted, true);
  assert.equal(submitted.response.emotionCompleted, false);
  assert.equal(submitted.response.associationSelectedIds.length, 3);
  assert.deepEqual(submitted.pendingModeration.map((item) => item.field), ['association']);

  const teacherPulseDuringVoting = game.publicStateForTeacher().marketPulse;
  assert.deepEqual(
    teacherPulseDuringVoting.aggregates.preAssociationDistribution.map((item) => item.label),
    ['деньги', 'доверие', 'цены']
  );

  const dashboardPulseDuringVoting = game.publicStateForDashboard().marketPulse;
  assert.deepEqual(dashboardPulseDuringVoting.aggregates.preAssociationDistribution, []);
  assert.equal(dashboardPulseDuringVoting.dashboardFocus, null);
  assert.match(
    game.updateMarketPulseDashboardFocus({
      surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
      pollStep: MARKET_PULSE_STEPS.ASSOCIATION
    }).error,
    /после закрытия/
  );

  assert.equal(game.closeMarketPulse().closedStep, MARKET_PULSE_STEPS.ASSOCIATION);
  assert.equal(game.updateMarketPulseDashboardFocus({
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    pollStep: MARKET_PULSE_STEPS.ASSOCIATION
  }).ok, true);

  const dashboardPulse = game.publicStateForDashboard().marketPulse;
  assert.deepEqual(dashboardPulse.dashboardFocus, {
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    pollStep: MARKET_PULSE_STEPS.ASSOCIATION,
    updatedAt: 1_000
  });
  assert.deepEqual(
    dashboardPulse.aggregates.preAssociationDistribution.map((item) => item.label),
    ['деньги', 'доверие', 'цены']
  );
  assert.equal(dashboardPulse.aggregates.preAssociationDistribution.every((item) => item.customCount === 0), true);
  assert.equal(
    dashboardPulse.aggregates.preAssociationDistribution.some((item) => item.label === 'договариватся'),
    false
  );

  assert.equal(game.startMarketPulse(MARKET_PULSE_PHASES.PRE_GAME, MARKET_PULSE_STEPS.EMOTION).ok, true);
  const dashboardPulseNextStep = game.publicStateForDashboard().marketPulse;
  assert.equal(dashboardPulseNextStep.dashboardFocus, null);
  assert.deepEqual(dashboardPulseNextStep.aggregates.preEmotionDistribution, []);

  const teacherResponse = game.publicStateForTeacher().marketPulse.responses[0];
  assert.equal(teacherResponse.associationCustom.raw, 'договариватся');
  assert.equal(teacherResponse.associationCustom.status, 'free_text_pending');
});

test('market pulse publishes moderated and facilitator approved custom text without player names', () => {
  const game = createBuyAndSellGame({ now: () => 2_000 });
  const player = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  assert.equal(game.startMarketPulse(MARKET_PULSE_PHASES.PRE_GAME, MARKET_PULSE_STEPS.ASSOCIATION).ok, true);
  assert.equal(game.submitMarketPulseResponse(player.id, {
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    pollStep: MARKET_PULSE_STEPS.ASSOCIATION,
    associationSelectedIds: ['noise']
  }).ok, true);
  assert.match(
    game.startMarketPulse(MARKET_PULSE_PHASES.PRE_GAME, MARKET_PULSE_STEPS.EMOTION).error,
    /Сначала закройте/
  );
  assert.equal(game.closeMarketPulse().closedStep, MARKET_PULSE_STEPS.ASSOCIATION);
  assert.equal(game.startMarketPulse(MARKET_PULSE_PHASES.PRE_GAME, MARKET_PULSE_STEPS.EMOTION).ok, true);
  assert.equal(game.submitMarketPulseResponse(player.id, {
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    pollStep: MARKET_PULSE_STEPS.EMOTION,
    emotionSelectedId: 'unclear',
    emotionCustomText: 'чуть странно'
  }).ok, true);

  assert.equal(game.applyMarketPulseModeration(player.id, MARKET_PULSE_PHASES.PRE_GAME, 'emotion', {
    rawText: 'чуть странно',
    status: 'needs_facilitator_review',
    publicText: '',
    reason: 'AI недоступен.',
    aiUnavailable: true
  }).ok, true);
  assert.equal(
    game.publicStateForDashboard().marketPulse.aggregates.preEmotionDistribution.some((item) => item.label === 'чуть странно'),
    false
  );

  assert.equal(game.overrideMarketPulseResponse({
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    playerId: player.id,
    field: 'emotion',
    status: 'normalized',
    publicText: 'удивление'
  }).ok, true);

  assert.deepEqual(game.publicStateForDashboard().marketPulse.aggregates.preEmotionDistribution, []);
  assert.equal(game.closeMarketPulse().closedStep, MARKET_PULSE_STEPS.EMOTION);
  assert.equal(game.updateMarketPulseDashboardFocus({
    surveyPhase: MARKET_PULSE_PHASES.PRE_GAME,
    pollStep: MARKET_PULSE_STEPS.EMOTION
  }).ok, true);

  const dashboardPulse = game.publicStateForDashboard().marketPulse;
  const customEmotion = dashboardPulse.aggregates.preEmotionDistribution.find((item) => item.label === 'удивление');
  assert.equal(customEmotion.customCount, 1);
  assert.equal(customEmotion.hasCustom, true);
  assert.equal(
    dashboardPulse.aggregates.preEmotionDistribution.some((item) => item.label === 'удивление'),
    true
  );
  assert.equal(JSON.stringify(dashboardPulse).includes('Борис'), false);
});

test('one Kinder bar is the default lot across all trading scenarios and after reset', () => {
  const game = createBuyAndSellGame();
  const player = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const product = game.publicStateForTeacher().productPulse.selectedProduct;
  assert.equal(product.id, 'kinder');
  assert.equal(product.label, 'Kinder');
  assert.equal(product.unit, 'батончик');
  assert.equal(product.imageUrl, '/media/products/kinder_choco_bar.jpeg');
  for (const id of ['scenario-1', 'scenario-2', 'scenario-3', 'scenario-4', 'digital-market']) {
    assert.equal(game.selectScenario(id).ok, true);
    assert.deepEqual(game.publicStateForDashboard().productPulse.selectedProduct, product);
    assert.deepEqual(game.publicStateForPlayer(player.id).productPulse.selectedProduct, product);
  }
  game.selectProductPulseProduct('apple');
  assert.equal(game.publicStateForPlayer(player.id).productPulse.selectedProduct.id, 'apple');
  game.reset();
  assert.deepEqual(game.publicStateForTeacher().productPulse.selectedProduct, product);
});

test('the class can estimate the price of Kinder without a vote and trade that same product', () => {
  const game = createBuyAndSellGame();
  const player = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  assert.equal(game.startProductPriceQuestion(PRODUCT_PULSE_STEPS.SELLER_PRICE).ok, true);
  assert.equal(game.submitProductPulseResponse(player.id, { price: 65 }).ok, true);
  game.closeProductPulseStep();
  assert.ok(game.startProductVote().error);
  assert.ok(game.selectProductPulseProduct('apple').error);
  assert.equal(game.startProductPriceQuestion(PRODUCT_PULSE_STEPS.BUYER_PRICE).ok, true);
  game.closeProductPulseStep();
  assert.equal(game.start().ok, true);
  assert.equal(game.publicStateForPlayer(player.id).productPulse.selectedProduct.id, 'kinder');
  game.finishRound('teacher');
  assert.equal(game.publicStateForDashboard().productPulse.selectedProduct.id, 'kinder');
});

test('product pulse stores votes privately and auto-selects the leading product', () => {
  const game = createBuyAndSellGame({ now: () => 3_000 });
  const anya = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const boris = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  const vika = game.addOrReconnectPlayer({ name: 'Вика' }).player;

  assert.equal(game.startProductVote().ok, true);
  assert.match(
    game.submitProductPulseResponse(anya.id, { selectedProductIds: ['ice-cream'] }).error,
    /минимум 2/
  );
  assert.equal(game.submitProductPulseResponse(anya.id, { selectedProductIds: ['ice-cream', 'carrot'] }).ok, true);
  assert.equal(game.submitProductPulseResponse(boris.id, { selectedProductIds: ['ice-cream', 'candy'] }).ok, true);
  assert.equal(game.submitProductPulseResponse(vika.id, { selectedProductIds: ['ice-cream', 'banana'] }).ok, true);

  const dashboardDuringVote = game.publicStateForDashboard().productPulse;
  assert.deepEqual(dashboardDuringVote.aggregates.productVoteDistribution, []);
  assert.equal(dashboardDuringVote.aggregates.voteSubmitted, 3);

  const closed = game.closeProductPulseStep();
  assert.equal(closed.ok, true);
  const productPulse = game.publicStateForTeacher().productPulse;
  assert.equal(productPulse.selectedProduct.label, 'мороженое');
  assert.equal(productPulse.selectedProduct.imageUrl, '/media/products/ice-cream-512.png');
  assert.equal(productPulse.tiebreakRequired, false);
  assert.equal(productPulse.aggregates.productVoteDistribution[0].label, 'мороженое');
  assert.equal(productPulse.aggregates.productVoteDistribution[0].imageUrl, '/media/products/ice-cream-512.png');
  assert.equal(productPulse.aggregates.productVoteDistribution[0].count, 3);
});

test('product pulse lets facilitator resolve a tie', () => {
  const game = createBuyAndSellGame({ now: () => 4_000 });
  const anya = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const boris = game.addOrReconnectPlayer({ name: 'Борис' }).player;

  assert.equal(game.startProductVote().ok, true);
  assert.equal(game.submitProductPulseResponse(anya.id, { selectedProductIds: ['ice-cream', 'carrot'] }).ok, true);
  assert.equal(game.submitProductPulseResponse(boris.id, { selectedProductIds: ['candy', 'banana'] }).ok, true);
  assert.equal(game.closeProductPulseStep().tiebreakRequired, true);

  const tied = game.publicStateForTeacher().productPulse.tiebreakProducts.map((product) => product.id);
  assert.deepEqual(tied.sort(), ['banana', 'candy', 'carrot', 'ice-cream'].sort());
  assert.equal(game.publicStateForTeacher().productPulse.tiebreakProducts[0].imageUrl.startsWith('/media/products/'), true);
  assert.equal(game.selectProductPulseProduct('carrot').ok, true);
  assert.equal(game.publicStateForTeacher().productPulse.selectedProduct.label, 'морковка');
});

test('product pulse compares initial price expectations with actual deal prices', () => {
  const game = createBuyAndSellGame({ now: () => 5_000 });
  const buyer = game.addOrReconnectPlayer({ name: 'Buyer' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Seller' }).player;
  game.updateSettings({ buyerMax: 100, sellerMin: 50 });

  assert.equal(game.selectProductPulseProduct('ice-cream').ok, true);
  assert.equal(game.startProductPriceQuestion(PRODUCT_PULSE_STEPS.SELLER_PRICE).ok, true);
  assert.equal(game.submitProductPulseResponse(buyer.id, { price: 80 }).ok, true);
  assert.equal(game.submitProductPulseResponse(seller.id, { price: 90 }).ok, true);
  assert.equal(game.closeProductPulseStep().closedStep, PRODUCT_PULSE_STEPS.SELLER_PRICE);
  assert.equal(game.startProductPriceQuestion(PRODUCT_PULSE_STEPS.BUYER_PRICE).ok, true);
  assert.equal(game.submitProductPulseResponse(buyer.id, { price: 70 }).ok, true);
  assert.equal(game.submitProductPulseResponse(seller.id, { price: 60 }).ok, true);
  assert.equal(game.closeProductPulseStep().closedStep, PRODUCT_PULSE_STEPS.BUYER_PRICE);
  assert.equal(game.updateProductPulseDashboardView(PRODUCT_PULSE_DASHBOARD_VIEWS.PRICE_COMPARISON).ok, true);

  let pulse = game.publicStateForDashboard().productPulse;
  assert.equal(pulse.dashboardView, PRODUCT_PULSE_DASHBOARD_VIEWS.PRICE_COMPARISON);
  assert.equal(pulse.aggregates.sellerPriceStats.average, 85);
  assert.equal(pulse.aggregates.buyerPriceStats.average, 65);
  assert.equal(pulse.aggregates.initialBuyerSellerGap, 20);

  assert.equal(game.start().ok, true);
  assert.equal(game.submitOffer(buyer.id, 75).ok, true);
  assert.equal(game.acceptOffer(seller.id).ok, true);

  pulse = game.publicStateForDashboard().productPulse;
  assert.equal(pulse.aggregates.dealPriceStats.average, 75);
  assert.equal(pulse.aggregates.dealPriceStats.median, 75);
  assert.equal(pulse.aggregates.dealPriceStats.count, 1);
});

test('lobby adds and removes one automatic partner without replacing it on reconnect', () => {
  const game = createBuyAndSellGame();
  assert.ok(game.start().error);
  const anya = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const initial = game.publicStateForTeacher();
  const bot = initial.players.find(p => p.botType === 'match_fill_bot');
  assert.equal(initial.playerCount, 2);
  assert.equal(initial.humanPlayerCount, 1);
  assert.equal(bot.name, 'AkamasBot');
  assert.equal(bot.botNameBase, 'Akamas');
  assert.equal(bot.botDisplayName, bot.name);
  assert.equal(bot.virtualLabel, bot.name);
  assert.equal(bot.botGenerationReason, 'odd_player_count');

  game.markDisconnected(anya.id);
  game.addOrReconnectPlayer({ playerId: anya.id });
  assert.equal(game.publicStateForTeacher().players.find(p => p.isBot).id, bot.id);
  const boris = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  assert.deepEqual(game.publicStateForTeacher().players.map(p => p.id), [anya.id, boris.id]);
  assert.equal(game.removePlayers([boris.id]).ok, true);
  assert.equal(game.publicStateForTeacher().matchFillBotName, 'TroodosBot');
  game.removePlayers([anya.id]);
  assert.equal(game.publicStateForTeacher().playerCount, 0);
});

test('match fill bot is visible to partner and acts without enabling test bots', () => {
  const timers = createQueuedTimers();
  const game = createBuyAndSellGame();
  const human = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const bots = createBuyAndSellBotController({
    game,
    random: () => 0.1,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer
  });

  assert.equal(game.start().ok, true);
  const playerState = game.publicStateForPlayer(human.id);
  assert.equal(playerState.me.partner.isBot, true);
  assert.equal(playerState.me.partner.name.endsWith('Bot'), true);
  assert.equal(playerState.me.partner.botDisplayName, playerState.me.partner.name);

  const startingPair = game.publicStateForTeacher().pairs[0];
  const fairPrice = Math.round((startingPair.sellerMin + startingPair.buyerMax) / 2);
  if (startingPair.firstMoverId === human.id) {
    assert.equal(game.submitOffer(human.id, fairPrice).ok, true);
    bots.handleStateChanged();
    timers.runAll();
  } else {
    bots.handleStateChanged();
    timers.runAll();
    assert.equal(game.acceptOffer(human.id).ok, true);
  }

  const teacherState = game.publicStateForTeacher();
  const pair = teacherState.pairs[0];
  const botPlayer = [pair.buyer, pair.seller].find((player) => player.isBot);
  assert.equal(pair.status, 'deal');
  assert.equal(botPlayer.botType, 'match_fill_bot');
  assert.equal(game.publicStateForPlayer(botPlayer.id).me.lastResult.dealSuccess, true);
});

test('all scenarios automatically balance odd groups including the digital market', () => {
  for (const scenarioId of ['scenario-1', 'scenario-2', 'scenario-3', 'scenario-4', 'digital-market']) {
    const game = createBuyAndSellGame();
    assert.equal(game.selectScenario(scenarioId).ok, true);
    for (const name of ['Аня', 'Борис', 'Вера']) game.addOrReconnectPlayer({ name });
    const lobby = game.publicStateForTeacher();
    assert.equal(lobby.playerCount, 4);
    assert.equal(lobby.botCount, 1);
    assert.equal(lobby.matchFillBotActive, true);
    assert.equal(game.start().ok, true);
    const state = game.publicStateForTeacher();
    if (state.scenario.market) {
      assert.equal(state.market.participants.filter(p => p.role === 'buyer').length, 2);
      assert.equal(state.market.participants.filter(p => p.role === 'seller').length, 2);
    } else {
      assert.equal(state.pairs.length, 2);
      assert.equal(state.progress.unpairedCount, 0);
    }
  }
});

test('one player with six test bots gets four pairs automatically in all five rounds', () => {
  const game = createBuyAndSellGame();
  const bots = createBuyAndSellBotController({ game });
  const human = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const botId = game.publicStateForTeacher().players.find(p => p.isBot).id;
  assert.equal(bots.addBots({ pairs: 3 }).addedCount, 6);
  assert.equal(bots.publicState().matchFillBotCount, 1);
  assert.equal(bots.clearBots().removedCount, 6);
  assert.equal(game.publicStateForTeacher().players.find(p => p.isBot).id, botId);
  assert.equal(bots.addBots({ pairs: 3 }).addedCount, 6);
  assert.equal(game.publicStateForTeacher().playerCount, 8);
  game.updateSettings({ roundsTotal: 5 });
  assert.equal(game.start().ok, true);
  assert.ok(game.removePlayers([botId]).error);
  for (let round = 1; round <= 5; round++) {
    const state = game.publicStateForTeacher();
    assert.equal(state.roundNumber, round);
    assert.equal(state.pairs.length, 4);
    assert.equal(state.progress.unpairedCount, 0);
    assert.equal(new Set(state.pairs.flatMap(p => [p.buyer.id, p.seller.id])).size, 8);
    assert.ok(game.publicStateForPlayer(human.id).me.partner.isBot);
    assert.equal(game.finishRound('teacher').ok, true);
    if (round < 5) assert.equal(game.nextRound().ok, true); else assert.equal(game.publicStateForTeacher().phase, 'game_over');
  }
});

test('starts scenario 1 by assigning buyer seller pairs with open data', () => {
  const game = createBuyAndSellGame();
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;

  assert.equal(game.start().ok, true);

  const buyerState = game.publicStateForPlayer(buyer.id);
  const sellerState = game.publicStateForPlayer(seller.id);
  const teacherState = game.publicStateForTeacher();

  assert.equal(buyerState.phase, 'decision');
  assert.equal(buyerState.me.role, 'buyer');
  assert.equal(sellerState.me.role, 'seller');
  assert.equal(buyerState.pair.buyerMax, 100);
  assert.equal(buyerState.pair.sellerMin, 60);
  assert.equal(buyerState.pair.firstMoverRole, 'buyer');
  assert.equal(buyerState.pair.firstMoverId, buyer.id);
  assert.equal(buyerState.pair.responderRole, 'seller');
  assert.equal(buyerState.pair.turn, 'first_offer');
  assert.equal(buyerState.pair.turnPlayerId, buyer.id);
  assert.equal(teacherState.pairs.length, 1);
});

test('valid offer can be accepted and computes both sides benefit', () => {
  const game = createBuyAndSellGame();
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  const offer = game.submitOffer(buyer.id, 80);
  assert.equal(offer.ok, true);
  assert.deepEqual(offer.dealPreview, {
    price: 80,
    buyerBenefit: 20,
    sellerBenefit: 20,
    totalSurplus: 40,
    buyerShare: 0.5,
    sellerShare: 0.5
  });

  const accepted = game.acceptOffer(seller.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.deal.price, 80);
  assert.equal(accepted.deal.buyerBenefit, 20);
  assert.equal(accepted.deal.sellerBenefit, 20);

  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.round.result.completedPairs, 1);
  assert.equal(teacherState.round.result.averagePrice, 80);

  const buyerState = game.publicStateForPlayer(buyer.id);
  const sellerState = game.publicStateForPlayer(seller.id);
  for (const { me } of [buyerState, sellerState]) {
    assert.equal(me.lastResult.benefit, 20);
    assert.deepEqual(me.history, [me.lastResult]);
    for (const key of ['badges', 'badgeHistory', 'lastBadges', 'badgeCounts']) {
      assert.equal(Object.hasOwn(me, key), false);
    }
    assert.equal(Object.hasOwn(me.lastResult, 'badges'), false);
  }
  assert.equal(Object.hasOwn(teacherState, 'badgeSummary'), false);
  assert.equal(Object.hasOwn(teacherState.round.result, 'badgeSummary'), false);
});

test('offer after completed round explains that the round is over', () => {
  const game = createBuyAndSellGame();
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  assert.equal(game.submitOffer(buyer.id, 80).ok, true);
  assert.equal(game.acceptOffer(seller.id).ok, true);
  assert.match(game.submitOffer(buyer.id, 81).error, /Раунд уже завершен/);
});

test('offers outside the shared range are rejected with clear reasons', () => {
  const game = createBuyAndSellGame();
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  game.addOrReconnectPlayer({ name: 'Борис' });
  game.start();

  assert.match(game.submitOffer(buyer.id, 59).error, /слишком низкая/);
  assert.match(game.submitOffer(buyer.id, 101).error, /слишком высокая/);
});

test('training flow allows only buyer first offer and seller response', () => {
  const game = createBuyAndSellGame();
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  assert.match(game.submitOffer(seller.id, 80).error, /Buyer/);
  assert.equal(game.submitOffer(buyer.id, 70).ok, true);
  assert.match(game.submitOffer(seller.id, 80).error, /принять или отклонить/);

  const buyerState = game.publicStateForPlayer(buyer.id);
  assert.equal(buyerState.pair.currentOffer.price, 70);
  assert.equal(buyerState.pair.currentOffer.proposerId, buyer.id);
  assert.equal(buyerState.pair.turn, 'response');
  assert.equal(buyerState.pair.turnPlayerId, seller.id);

  const accepted = game.acceptOffer(seller.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.deal.buyerBenefit, 30);
  assert.equal(accepted.deal.sellerBenefit, 10);
});

test('setPause is idempotent and preserves resumed decision flow', () => {
  let currentTime = 1_000_000;
  const game = createBuyAndSellGame({ now: () => currentTime });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  currentTime += 10_000;
  assert.deepEqual(game.setPause(true), { ok: true, isPaused: true });
  assert.deepEqual(game.setPause(true), { ok: true, isPaused: true, unchanged: true });

  currentTime += 20_000;
  assert.deepEqual(game.setPause(false), { ok: true, isPaused: false });
  assert.deepEqual(game.setPause(false), { ok: true, isPaused: false, unchanged: true });

  const buyerState = game.publicStateForPlayer(buyer.id);
  assert.equal(buyerState.isPaused, false);
  assert.equal(buyerState.timerEndsAt - currentTime, 110_000);
  assert.equal(game.submitOffer(buyer.id, 80).ok, true);
  assert.equal(game.acceptOffer(seller.id).ok, true);
});

test('seller rejection settles the pair without a deal', () => {
  const game = createBuyAndSellGame();
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  assert.equal(game.submitOffer(buyer.id, 70).ok, true);
  const rejected = game.rejectOffer(seller.id);

  assert.equal(rejected.ok, true);
  assert.equal(rejected.noDeal, true);
  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.pairs[0].status, 'no_deal');
  assert.equal(teacherState.pairs[0].noDealReason, 'rejected');
  assert.equal(teacherState.round.result.pairs[0].firstOffer.price, 70);
});

test('round two swaps roles and buyer remains the first mover role', () => {
  const game = createBuyAndSellGame();
  game.updateSettings({ roundsTotal: 2 });
  const firstPlayer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const secondPlayer = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  assert.equal(game.submitOffer(firstPlayer.id, 80).ok, true);
  assert.equal(game.acceptOffer(secondPlayer.id).ok, true);
  assert.equal(game.nextRound().ok, true);

  const firstState = game.publicStateForPlayer(firstPlayer.id);
  const secondState = game.publicStateForPlayer(secondPlayer.id);
  assert.equal(firstState.me.role, 'seller');
  assert.equal(secondState.me.role, 'buyer');
  assert.equal(secondState.pair.firstMoverId, secondPlayer.id);
  assert.equal(secondState.pair.turnPlayerId, secondPlayer.id);
});

test('first three scenarios rotate roles and reshuffle partners between rounds', () => {
  for (const scenarioId of ['scenario-1', 'scenario-2', 'scenario-3']) {
    const game = createBuyAndSellGame({ random: () => 0 });
    assert.equal(game.selectScenario(scenarioId).ok, true);
    game.updateSettings({ roundsTotal: 2, buyerMax: 100, sellerMin: 60 });
    const players = ['Аня', 'Борис', 'Вера', 'Глеб'].map((name) => (
      game.addOrReconnectPlayer({ name }).player
    ));

    assert.equal(game.start().ok, true);
    const firstRoundAssignments = assignmentsByPlayer(game.publicStateForTeacher());
    settleCurrentRound(game);
    assert.equal(game.nextRound().ok, true);
    const secondRoundAssignments = assignmentsByPlayer(game.publicStateForTeacher());

    for (const player of players) {
      const first = firstRoundAssignments.get(player.id);
      const second = secondRoundAssignments.get(player.id);
      assert.equal(second.role, first.role === 'buyer' ? 'seller' : 'buyer', scenarioId);
      assert.notEqual(second.partnerId, first.partnerId, scenarioId);
    }
  }
});

test('scenario can be changed after final without resetting connected players', () => {
  const game = createBuyAndSellGame();
  game.updateSettings({ roundsTotal: 1 });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  assert.equal(game.submitOffer(buyer.id, 80).ok, true);
  assert.equal(game.acceptOffer(seller.id).ok, true);
  assert.equal(game.publicStateForTeacher().phase, 'game_over');
  assert.equal(game.publicStateForPlayer(buyer.id).phase, 'game_over');

  const selected = game.selectScenario('scenario-2');
  assert.equal(selected.ok, true);
  const teacherState = game.publicStateForTeacher();
  const buyerState = game.publicStateForPlayer(buyer.id);

  assert.equal(teacherState.phase, 'lobby');
  assert.equal(teacherState.activeScenarioId, 'scenario-2');
  assert.equal(teacherState.playerCount, 2);
  assert.equal(teacherState.history.length, 0);
  assert.equal(buyerState.me.playerId, buyer.id);
  assert.equal(buyerState.me.role, null);
  assert.equal(game.start().ok, true);
});

test('odd player gets match fill partner for the training round', () => {
  const game = createBuyAndSellGame();
  game.addOrReconnectPlayer({ name: 'Аня' });
  game.addOrReconnectPlayer({ name: 'Борис' });
  const extra = game.addOrReconnectPlayer({ name: 'Вера' }).player;
  assert.equal(game.start().ok, true);

  const extraState = game.publicStateForPlayer(extra.id);
  assert.equal(extraState.me.partner.isBot, true);
  assert.equal(extraState.me.partner.name.endsWith('Bot'), true);
  assert.equal(extraState.pair.openData, true);
  assert.equal(extraState.progress.unpairedCount, 0);
});

test('scenario 2 hides partner values from players and allows risky first offers', () => {
  const game = createBuyAndSellGame({ random: () => 0.5 });
  assert.equal(game.selectScenario('scenario-2').ok, true);
  game.updateSettings({ buyerMax: 100, sellerMin: 60 });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;

  assert.equal(game.start().ok, true);

  const buyerState = game.publicStateForPlayer(buyer.id);
  const sellerState = game.publicStateForPlayer(seller.id);
  assert.equal(buyerState.scenario.openData, false);
  assert.equal(buyerState.pair.firstMoverRole, 'buyer');
  assert.equal(Number.isFinite(buyerState.pair.buyerMax), true);
  assert.equal(buyerState.pair.sellerMin, null);
  assert.equal(sellerState.pair.buyerMax, null);
  assert.equal(Number.isFinite(sellerState.pair.sellerMin), true);

  const riskyOffer = buyerState.pair.sellerMin === null
    ? game.submitOffer(buyer.id, buyerState.pair.offerRange.min)
    : null;
  assert.equal(riskyOffer.ok, true);
  assert.equal(riskyOffer.dealPreview.sellerBenefit < 0, true);

  const blocked = game.acceptOffer(seller.id);
  assert.equal(blocked.blocked, true);
  assert.match(blocked.error, /минимума Seller/);

  const rejected = game.rejectOffer(seller.id);
  assert.equal(rejected.ok, true);
  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.round.result.impossibleOffers, 1);
  assert.equal(teacherState.round.result.pairs[0].noDealReason, 'below_seller_minimum');
});

test('scenario 2 uses teacher configured price bounds for private values and offers', () => {
  const game = createBuyAndSellGame({ random: () => 0.5 });
  assert.equal(game.selectScenario('scenario-2').ok, true);
  const settings = game.updateSettings({ buyerMax: 100, sellerMin: 60 });
  assert.equal(settings.buyerMax, 100);
  assert.equal(settings.sellerMin, 60);
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  assert.equal(game.start().ok, true);

  const buyerState = game.publicStateForPlayer(buyer.id);
  const sellerState = game.publicStateForPlayer(seller.id);
  const teacherState = game.publicStateForTeacher();
  assert.equal(buyerState.pair.offerRange.min, 60);
  assert.equal(sellerState.pair.offerRange.max, 100);
  assert.ok(teacherState.pairs[0].buyerMax >= 60);
  assert.ok(teacherState.pairs[0].buyerMax <= 100);
  assert.ok(teacherState.pairs[0].sellerMin >= 60);
  assert.ok(teacherState.pairs[0].sellerMin <= 100);
  assert.match(game.submitOffer(buyer.id, 12).error, /Минимум/);
});

test('scenario 2 always creates economically possible pairs', () => {
  for (const randomValue of [0, 0.1, 0.35, 0.5, 0.75, 0.99]) {
    const game = createBuyAndSellGame({ random: () => randomValue });
    assert.equal(game.selectScenario('scenario-2').ok, true);
    game.updateSettings({ buyerMax: 100, sellerMin: 60 });
    game.addOrReconnectPlayer({ name: 'Аня' });
    game.addOrReconnectPlayer({ name: 'Борис' });

    assert.equal(game.start().ok, true);

    const pair = game.publicStateForTeacher().pairs[0];
    assert.ok(pair.buyerMax > pair.sellerMin, `expected possible pair for random=${randomValue}`);
    assert.ok(pair.totalSurplus > 0, `expected positive surplus for random=${randomValue}`);
    assert.ok(pair.totalSurplus >= 15, `expected classroom-friendly surplus for random=${randomValue}`);
  }
});

test('scenario 2 changes first mover from buyer to seller in round two', () => {
  const game = createBuyAndSellGame({ random: () => 0.5 });
  game.selectScenario('scenario-2');
  game.updateSettings({ roundsTotal: 2, buyerMax: 10, sellerMin: 5 });
  const firstPlayer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const secondPlayer = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  game.start();

  let teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.pairs[0].firstMoverRole, 'buyer');
  assert.equal(game.submitOffer(teacherState.pairs[0].firstMoverId, teacherState.pairs[0].sellerMin).ok, true);
  assert.equal(game.acceptOffer(teacherState.pairs[0].responderId).ok, true);
  assert.equal(game.nextRound().ok, true);

  teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.pairs[0].firstMoverRole, 'seller');
  assert.equal(new Set([firstPlayer.id, secondPlayer.id]).has(teacherState.pairs[0].firstMoverId), true);
});

test('scenario 2 records both benefits for an accepted first offer', () => {
  const randomValues = [0, 0.99];
  const game = createBuyAndSellGame({ random: () => randomValues.shift() ?? 0.5 });
  assert.equal(game.selectScenario('scenario-2').ok, true);
  game.updateSettings({ buyerMax: 10, sellerMin: 5 });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  assert.equal(game.start().ok, true);

  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.pairs[0].buyerMax, 10);
  assert.equal(teacherState.pairs[0].sellerMin, 5);
  assert.equal(game.submitOffer(buyer.id, 7).ok, true);
  assert.equal(game.acceptOffer(seller.id).ok, true);

  const buyerState = game.publicStateForPlayer(buyer.id);
  assert.equal(buyerState.me.lastResult.price, 7);
  assert.equal(buyerState.me.lastResult.benefit, 3);
  assert.equal(buyerState.me.lastResult.partnerBenefit, 2);
});

test('scenario 3 alternates first mover role and accepts after one counter offer', () => {
  const game = createBuyAndSellGame({ random: () => 0 });
  assert.equal(game.selectScenario('scenario-3').ok, true);
  game.updateSettings({ buyerMax: 100, sellerMin: 60 });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;

  assert.equal(game.start().ok, true);
  let teacherState = game.publicStateForTeacher();
  let pair = teacherState.pairs[0];
  assert.equal(pair.firstMoverRole, 'buyer');
  assert.equal(pair.firstMoverId, buyer.id);
  assert.equal(pair.turnRole, 'buyer');
  assert.equal(pair.turnPlayerId, buyer.id);
  assert.match(game.submitOffer(seller.id, pair.sellerMin).error, /Первую цену/);

  assert.equal(game.submitOffer(buyer.id, pair.sellerMin).ok, true);
  teacherState = game.publicStateForTeacher();
  pair = teacherState.pairs[0];
  assert.equal(pair.currentOffer.stage, 'first_offer');
  assert.equal(pair.turn, 'response');
  assert.equal(pair.turnPlayerId, seller.id);

  assert.match(game.rejectOffer(seller.id).error, /принять или предложить/);
  const counterPrice = pair.sellerMin + 5;
  assert.match(game.submitOffer(seller.id, pair.sellerMin).error, /должна отличаться/);
  assert.equal(game.submitOffer(seller.id, counterPrice).ok, true);

  teacherState = game.publicStateForTeacher();
  pair = teacherState.pairs[0];
  assert.equal(pair.currentOffer.stage, 'counter_offer');
  assert.equal(pair.offerActionsCount, 2);
  assert.equal(pair.counterOffersCount, 1);
  assert.equal(pair.turn, 'final_response');
  assert.equal(pair.turnPlayerId, buyer.id);

  const accepted = game.acceptOffer(buyer.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.deal.price, counterPrice);

  teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.round.result.counterOffers, 1);
  assert.equal(teacherState.round.result.dealsAfterFirstOffer, 0);
  assert.equal(teacherState.round.result.dealsAfterCounterOffer, 1);

  const buyerState = game.publicStateForPlayer(buyer.id);
  const sellerState = game.publicStateForPlayer(seller.id);
  assert.equal(buyerState.me.lastResult.price, counterPrice);
  assert.equal(sellerState.me.lastResult.price, counterPrice);
  assert.equal(buyerState.me.lastResult.partnerBenefit, sellerState.me.lastResult.benefit);

  assert.equal(game.nextRound().ok, true);
  teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.pairs[0].firstMoverRole, 'seller');
});

test('scenario 3 final rejection is available only after a counter offer', () => {
  const game = createBuyAndSellGame({ random: () => 0 });
  assert.equal(game.selectScenario('scenario-3').ok, true);
  game.updateSettings({ buyerMax: 100, sellerMin: 60 });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;

  assert.equal(game.start().ok, true);
  let pair = game.publicStateForTeacher().pairs[0];
  assert.equal(game.submitOffer(buyer.id, pair.sellerMin).ok, true);
  assert.match(game.rejectOffer(seller.id).error, /принять или предложить/);

  pair = game.publicStateForTeacher().pairs[0];
  assert.equal(game.submitOffer(seller.id, pair.sellerMin + 5).ok, true);
  const rejected = game.rejectOffer(buyer.id);

  assert.equal(rejected.ok, true);
  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.pairs[0].status, 'no_deal');
  assert.equal(teacherState.pairs[0].noDealReason, 'possible_but_rejected');
});

test('scenario 4 keeps repeated partners and shows private pair history', () => {
  const game = createBuyAndSellGame({ random: () => 0 });
  assert.equal(game.selectScenario('scenario-4').ok, true);
  game.updateSettings({ roundsTotal: 2, buyerMax: 100, sellerMin: 60 });
  const players = ['Аня', 'Борис', 'Вера', 'Глеб'].map((name) => (
    game.addOrReconnectPlayer({ name }).player
  ));

  assert.equal(game.start().ok, true);
  const firstRoundAssignments = assignmentsByPlayer(game.publicStateForTeacher());
  settleCurrentRound(game);
  assert.equal(game.nextRound().ok, true);
  const secondRoundAssignments = assignmentsByPlayer(game.publicStateForTeacher());

  for (const player of players) {
    const first = firstRoundAssignments.get(player.id);
    const second = secondRoundAssignments.get(player.id);
    assert.equal(second.partnerId, first.partnerId);
    assert.equal(second.role, first.role);
  }

  const playerState = game.publicStateForPlayer(players[0].id);
  assert.equal(playerState.scenario.repeatedPairs, true);
  assert.equal(playerState.pair.roundInPair, 2);
  assert.equal(playerState.pair.repeatedPairHistory.length, 1);
  assert.equal(playerState.pair.pairReputation.successfulDeals, 1);
  assert.equal(playerState.pair.repeatedPairHistory[0].dealSuccess, true);
});

test('scenario 4 swaps roles in round three without changing partners', () => {
  const game = createBuyAndSellGame({ random: () => 0 });
  assert.equal(game.selectScenario('scenario-4').ok, true);
  game.updateSettings({ roundsTotal: 3, buyerMax: 100, sellerMin: 60 });
  const players = ['Аня', 'Борис'].map((name) => (
    game.addOrReconnectPlayer({ name }).player
  ));

  assert.equal(game.start().ok, true);
  const firstRoundAssignments = assignmentsByPlayer(game.publicStateForTeacher());
  settleCurrentRound(game);
  assert.equal(game.nextRound().ok, true);
  settleCurrentRound(game);
  assert.equal(game.nextRound().ok, true);
  const thirdRoundAssignments = assignmentsByPlayer(game.publicStateForTeacher());

  for (const player of players) {
    const first = firstRoundAssignments.get(player.id);
    const third = thirdRoundAssignments.get(player.id);
    assert.equal(third.partnerId, first.partnerId);
    assert.equal(third.role, first.role === 'buyer' ? 'seller' : 'buyer');
  }
});

test('scenario 4 retains both successful deals in each player’s history', () => {
  const game = createBuyAndSellGame({ random: () => 0 });
  assert.equal(game.selectScenario('scenario-4').ok, true);
  game.updateSettings({ roundsTotal: 2, buyerMax: 100, sellerMin: 60 });
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;

  assert.equal(game.start().ok, true);
  settleCurrentRound(game);
  assert.equal(game.nextRound().ok, true);
  settleCurrentRound(game);

  const buyerState = game.publicStateForPlayer(buyer.id);
  const sellerState = game.publicStateForPlayer(seller.id);
  for (const { me } of [buyerState, sellerState]) {
    assert.deepEqual(me.history.map(item => item.roundNumber), [1, 2]);
    assert.ok(me.history.every(item => item.dealSuccess));
    assert.deepEqual(me.lastResult, me.history[1]);
  }
});

test('bot controller seeds 10 buy/sell pairs for simulation', () => {
  const game = createBuyAndSellGame();
  const bots = createBuyAndSellBotController({ game });

  const result = bots.addBots({ pairs: 10 });
  assert.equal(result.ok, true);
  assert.equal(result.addedCount, 20);

  const lobbyState = game.publicStateForTeacher();
  assert.equal(lobbyState.playerCount, 20);
  assert.equal(lobbyState.players.every((player) => player.isBot), true);
  assert.equal(lobbyState.players[0].name, 'AkamasBot');
  assert.equal(lobbyState.players[19].name, 'MaroniBot');
  assert.equal(new Set(lobbyState.players.map((player) => player.name)).size, 20);
  assert.equal(lobbyState.players.every((player) => player.name.endsWith('Bot')), true);

  assert.equal(game.start().ok, true);
  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.pairs.length, 10);
  assert.equal(teacherState.pairs.every((pair) => pair.buyer.isBot && pair.seller.isBot), true);
});

test('all 20 test bots can join after a new player replaces the automatic partner', () => {
  const game = createBuyAndSellGame();
  const bots = createBuyAndSellBotController({ game });
  game.addOrReconnectPlayer({ name: 'Аня' });
  const firstName = game.publicStateForTeacher().matchFillBotName;
  game.addOrReconnectPlayer({ name: 'Борис' });
  assert.equal(bots.addBots({ pairs: 10 }).addedCount, 20);
  assert.equal(bots.addBots({ pairs: 10 }).addedCount, 0);
  const state = game.publicStateForTeacher();
  assert.equal(state.humanPlayerCount, 2);
  assert.equal(state.botCount, 20);
  assert.equal(state.matchFillBotActive, false);
  assert.equal(new Set(state.players.map(player => player.name)).size, 22);
  assert.ok(state.players.every(player => player.name !== firstName));
  assert.equal(game.start().ok, true);
  assert.equal(game.publicStateForTeacher().pairs.length, 11);
});

test('bot names stay unique across repeated fills, reconnections and a restored session', () => {
  const game = createBuyAndSellGame();
  const bots = createBuyAndSellBotController({ game });
  const used = new Set();
  for (let batch = 0; batch < 15; batch++) {
    const result = bots.addBots({ pairs: 10 });
    assert.equal(result.addedCount, 20);
    const players = game.publicStateForTeacher().players;
    for (const player of players) {
      assert.match(player.name, /^[A-Z][a-zA-Z]+Bot$/);
      assert.equal(player.name, player.botNameBase + 'Bot');
      assert.equal(player.name, player.botDisplayName);
      assert.equal(player.name, player.virtualLabel);
      assert.equal(player.botNamePoolVersion, 'cyprus-1');
      assert.ok(!used.has(player.name));
      used.add(player.name);
    }
    const first = players[0];
    const reconnect = game.addOrReconnectPlayer({ playerId: first.id, isBot: true, name: 'AkamasBot' });
    assert.equal(reconnect.player.name, first.name);
    assert.equal(bots.clearBots().ok, true);
    game.restore(game.snapshot());
  }
  assert.equal(used.size, 300);
});

test('names skip existing nicknames regardless of case, and the test pair limit is independent of names', () => {
  const game = createBuyAndSellGame();
  const bots = createBuyAndSellBotController({ game });
  game.addOrReconnectPlayer({ name: 'AKAMASbot' });
  assert.equal(game.publicStateForTeacher().matchFillBotName, 'TroodosBot');
  game.addOrReconnectPlayer({ name: 'PaphosBot' });
  assert.equal(bots.publicState().maxPairs, 10);
  assert.ok(bots.addBots({ pairs: 11 }).error);
  assert.equal(game.publicStateForTeacher().botCount, 0);
  const result = bots.addBots({ pairs: 10 });
  assert.equal(result.addedCount, 20);
  assert.equal(result.addedPlayers[0].name, 'LarnacaBot');
  assert.equal(new Set(game.publicStateForTeacher().players.map(p => p.name.toLowerCase())).size, 22);
});

test('digital market starts a shared bid ask board with private values', () => {
  const game = createBuyAndSellGame();
  assert.equal(game.selectScenario('digital-market').ok, true);
  const players = ['Аня', 'Борис', 'Вера', 'Глеб'].map((name) => (
    game.addOrReconnectPlayer({ name }).player
  ));

  assert.equal(game.start().ok, true);
  const teacherState = game.publicStateForTeacher();
  const firstPlayerState = game.publicStateForPlayer(players[0].id);

  assert.equal(teacherState.scenario.market, true);
  assert.equal(teacherState.pairs.length, 0);
  assert.equal(teacherState.market.participants.length, 4);
  assert.equal(teacherState.market.maxDeals, 2);
  assert.equal(teacherState.market.participants.filter((item) => item.role === 'buyer').length, 2);
  assert.equal(teacherState.market.participants.filter((item) => item.role === 'seller').length, 2);
  assert.equal(firstPlayerState.pair, null);
  assert.equal(firstPlayerState.market.participant.role, 'buyer');
  assert.equal(firstPlayerState.market.participant.value, 10);
  assert.equal(firstPlayerState.market.offerRange.max, 10);
});

test('digital market offer can be accepted into one public deal', () => {
  const game = createBuyAndSellGame();
  assert.equal(game.selectScenario('digital-market').ok, true);
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  assert.equal(game.start().ok, true);

  const offer = game.postMarketOffer(buyer.id, 8);
  assert.equal(offer.ok, true);
  const sellerState = game.publicStateForPlayer(seller.id);
  assert.equal(sellerState.market.availableOffers[0].canAccept, true);
  assert.equal(sellerState.market.availableOffers[0].price, 8);

  const accepted = game.acceptMarketOffer(seller.id, offer.offer.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.deal.price, 8);
  assert.equal(accepted.deal.buyerBenefit, 2);
  assert.equal(accepted.deal.sellerBenefit, 4);

  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.round.result.completedPairs, 1);
  assert.equal(teacherState.round.result.market.completedDeals, 1);
  assert.equal(game.publicStateForPlayer(buyer.id).me.lastResult.benefit, 2);
  assert.equal(game.publicStateForPlayer(seller.id).me.lastResult.benefit, 4);
});

test('digital market blocks accepting an infeasible bid', () => {
  const game = createBuyAndSellGame();
  assert.equal(game.selectScenario('digital-market').ok, true);
  const buyer = game.addOrReconnectPlayer({ name: 'Аня' }).player;
  const seller = game.addOrReconnectPlayer({ name: 'Борис' }).player;
  assert.equal(game.start().ok, true);

  const offer = game.postMarketOffer(buyer.id, 3);
  assert.equal(offer.ok, true);
  const blocked = game.acceptMarketOffer(seller.id, offer.offer.id);

  assert.match(blocked.error, /минимума Seller/);
  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'decision');
  assert.equal(teacherState.market.completedDeals, 0);
  assert.equal(teacherState.market.bids.length, 1);
});

test('enabled bots can trade digital market to a classroom-sized result', () => {
  const game = createBuyAndSellGame();
  const timers = createQueuedTimers();
  let bots;
  bots = createBuyAndSellBotController({
    game,
    random: () => 0.5,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    settings: {
      acceptProbability: 1,
      minActionDelayMs: 0,
      maxActionDelayMs: 0
    },
    onStateChange: () => bots.handleStateChanged()
  });

  assert.equal(game.selectScenario('digital-market').ok, true);
  assert.equal(bots.addBots({ pairs: 10 }).ok, true);
  assert.equal(game.start().ok, true);
  bots.setEnabled(true);
  bots.handleStateChanged();
  timers.runAll(500);
  if (game.publicStateForTeacher().phase === 'decision') {
    assert.equal(game.finishRound('teacher').ok, true);
  }

  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.ok(teacherState.round.result.completedPairs >= 6);
  assert.ok(teacherState.round.result.averagePrice >= 6);
  assert.ok(teacherState.round.result.averagePrice <= 9);
});

test('enabled bots randomly offer prices and settle all bot pairs', () => {
  const game = createBuyAndSellGame();
  const timers = createQueuedTimers();
  let bots;
  bots = createBuyAndSellBotController({
    game,
    random: () => 0.5,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    settings: {
      acceptProbability: 1,
      minActionDelayMs: 0,
      maxActionDelayMs: 0
    },
    onStateChange: () => bots.handleStateChanged()
  });

  assert.equal(bots.addBots({ pairs: 10 }).ok, true);
  assert.equal(game.start().ok, true);
  bots.setEnabled(true);
  bots.handleStateChanged();
  timers.runAll();

  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'result');
  assert.equal(teacherState.round.result.totalPairs, 10);
  assert.equal(teacherState.round.result.completedPairs, 10);
  assert.equal(teacherState.round.result.averagePrice, 80);
});

test('bot auto-advance can run a full multi-round simulation', () => {
  const game = createBuyAndSellGame();
  const timers = createQueuedTimers();
  let bots;
  bots = createBuyAndSellBotController({
    game,
    random: () => 0.5,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    settings: {
      acceptProbability: 1,
      minActionDelayMs: 0,
      maxActionDelayMs: 0,
      autoAdvanceDelayMs: 0
    },
    onStateChange: () => bots.handleStateChanged()
  });

  game.updateSettings({ roundsTotal: 2 });
  assert.equal(bots.addBots({ pairs: 1 }).ok, true);
  assert.equal(game.start().ok, true);
  bots.setEnabled(true);
  bots.setAutoAdvance(true);
  bots.handleStateChanged();
  timers.runAll();

  const teacherState = game.publicStateForTeacher();
  assert.equal(teacherState.phase, 'game_over');
  assert.equal(teacherState.history.length, 2);
  assert.equal(teacherState.history.every((round) => round.completedPairs === 1), true);
});


test('last round finishes without another command for every scenario and close reason', () => {
  for (const id of ['dictator','ultimatum','scenario-1','scenario-2','scenario-3','scenario-4','digital-market']) {
    for (const reason of ['teacher','timer']) {
      let clock = 1000;
      const game = createBuyAndSellGame({ now: () => clock });
      game.selectScenario(id);
      game.updateSettings({roundsTotal:2});
      for (const name of ['Анна','Борис']) game.addOrReconnectPlayer({name});
      assert.ok(game.start().ok);
      game.finishRound('teacher');
      assert.equal(game.publicStateForTeacher().phase,'result',id);
      assert.ok(game.nextRound().ok);
      if (reason==='timer') {
        clock=game.publicStateForTeacher().timerEndsAt+1;
        assert.ok(game.maybeExpireRound());
      } else assert.ok(game.finishRound().ok);
      const state=game.publicStateForTeacher();
      assert.equal(state.phase,'game_over',id);
      assert.equal(state.history[1].finishReason,reason);
      assert.equal(state.discussionRounds.length,2);
      assert.equal(game.publicStateForDashboard().dashboardView,'summary');
      assert.equal(game.updateDashboardView('lesson'),'lesson');
      assert.ok(game.nextRound().error);
      assert.equal(game.publicStateForTeacher().history.length,2);
    }
  }
});
