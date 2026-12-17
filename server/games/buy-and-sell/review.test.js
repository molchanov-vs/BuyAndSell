import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuyAndSellGame} from './engine.js';
import {reviewSlide,reviewPlayers} from './review.js';

const person=(id,isBot=false)=>({id,name:'Участник '+id,isBot});
const pair=(n,price)=>({
  number:n,buyer:person(2*n),seller:person(2*n+1),buyerMax:100,sellerMin:60,totalSurplus:40,
  firstOffer:{price:price ?? 80},firstMoverRole:'buyer',
  deal:price==null?null:{price,buyerBenefit:100-price,sellerBenefit:price-60}
});
const round=(...prices)=>({roundNumber:1,totalPairs:prices.length,pairs:prices.map((p,i)=>pair(i+1,p))});

test('open training shows transaction prices, individual shares, skipped gains and price examples',()=>{
  const first=round(94,73);
  const last={...round(null,60),roundNumber:2};
  const page=reviewSlide([first],1,{kind:'overview'});
  assert.deepEqual(page.pairs.map(p=>[p.deal.price,p.deal.buyerBenefit,p.deal.sellerBenefit]),[[94,6,34],[73,27,13]]);
  assert.ok(!JSON.stringify(page).includes('Участник'));
  const {rounds}=reviewSlide([first,last],1,{kind:'trend'});
  assert.deepEqual(rounds[0],{roundNumber:1,attempts:2,count:2,mean:83.5,high:94,low:73,buyer:33,seller:47,possible:80,missed:0});
  assert.equal(rounds[1].missed,40);
  assert.equal(rounds[1].mean,60);
  assert.equal(reviewSlide([round(null)],1,{kind:'prices'}).rounds[0].mean,null);
  assert.deepEqual(reviewSlide([first],1,{kind:'focus'}).examples.map(p=>[p.price,p.buyer,p.seller]),[[60,40,0],[61,39,1],[80,20,20]]);
  const custom=round(90);
  Object.assign(custom.pairs[0],{sellerMin:75,buyerMax:94});
  assert.deepEqual(reviewSlide([custom],1,{kind:'focus'}).examples.map(p=>p.price),[75,76,84]);
});

test('first offers, counteroffers, timeouts and forced stops have independent denominators',()=>{
  const one=round(80,null,83,null,null,null);
  const [a,b,c,d,e,f]=one.pairs;
  a.firstOffer.price=55;
  a.counterOffer={price:80};
  b.firstOffer.price=50;
  b.noDealReason='impossible_timeout';
  for (const p of [d,e,f]) p.counterOffer={price:95};
  d.noDealReason='possible_but_rejected';
  e.noDealReason='timeout';
  f.noDealReason='facilitator_finished';
  c.firstMoverRole='seller';
  assert.deepEqual(reviewSlide([one],2,{kind:'focus'}).rates,[{value:1,total:5},{value:1,total:1}]);
  const slide=reviewSlide([one],3,{kind:'focus'});
  assert.deepEqual(slide.rates,[{value:1,total:2},{value:1,total:4}]);
  assert.equal(slide.timedOut,2);
  assert.equal(slide.stopped,1);
});

test('repeat meetings match identities after role changes and separate bot pairs',()=>{
  const first=round(null,80);
  const next=round(82,null);
  first.pairs[1].buyer.isBot=next.pairs[1].buyer.isBot=true;
  const p=next.pairs[0];
  [p.seller,p.buyer]=[p.buyer,p.seller];
  next.pairs.reverse();
  assert.deepEqual(reviewSlide([first,next],4,{kind:'focus'}).rates,[
    {value:1,total:1},{value:0,total:0},{value:0,total:0},{value:0,total:1}
  ]);
});

