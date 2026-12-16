// Only use the open training limits. An unsigned offer earns neither side anything.
export function trainingTotals(pairs) {
  let buyer = 0, seller = 0, unclaimed = 0;
  for (const pair of pairs) {
    if (pair.deal) {
      buyer += pair.deal.buyerBenefit;
      seller += pair.deal.sellerBenefit;
    } else {
      unclaimed += Math.max(0, pair.buyerMax - pair.sellerMin);
    }
  }
  return { buyer, seller, unclaimed, total: buyer + seller + unclaimed };
}

export function discussionPrompt(round, order) {
  if (order === 1) {
    if (!round.completedPairs) return 'Какая цена устроила бы обе стороны?';
    if (round.completedPairs < round.totalPairs) return 'Что помешало остальным парам договориться?';
    const {buyer, seller} = trainingTotals(round.pairs);
    if (buyer === seller) return 'Если поднять цену на 1, у кого станет больше монет?';
    if (round.pairs.length === 1) {
      return (buyer + seller) % 2 === 0
        ? 'При какой цене вы разделили бы выгоду поровну?'
        : 'Какой ценой можно почти уравнять выгоду?';
    }
    return buyer > seller ? 'Почему покупатели получили больше?' : 'Почему продавцы получили больше?';
  }
  if (order === 2) return 'Как выбрать цену, если граница партнёра скрыта?';
  if (order === 3) return round.counterOffers ? 'Когда встречная цена помогла договориться?' : 'Когда стоит предложить свою цену?';
  if (order === 4) return round.roundNumber > 1 ? 'Как прошлая сделка повлияла на ваш выбор?' : 'Что вы запомните о партнёре к следующему раунду?';
  return 'Когда стоит подождать лучшей цены?';
}

export function outcomeSegments(round, order) {
  if (order === 1) {
    const {buyer, seller, unclaimed} = trainingTotals(round.pairs);
    const single = round.totalPairs === 1;
    return [
      {kind:'buyer', title:single ? 'Покупатель' : 'Покупатели', value:buyer},
      {kind:'seller', title:single ? 'Продавец' : 'Продавцы', value:seller},
      ...(unclaimed ? [{kind:'unused', title:'Не получили', value:unclaimed}] : [])
    ];
  }
  if (round.market) {
    return [
      {kind:'done', title:'Со сделкой', value:2 * round.completedPairs},
      {kind:'unused', title:'Без сделки', value:round.buyersWithoutDeal + round.sellersWithoutDeal}
    ];
  }
  const missed = {kind:'unused', title:'Без сделки', value:round.totalPairs - round.completedPairs};
  if (order === 3 || order === 4) {
    return [
      {kind:'done', title:'С первой цены', value:round.dealsAfterFirstOffer},
      {kind:'counter', title:'Со встречной', value:round.dealsAfterCounterOffer},
      missed
    ];
  }
  return [{kind:'done', title:'Со сделкой', value:round.completedPairs}, missed];
}
