// Projections use completed results only. The key stays internal, even on a named slide.
export function reviewPlayers(history) {
  const people = new Map();
  history.forEach(({pairs, market}, index) => {
    function record(id, person, role, pair) {
      if (!people.has(id)) people.set(id, {
        name:person.name, bot:Boolean(person.isBot), rounds:Array(history.length).fill(null)
      });
      const row = people.get(id);
      row.name = person.name;
      row.rounds[index] = {
        role, price:pair?.deal?.price ?? null,
        gain:pair?.deal?.[role+'Benefit'] ?? 0,
        outcome:pair?.deal ? (pair.counterOffer ? 'counter' : 'deal') : pair?.noDealReason ?? 'unmatched'
      };
    }
    // Market pairs contain settled trades only. Unmatched players still took part.
    for (const p of market?.participants || []) record(p.playerId, p, p.role);
    for (const pair of pairs) {
      for (const role of ['buyer','seller']) record(pair[role].id, pair[role], role, pair);
    }
  });
  return [...people.values()].sort((a,b) => Number(a.bot)-Number(b.bot) || a.name.localeCompare(b.name,'ru'));
}

function roundFigures({roundNumber, pairs, possibleMarketSurplus}) {
  const prices = pairs.filter(p=>p.deal).map(p=>p.deal.price);
  const sum = fn => pairs.reduce((n,p)=>n+fn(p),0);
  const buyer = sum(p=>p.deal?.buyerBenefit ?? 0);
  const seller = sum(p=>p.deal?.sellerBenefit ?? 0);
  const possible = possibleMarketSurplus ?? sum(p=>p.totalSurplus);
  return {
    roundNumber, buyer, seller, possible, missed:possible-buyer-seller, count:prices.length,
    low:prices.length ? Math.min(...prices) : null,
    high:prices.length ? Math.max(...prices) : null,
    mean:prices.length ? sum(p=>p.deal?.price ?? 0)/prices.length : null
  };
}

// Counting compatible matches requires a different pairing from maximising surplus.
// Give the cheapest remaining seller to the least wealthy compatible buyer.
function maximumDeals(market) {
  const limits = role => market.participants.filter(p=>p.role===role).map(p=>p.value).sort((a,b)=>a-b);
  const sellers = limits('seller');
  let sold = 0;
  for (const budget of limits('buyer')) if (sold<sellers.length && budget>=sellers[sold]) sold++;
  return sold;
}

const count = (rows, predicate) => rows.filter(predicate).length;
const timeout = p => ['timeout','impossible_timeout'].includes(p.noDealReason);
const rate = (items, condition) => ({value:count(items, condition), total:items.length});

function focus(history, order) {
  const pairs = history.flatMap(r=>r.pairs);
  if (order===1) {
    const {buyerMax, sellerMin} = pairs[0];
    const prices = new Set([sellerMin,Math.min(sellerMin+1,buyerMax),Math.floor((buyerMax+sellerMin)/2)]);
    return {examples:[...prices].map(price=>({price, buyer:buyerMax-price, seller:price-sellerMin}))};
  }
  if (order===2) {
    return {rates:['buyer','seller'].map(role=>{
      const offers = pairs.filter(p=>p.firstOffer && p.firstMoverRole===role);
      return rate(offers,p=>p.deal);
    }), skipped:count(pairs,p=>!p.firstOffer)};
  }
  if (order===3) {
    const offered = pairs.filter(p=>p.firstOffer);
    const valid = p => p.firstOffer.price>=p.sellerMin && p.firstOffer.price<=p.buyerMax;
    const outside = offered.filter(p=>!valid(p));
    const inside = offered.filter(valid);
    return {
      rates:[rate(outside,p=>p.deal),rate(inside,p=>p.counterOffer && !p.deal && !timeout(p) && p.noDealReason!=='facilitator_finished')],
      timedOut:count(pairs,timeout), stopped:count(pairs,p=>p.noDealReason==='facilitator_finished')
    };
  }
  if (order===4) {
    const groups = [[],[],[],[]];
    for (let i=1;i<history.length;i++) {
      const previous = history[i-1].pairs;
      for (const pair of history[i].pairs) {
        const last = previous.find(p=>[p.buyer.id,p.seller.id].includes(pair.buyer.id) &&
          [p.buyer.id,p.seller.id].includes(pair.seller.id));
        if (last) groups[(pair.buyer.isBot || pair.seller.isBot ? 2 : 0)+(last.deal ? 1 : 0)].push(pair);
      }
    }
    return {rates:groups.map(group=>rate(group,p=>p.deal))};
  }
  return {market:history.map(r=>({
    roundNumber:r.roundNumber, count:r.completedPairs, max:maximumDeals(r.market),
    gain:r.totalMarketSurplus, possible:r.possibleMarketSurplus
  }))};
}

export function reviewSlide(history, order, selection) {
  if (!history.length || !Number.isInteger(order) || order<1 || order>5) return null;
  const {kind, page=0} = selection || {};
  if (!Number.isInteger(page) || page<0) return null;
  const slide = {kind,page};
  if (kind==='players' || kind==='player' || (kind==='overview' && order===1)) {
    const list = kind==='overview' ? history.at(-1).pairs : reviewPlayers(history);
    if (kind==='players') {
      // Sort the whole scenario before paging. Ties keep the roster order.
      for (const person of list) {
        person.totalGain = person.rounds.reduce((sum, round) => sum + (round?.gain ?? 0), 0);
      }
      list.sort((a,b) => b.totalGain - a.totalGain);
    }
    const size = kind==='player' ? 1 : 6;
    if (page*size>=list.length) return null;
    slide.pages = Math.ceil(list.length/size);
    if (kind==='player') slide.player = list[page];
    if (kind==='players') slide.players = list.slice(page*size,(page+1)*size);
    if (kind==='overview') slide.pairs = list.slice(page*size,(page+1)*size).map(({number,totalSurplus,deal})=>({
      number,totalSurplus,deal:deal && {price:deal.price,buyerBenefit:deal.buyerBenefit,sellerBenefit:deal.sellerBenefit}
    }));
    return slide;
  }
  if (page!==0) return null;
  if (kind==='overview') return slide;
  if (kind==='trend' && history.length>1) return {...slide, rounds: history.map(r=>({
    ...roundFigures(r), attempts:r.market ? maximumDeals(r.market) : r.totalPairs
  }))};
  if (kind==='prices' || kind==='gains') return {...slide, rounds:history.map(roundFigures)};
  if (kind==='focus') return {...slide, ...focus(history,order)};
  return null;
}
