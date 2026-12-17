// Only finished rounds enter the classroom charts. No identities or individual market limits.
export function summarizeLessonRound(result, startedAt) {
  const { pairs, market, roundNumber } = result;
  const summary = {
    roundNumber, deals: result.completedPairs, attempts: result.totalPairs,
    earned: market ? result.totalMarketSurplus : 0,
    possible: market ? result.possibleMarketSurplus : 0
  };
  if (market) {
    const limits = role => market.participants.filter(p => p.role === role).map(p => p.value);
    return {
      ...summary, buyers: limits('buyer').sort((a,b) => b-a),
      sellers: limits('seller').sort((a,b) => a-b),
      prices: market.deals.map(d => ({ price: d.price, seconds: Math.max(0, (d.finishedAt-startedAt)/1000) }))
    };
  }
  summary.pairs = pairs.map(p => {
    const buyer = p.deal?.buyerBenefit ?? 0;
    const seller = p.deal?.sellerBenefit ?? 0;
    summary.earned += buyer + seller;
    summary.possible += p.totalSurplus;
    let outcome = 'unfinished';
    if (p.deal) outcome = p.counterOffer ? 'counter' : 'first';
    else if (['timeout','impossible_timeout'].includes(p.noDealReason)) outcome = 'timeout';
    else if (['possible_but_rejected','rejected'].includes(p.noDealReason)) outcome = 'rejected';
    else if (['below_seller_minimum','above_buyer_maximum','impossible'].includes(p.noDealReason)) outcome = 'outside';
    return { share:p.firstOffer?.price ?? null, bot:Boolean(p.buyer?.isBot || p.seller?.isBot), number:p.number, group:p.repeatedPairId, buyer, seller, outcome, possible:p.totalSurplus };
  });
  return summary;
}

export function lessonComparison(rounds) {
  return Object.fromEntries(Object.entries(rounds).map(([id, list]) => {
    const sum = key => list.reduce((total,row) => total + row[key], 0);
    return [id, { rounds:list.length, attempts:sum('attempts'), deals:sum('deals'), earned:sum('earned'), possible:sum('possible') }];
  }));
}
