import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuyAndSellGame} from './engine.js';

function setup(scenario) {
  const game = createBuyAndSellGame();
  game.selectScenario(scenario);
  const a = game.addOrReconnectPlayer({name:'Первый'}).player;
  const b = game.addOrReconnectPlayer({name:'Второй'}).player;
  game.updateSettings({roundsTotal:2});
  return {game, a, b, tablet: () => game.publicStateForPlayer(a.id)};
}

test('tablets receive only the discussion currently shown, including after restore', () => {
  const {game, tablet} = setup('scenario-1');
  game.start();
  const [pair] = game.publicStateForTeacher().pairs;
  game.submitOffer(pair.firstMoverId, 80);
  game.acceptOffer(pair.responderId);
  assert.equal(tablet().discussionRounds, undefined);
  assert.deepEqual(tablet().round.result, game.publicStateForDashboard().round.result);

  game.updateDashboardView('lesson');
  game.restore(game.snapshot());
  const lesson = tablet();
  assert.equal(lesson.discussionRounds[0].earned, 40);
  assert.equal(lesson.discussionRounds[0].pairs[0].buyer, 20);
  assert.equal(lesson.discussionRounds[0].pairs[0].share, undefined);
  for (const key of ['teacherHints','aiBrief','comparison','players','intro']) assert.equal(lesson[key], undefined);

  game.updateDashboardView('comparison');
  assert.deepEqual(tablet().comparison, game.publicStateForDashboard().comparison);
  assert.equal(tablet().discussionRounds, undefined);
  game.updateDashboardView('wifi');
  assert.equal(tablet().comparison, undefined);
  game.updateDashboardView('lesson');
  game.nextRound();
  assert.equal(tablet().phase, 'decision');
  assert.equal(tablet().discussionRounds, undefined);
});

test('division charts and six comparisons mirror the projector without partner identities', () => {
  const {game, tablet, b} = setup('dictator');
  game.start();
  game.submitOffer(game.publicStateForTeacher().pairs[0].buyer.id, 35);
  assert.equal(tablet().intro, undefined);
  game.updateDashboardView('lesson');
  assert.equal(tablet().intro.dictator.mean, 35);
  for (let chart = 1; chart <= 6; chart++) {
    game.updateDashboardView('experiments', chart);
    game.setIntroBots(chart % 2 === 0);
    const view = tablet();
    assert.equal(view.introChart, chart);
    assert.deepEqual(view.intro, game.publicStateForDashboard().intro);
    assert.equal(view.includeIntroBots, chart % 2 === 0);
    assert.deepEqual(view.history, []);
    assert.equal(view.discussionRounds, undefined);
    assert.equal(view.players, undefined);
    assert.ok(!JSON.stringify(view).includes(b.name));
  }
  game.updateDashboardView('summary');
  assert.equal(tablet().intro, undefined);
});

test('detailed results share only the public ranking fields and only at round end', () => {
  const {game, tablet} = setup('digital-market');
  game.start();
  game.updateDashboardAnalyticsView('advanced');
  assert.equal(tablet().players, undefined);
  game.finishRound('teacher');
  assert.deepEqual(tablet().players, game.publicStateForDashboard().players.map(({id,name,isBot}) => ({id,name,isBot})));
  game.updateDashboardView('lesson');
  assert.equal(tablet().players, undefined);
  assert.deepEqual(tablet().discussionRounds, game.publicStateForDashboard().discussionRounds);
  game.nextRound();
  assert.equal(tablet().players, undefined);
});

test('only published product survey figures reach tablets, never active votes or other answers', () => {
  const {game, tablet, b} = setup('scenario-1');
  const pulse = () => tablet().productPulse;
  game.startProductVote();
  game.submitProductPulseResponse(b.id, {selectedProductIds:['ice-cream','carrot']});
  assert.equal(pulse().aggregates, undefined);
  game.closeProductPulseStep();
  assert.equal(pulse().aggregates.voteSubmitted, 1);
  assert.deepEqual(pulse().aggregates.productVoteDistribution, game.publicStateForDashboard().productPulse.aggregates.productVoteDistribution);
  assert.equal(pulse().aggregates.sellerPriceStats, undefined);
  assert.equal(pulse().responses, undefined);
  game.selectProductPulseProduct('carrot');
  for (const step of ['seller_price','buyer_price']) {
    assert.ok(game.startProductPriceQuestion(step).ok);
    game.submitProductPulseResponse(b.id, {price:75});
    assert.equal(pulse().aggregates, undefined);
    game.closeProductPulseStep();
  }
  game.updateProductPulseDashboardView('price_comparison');
  assert.equal(pulse().aggregates.completedPriceQuestions, 1);
  assert.equal(pulse().aggregates.productVoteDistribution, undefined);
  game.updateDashboardView('join');
  assert.equal(pulse().aggregates, undefined);
});
