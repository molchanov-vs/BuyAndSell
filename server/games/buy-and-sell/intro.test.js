import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBuyAndSellGame} from './engine.js';
import {generateAiInsights} from '../../platform/aiInsights.js';

function setup(key,count=2) {
  const g=createBuyAndSellGame();
  g.selectScenario(key);
  for(let i=0;i<count;i++) g.addOrReconnectPlayer({name:'Участник '+i});
  g.updateSettings({sellerMin:40,buyerMax:80});
  assert.equal(g.start().ok,true);
  return g;
}

test('dictator splits 100 once without consent, rotates roles and hides partner',async()=>{
  const g=setup('dictator',4);
  const old=g.publicStateForTeacher().pairs;
  for(const [i,p] of old.entries()){
    assert.equal(p.sellerMin,0);assert.equal(p.buyerMax,100);
    assert.ok(g.submitOffer(p.seller.id,50).error);
    for(const n of [null,-1,1.1,101])assert.ok(g.submitOffer(p.buyer.id,n).error);
    assert.ok(g.submitOffer(p.buyer.id,100*i).ok);
    assert.ok(g.rejectOffer(p.seller.id).error);
    assert.ok(g.submitOffer(p.buyer.id,20).error);
    const v=g.publicStateForPlayer(p.seller.id);
    assert.equal(v.pair.status,'deal');
    assert.equal(v.me.partner,undefined);
    assert.equal(v.pair.share,100*i);
    assert.deepEqual(v.history,[]);
  }
  assert.equal(g.publicStateForDashboard().intro.dictator.mean,50);
  assert.deepEqual(g.publicStateForDashboard().pairs,[]);
  assert.equal(g.publicStateForTeacher().history[0].pairs[1].deal.sellerBenefit,100);
  assert.equal((await generateAiInsights(g.publicStateForTeacher(),{apiKey:''})).source,'local');
  g.nextRound();
  for(const p of g.publicStateForTeacher().pairs){
    assert.ok(old.some(o=>o.buyer.id===p.seller.id && o.seller.id!==p.buyer.id));
  }
});

test('ultimatum counts explicit refusals separately from timeouts and preserves both games',()=>{
  const g=setup('dictator',6);
  g.finishRound('teacher');g.nextRound();g.finishRound('teacher');
  assert.equal(g.publicStateForTeacher().phase,'game_over');
  assert.ok(g.selectScenario('ultimatum').ok);
  g.start();
  const [a,b,c]=g.publicStateForTeacher().pairs;
  g.submitOffer(a.buyer.id,10);
  assert.ok(g.submitOffer(a.seller.id,50).error);
  assert.ok(g.rejectOffer(a.seller.id).ok);
  g.submitOffer(b.buyer.id,0);
  assert.ok(g.acceptOffer(b.seller.id).ok);
  g.submitOffer(c.buyer.id,20);
  g.finishRound('timer');
  const data=g.publicStateForDashboard();
  assert.equal(data.intro.dictator.count,0);
  const {mean,refused,accepted,skipped,recipientLoss,proposerLoss}=data.intro.ultimatum;
  assert.deepEqual([mean,refused,accepted,skipped,recipientLoss,proposerLoss],[10,1,1,1,10,90]);
  assert.deepEqual(data.comparison,{});
  assert.equal(g.updateDashboardView('experiments'),'experiments');
  g.reset();
  assert.deepEqual(g.publicStateForDashboard().intro,{});
});

test('bot pairs count by default in both games and can be filtered without altering results',()=>{
  const game=setup('dictator',3);
  for(const id of ['dictator','ultimatum']){
    if(id==='ultimatum'){
      game.selectScenario(id);
      game.start();
    }
    for(let i=0;i<2;i++){
      const pairs=game.publicStateForTeacher().pairs;
      assert.equal(pairs.length,2);
      for(const p of pairs){
        const bot=p.buyer.isBot || p.seller.isBot;
        assert.ok(game.submitOffer(p.buyer.id,bot?60:20).ok);
        if(id==='ultimatum') assert.ok((bot?game.rejectOffer(p.seller.id):game.acceptOffer(p.seller.id)).ok);
      }
      if(!i) game.nextRound();
    }
  }
  const check=(included)=>{
    for (const view of [game.publicStateForDashboard(),game.publicStateForTeacher()]){
      assert.equal(view.includeIntroBots,included);
      for(const r of Object.values(view.intro)){
        assert.equal(r.count,included?4:2);
        assert.equal(r.mean,included?40:20);
        assert.equal(r.botPairs,included?2:0);
        assert.equal(r.excluded,included?0:2);
      }
      assert.equal(view.intro.ultimatum.refused,included?2:0);
    }
  };
  check(true);
  game.setIntroBots(false);
  check(false);
  game.setIntroBots(true);
  check(true);
  game.setIntroBots(false);
  game.reset();
  assert.equal(game.publicStateForTeacher().includeIntroBots,true);
});

test('experiments default to two and four rounds, projection validates chart number',()=>{
  const game=setup('dictator');
  assert.equal(game.publicStateForTeacher().settings.roundsTotal,2);
  game.finishRound(); game.nextRound(); game.finishRound();
  game.selectScenario('ultimatum');
  assert.equal(game.publicStateForTeacher().settings.roundsTotal,4);
  game.start();
  assert.notEqual(game.updateDashboardView('experiments',2),'experiments');
  game.finishRound();
  for(let n=1;n<=6;n++){
    game.updateDashboardView('experiments',n);
    assert.equal(game.publicStateForDashboard().introChart,n);
  }
  for(const n of [0,7,2.5,'1'])game.updateDashboardView('experiments',n);
  assert.equal(game.publicStateForTeacher().introChart,6);
  game.nextRound();
  assert.equal(game.publicStateForDashboard().dashboardView,'summary');
});

test('comparison includes 0 and 10, excludes 11, and separates unanswered from refused offers',()=>{
  const g=setup('ultimatum',10);
  const pairs=g.publicStateForTeacher().pairs;
  for(const [i,n] of [0,10,11,50,100].entries()){
    const p=pairs[i];
    g.submitOffer(p.buyer.id,n);
    if(i===0)g.rejectOffer(p.seller.id);
    else if(i!==4)g.acceptOffer(p.seller.id);
  }
  g.finishRound('timer');
  const r=g.publicStateForDashboard().intro.ultimatum;
  assert.equal(r.small,2);
  assert.equal(r.equal,1);
  assert.equal(r.mean,34.2);
  assert.equal(r.decisions,4);
  assert.equal(r.proposerMean,57.3);
  assert.deepEqual([r.received,r.lost,r.unresolved,r.available],[300,100,100,500]);
  assert.equal(r.groups.reduce((n,g)=>n+g.count,0),5);
});