test('market separates maximum trade count from maximum gain, includes unmatched participants',()=>{
  const participants=[6,10,6,10].map((value,i)=>({playerId:i+1,value,name:'Участник '+(i+1),role:i<2?'buyer':'seller'}));
  const history=[{roundNumber:1,market:{participants},possibleMarketSurplus:4,totalMarketSurplus:4,completedPairs:1,
    pairs:[{buyer:person(2),seller:person(3),deal:{price:6,buyerBenefit:4,sellerBenefit:0}}]}];
  assert.deepEqual(reviewSlide(history,5,{kind:'focus'}).market,[{roundNumber:1,count:1,max:2,gain:4,possible:4}]);
  const people=reviewPlayers(history);
  assert.equal(people.length,4);
  assert.deepEqual(people.map(p=>p.rounds[0].price),[null,6,6,null]);
  assert.deepEqual(people.map(p=>p.rounds[0].gain),[0,4,0,0]);
  assert.equal(reviewSlide(history,5,{kind:'gains'}).rounds[0].missed,0);
});

test('host controls named pages, tablet and projector match; restore, invalid requests and new round',()=>{
  const game=createBuyAndSellGame();
  const ids=Array.from({length:14},(_,i)=>game.addOrReconnectPlayer({name:'Участник '+i}).player.id);
  game.start();
  const tablet=()=>game.publicStateForPlayer(ids[0]);
  game.updateDashboardView('lesson',{kind:'player',page:0});
  assert.equal(tablet().review,undefined);
  game.finishRound();
  for(const [kind,page] of [['overview',1],['prices',0],['gains',0],['players',2],['player',13]]){
    game.updateDashboardView('lesson',{kind,page});
    const slide=game.publicStateForDashboard().review;
    assert.equal(slide.kind,kind);
    assert.deepEqual(tablet().review,slide);
    assert.equal(tablet().reviewRoster,undefined);
    assert.equal(game.publicStateForDashboard().reviewRoster,undefined);
    if(kind==='players')assert.equal(slide.players.length,2);
    if(kind==='overview')assert.equal(slide.pairs[0].number,7);
    if(kind==='player')assert.equal(slide.player.name,game.publicStateForTeacher().reviewRoster[13].name);
  }
  const last=tablet().review;
  game.restore(game.snapshot());
  for(const bad of [{kind:'player',page:14},{kind:'players',page:-1},{kind:'unknown'},null]){
    game.updateDashboardView('lesson',bad);
    assert.deepEqual(tablet().review,last);
  }
  game.nextRound();
  assert.equal(tablet().review,undefined);
  game.finishRound();
  game.updateDashboardView('lesson',{kind:'trend'});
  assert.equal(tablet().review.rounds.length,2);
});

test('intro experiments keep personal breakdowns on the teacher console',()=>{
  for(const id of ['dictator','ultimatum']){
    const game=createBuyAndSellGame();
    game.selectScenario(id);
    const a=game.addOrReconnectPlayer({name:'Аня'}).player;
    game.addOrReconnectPlayer({name:'Егор'});
    game.start();
    game.finishRound();
    game.updateDashboardView('lesson',{kind:'player',page:0});
    assert.equal(game.publicStateForTeacher().reviewRoster.length,2);
    for(const view of [game.publicStateForDashboard(),game.publicStateForPlayer(a.id)]){
      assert.equal(view.review,undefined);
      assert.equal(view.reviewRoster,undefined);
      assert.deepEqual(view.history,[]);
      assert.notEqual(view.dashboardView,'lesson');
    }
  }
});

test('all players sorts by scenario gains across roles and pages, leaving individual navigation unchanged',()=>{
  const first=round(80,90,null,60);
  const last=round(80,100,null,90);
  const swapped=last.pairs[3];
  [swapped.buyer,swapped.seller]=[swapped.seller,swapped.buyer];
  first.pairs[3].buyer.isBot=swapped.seller.isBot=true;
  const history=[first,last];
  const pages=[0,1].map(page=>reviewSlide(history,1,{kind:'players',page}));
  assert.deepEqual(pages.map(p=>p.players.length),[6,2]);
  assert.deepEqual(pages.flatMap(p=>p.players.map(row=>[row.name,row.totalGain])),[
    [5,70],[8,70],[2,40],[3,40],[4,10],[9,10],[6,0],[7,0]
  ].map(([id,gain])=>[person(id).name,gain]));
  assert.equal(reviewSlide(history,1,{kind:'player',page:0}).player.name,person(2).name);
});
