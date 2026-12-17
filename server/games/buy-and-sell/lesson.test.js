import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuyAndSellGame } from './engine.js';
import { summarizeLessonRound } from './lesson.js';

test('classroom discussion survives switching and restore, excludes current play, resets for a new class',()=>{
  const game=createBuyAndSellGame();
  const a=game.addOrReconnectPlayer({name:'Маша'}).player;
  game.addOrReconnectPlayer({name:'Макс'});
  game.updateSettings({roundsTotal:1});
  game.start();
  const [pair]=game.publicStateForTeacher().pairs;
  game.submitOffer(pair.firstMoverId,80);
  game.acceptOffer(pair.responderId);
  assert.equal(game.updateDashboardView('lesson'),'lesson');
  const first=game.publicStateForDashboard();
  assert.equal(first.comparison[1].earned,40);
  assert.equal(first.discussionRounds[0].pairs[0].buyer,20);
  assert.equal(first.discussionRounds[0].pairs[0].seller,20);
  assert.ok(!JSON.stringify(first.discussionRounds).includes('Маша'));
  assert.ok(!('comparison' in game.publicStateForPlayer(a.id)));
  assert.equal(game.publicStateForTeacher().phase,'game_over');
  assert.ok(game.selectScenario('scenario-2').ok);
  assert.equal(game.updateDashboardView('comparison'),'comparison');
  assert.equal(game.updateDashboardView('lesson'),'comparison');
  game.updateSettings({roundsTotal:1});
  game.start();
  assert.equal(game.updateDashboardView('comparison'),'summary');
  game.finishRound('teacher');
  game.restore(game.snapshot());
  assert.equal(game.publicStateForDashboard().comparison[2].earned,0);
  assert.equal(game.publicStateForDashboard().comparison[1].earned,40);
  assert.equal(game.publicStateForTeacher().phase,'game_over');
  game.selectScenario('scenario-1');
  game.start();
  game.finishRound('teacher');
  assert.equal(game.publicStateForDashboard().comparison[1].earned,0);
  assert.equal(game.publicStateForDashboard().comparison[1].rounds,1);
  game.reset();
  assert.deepEqual(game.publicStateForDashboard().comparison,{});
});

test('outcomes distinguish rejection, feasibility, unanswered offers and counteroffers',()=>{
  const pairs=['possible_but_rejected','below_seller_minimum','above_buyer_maximum','timeout','facilitator_finished','impossible_timeout'].map(noDealReason=>({noDealReason,totalSurplus:20}));
  pairs.push({deal:{buyerBenefit:15,sellerBenefit:5},counterOffer:{price:75},totalSurplus:20});
  const result=summarizeLessonRound({pairs});
  assert.deepEqual(result.pairs.map(p=>p.outcome),['rejected','outside','outside','timeout','unfinished','timeout','counter']);
  assert.equal(result.earned,20);
  assert.equal(result.possible,140);
});

test('market uses optimal matching denominator and anonymous sorted limits',()=>{
  const market={participants:[{role:'buyer',value:7},{role:'seller',value:6},{role:'buyer',value:9},{role:'seller',value:4}],deals:[{price:6,finishedAt:3500}]};
  const row=summarizeLessonRound({market,totalMarketSurplus:5,possibleMarketSurplus:6},1500);
  assert.deepEqual(row.buyers,[9,7]);
  assert.deepEqual(row.sellers,[4,6]);
  assert.deepEqual(row.prices,[{price:6,seconds:2}]);
  assert.equal(row.possible,6);
  assert.equal(row.earned,5);
});
