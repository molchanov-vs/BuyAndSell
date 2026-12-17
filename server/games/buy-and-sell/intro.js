// The pair engine represents the share sent to B by the price. With limits
// 0 and 100 the existing payoff rule yields exactly (100 - share, share).
function setup(key, order, title) {
  return {
    key, order, title, shortTitle:title, gameId:'buy-and-sell-'+key,
    scenarioType:key, division:true, training:true, openData:true,
    firstMoverMode:'buyer', valueMode:'fixed', maxOffers:1, shufflePairs:true,
    scoring:'no_ranking', teacherHints:[]
  };
}
export const experiments = {
  dictator:setup('dictator','0.1','Диктатор'),
  ultimatum:setup('ultimatum','0.2','Ультиматум')
};
export const divisionSettings = key => ({
  defaultSettings:{roundsTotal:key==='ultimatum'?4:2, buyerMax:100, sellerMin:0, dealSeconds:60},
  options:{roundsTotal:[1,2,3,4],dealSeconds:[30,45,60,90,120]},
  ranges:{buyerMax:{min:100,max:100},sellerMin:{min:0,max:0}}
});

export function divisionStats(rounds, includeBots = true) {
  const all=rounds.flatMap(r=>r.pairs);
  const human=all.filter(p=>!p.bot);
  const pairs=includeBots ? all : human;
  const offers=pairs.filter(p=>Number.isInteger(p.share));
  const rejected=offers.filter(p=>p.outcome==='rejected');
  const completed=offers.filter(p=>p.outcome==='first');
  const accepted=completed.length;
  const decisions=accepted+rejected.length;
  const retained=completed.reduce((sum,p)=>sum+100-p.share,0);
  const total=list=>list.reduce((sum,p)=>sum+p.share,0);
  const groups=[[0,9],[10,19],[20,29],[30,39],[40,49],[50,50],[51,100]];
  return {
    rounds:rounds.length, simulated:!human.length && pairs.length>0,
    botPairs:pairs.length-human.length, excluded:all.length-pairs.length,
    count:offers.length, mean:offers.length?Number((total(offers)/offers.length).toFixed(1)):null,
    equal:offers.filter(p=>p.share===50).length,
    small:offers.filter(p=>p.share<=10).length,
    decisions, proposerMean:decisions?Number((retained/decisions).toFixed(1)):null,
    available:pairs.length*100, received:accepted*100, lost:rejected.length*100,
    unresolved:(pairs.length-decisions)*100,
    accepted, refused:rejected.length, skipped:pairs.length-rejected.length-accepted,
    recipientLoss:total(rejected), proposerLoss:100*rejected.length-total(rejected),
    groups:groups.map(([lo,hi])=>{
      const group=offers.filter(p=>p.share>=lo && p.share<=hi);
      return { label:lo===hi?String(lo):lo+'–'+hi, count:group.length,
        accepted:group.filter(p=>p.outcome==='first').length,
        refused:group.filter(p=>p.outcome==='rejected').length };
    })
  };
}
