import test from 'node:test';
import assert from 'node:assert/strict';
import { discussionPrompt, outcomeSegments, trainingTotals } from './roundReview.js';

const deal = price => ({
  buyerMax: 100, sellerMin: 60,
  deal: { price, buyerBenefit: 100 - price, sellerBenefit: price - 60 }
});

test('training chart counts only realized benefits and tracks unclaimed coins separately', () => {
  const missed = { buyerMax: 100, sellerMin: 60, firstOffer: {price: 80} };
  const pairs = [deal(74), deal(100), missed];
  assert.deepEqual(trainingTotals(pairs), {buyer:26, seller:54, unclaimed:40, total:120});
  assert.deepEqual(outcomeSegments({pairs, totalPairs:3}, 1).map(s => s.value), [26,54,40]);
  assert.deepEqual(outcomeSegments({pairs:[deal(60)], totalPairs:1}, 1).map(s => s.value), [40,0]);
  assert.deepEqual(trainingTotals([missed]), {buyer:0, seller:0, unclaimed:40, total:40});
});

test('discussion distinguishes equal, uneven, indivisible, and missed splits', () => {
  const round = {completedPairs:1, totalPairs:1};
  assert.match(discussionPrompt({...round,pairs:[deal(80)]}, 1), /поднять/);
  assert.match(discussionPrompt({...round,pairs:[deal(74)]}, 1), /поровну/);
  const odd = {buyerMax:99, sellerMin:60, deal:{price:80, buyerBenefit:19,sellerBenefit:20}};
  assert.match(discussionPrompt({...round,pairs:[odd]}, 1), /почти/);
  assert.match(discussionPrompt({...round,completedPairs:0}, 1), /обе стороны/);
});

test('private scenarios use counts only, and a counteroffer is counted once', () => {
  const round = {totalPairs:5, completedPairs:3, dealsAfterFirstOffer:1, dealsAfterCounterOffer:2,
    get pairs() { throw new Error('private pair data'); }};
  assert.deepEqual(outcomeSegments(round, 2).map(s => s.value), [3,2]);
  for (const order of [3,4]) assert.deepEqual(outcomeSegments(round, order).map(s => s.value), [1,2,2]);
});

test('the market chart counts individual participants, including an unmatched participant', () => {
  const round = {market:{},completedPairs:2, sellersWithoutDeal:2,buyersWithoutDeal:1};
  assert.deepEqual(outcomeSegments(round,5).map(s => s.value), [4,3]);
});
