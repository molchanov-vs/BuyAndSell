export const BADGE_CATALOG = {
  first_deal: {
    id: 'first_deal',
    title: 'Первая сделка',
    description: 'Ты впервые заключил успешную сделку с выгодой.',
    version: 1,
    priority: 20
  },
  valid_offer: {
    id: 'valid_offer',
    title: 'В диапазоне',
    description: 'Твое предложение подходило для сделки обеим сторонам.',
    version: 1,
    priority: 80
  },
  balanced_split: {
    id: 'balanced_split',
    title: 'Ровный сплит',
    description: 'Вы оба получили почти одинаковую выгоду.',
    version: 1,
    priority: 40
  },
  good_first_offer: {
    id: 'good_first_offer',
    title: 'Умный первый ход',
    description: 'Первое предложение сразу помогло заключить сделку.',
    version: 1,
    priority: 21
  },
  saved_negotiation: {
    id: 'saved_negotiation',
    title: 'Спас переговоры',
    description: 'Встречное предложение помогло заключить сделку.',
    version: 1,
    priority: 22
  },
  fair_play: {
    id: 'fair_play',
    title: 'Fair Play',
    description: 'Ты выбрал распределение, которое сам согласился бы принять.',
    version: 1,
    priority: 42
  },
  insight_paid_off: {
    id: 'insight_paid_off',
    title: 'Инсайт окупился',
    description: 'Информация помогла принять выгодное решение.',
    version: 1,
    priority: 10
  },
  trust_worked: {
    id: 'trust_worked',
    title: 'Доверие сработало',
    description: 'Вы с тем же партнером договорились два раунда подряд.',
    version: 1,
    priority: 11
  },
  chain_completed: {
    id: 'chain_completed',
    title: 'Цепочка собрана',
    description: 'Supplier, Seller и Buyer завершили оба шага.',
    version: 1,
    priority: 12
  }
};

const BADGE_SCENARIOS = {
  first_deal: new Set(['scenario-1', 'scenario-2', 'scenario-3', 'scenario-4', 'scenario-6', 'scenario-8']),
  valid_offer: new Set(['scenario-1', 'scenario-2', 'scenario-3', 'scenario-4', 'scenario-8']),
  balanced_split: new Set(['scenario-1', 'scenario-2', 'scenario-3', 'scenario-4', 'scenario-6', 'scenario-8']),
  good_first_offer: new Set(['scenario-2', 'scenario-3', 'scenario-4', 'scenario-8']),
  saved_negotiation: new Set(['scenario-3', 'scenario-4', 'scenario-6', 'scenario-8']),
  fair_play: new Set(['scenario-5']),
  insight_paid_off: new Set(['scenario-8']),
  trust_worked: new Set(['scenario-4', 'scenario-6']),
  chain_completed: new Set(['scenario-7'])
};

const P2P_BADGE_IDS = [
  'first_deal',
  'valid_offer',
  'balanced_split',
  'good_first_offer',
  'saved_negotiation',
  'trust_worked'
];

function scenarioAllowsBadge(scenario, badgeId) {
  const allowed = BADGE_SCENARIOS[badgeId];
  if (!allowed) return false;
  return allowed.has(scenario?.key);
}

function publicBadgeEvent(event) {
  const catalog = BADGE_CATALOG[event.id] || {};
  return {
    id: event.id,
    title: event.title || catalog.title || event.id,
    description: event.description || catalog.description || '',
    version: event.version || catalog.version || 1,
    roundNumber: event.roundNumber,
    scenarioId: event.scenarioId,
    role: event.role,
    isNew: Boolean(event.isNew),
    count: event.count || 1,
    shownToPlayer: Boolean(event.shownToPlayer)
  };
}

export function publicBadgeCollection(player) {
  return (player.badges || []).map((badge) => ({
    id: badge.id,
    title: badge.title,
    description: badge.description,
    version: badge.version,
    count: badge.count,
    firstAwardedAt: badge.firstAwardedAt,
    lastAwardedAt: badge.lastAwardedAt
  }));
}

export function publicBadgeHistory(player) {
  return (player.badgeHistory || []).map(publicBadgeEvent);
}

export function publicLastBadges(player) {
  return (player.lastBadges || []).map(publicBadgeEvent);
}

function ensureBadgeState(player) {
  player.badges ||= [];
  player.badgeHistory ||= [];
  player.badgeCounts ||= {};
  player.lastBadges ||= [];
}

function playerHadPositiveDeal(player) {
  return (player.history || []).some((result) => result.dealSuccess && result.benefit > 0);
}

function positiveBenefitForPlayer(pair, playerId) {
  if (!pair?.deal) return null;
  if (pair.buyer?.id === playerId) {
    return {
      role: 'buyer',
      benefit: pair.deal.buyerBenefit,
      partnerBenefit: pair.deal.sellerBenefit,
      share: pair.deal.buyerShare
    };
  }
  if (pair.seller?.id === playerId) {
    return {
      role: 'seller',
      benefit: pair.deal.sellerBenefit,
      partnerBenefit: pair.deal.buyerBenefit,
      share: pair.deal.sellerShare
    };
  }
  return null;
}

function hasBalancedSplit(pair) {
  const buyerBenefit = pair.deal?.buyerBenefit ?? 0;
  const sellerBenefit = pair.deal?.sellerBenefit ?? 0;
  if (buyerBenefit <= 0 || sellerBenefit <= 0) return false;
  if (Math.abs(buyerBenefit - sellerBenefit) <= 1) return true;
  return pair.deal.buyerShare >= 0.4
    && pair.deal.buyerShare <= 0.6
    && pair.deal.sellerShare >= 0.4
    && pair.deal.sellerShare <= 0.6;
}

function firstOfferIsFeasible(pair) {
  const price = pair.firstOffer?.price;
  if (!Number.isFinite(price)) return false;
  return price >= pair.sellerMin && price <= pair.buyerMax;
}

function firstOfferWasAcceptedWithoutCounter(pair) {
  if (!pair.deal || !pair.firstOffer) return false;
  if (!Array.isArray(pair.offers)) {
    return (pair.offersCount || 0) <= 2 && pair.deal.proposedBy === pair.firstOffer.proposerId;
  }
  const actionsBeforeAccepted = (pair.offers || [])
    .filter((offer) => offer.acceptedAt == null || offer.acceptedAt <= pair.deal.finishedAt);
  const offerActions = actionsBeforeAccepted.filter((offer) => offer.action === 'offer');
  const hadFailedAction = actionsBeforeAccepted.some((offer) => ['rejected', 'blocked'].includes(offer.action));
  return offerActions.length === 1
    && !hadFailedAction
    && pair.deal.proposedBy === pair.firstOffer.proposerId;
}

function wasSavedNegotiation(pair) {
  if (!pair.deal) return false;
  if (!Array.isArray(pair.offers)) return (pair.offersCount || 0) > 2;
  const offers = pair.offers || [];
  const offerActions = offers.filter((offer) => offer.action === 'offer');
  return offerActions.length > 1;
}

function samePairMembers(left, right) {
  const leftIds = [left?.buyer?.id, left?.seller?.id].filter(Boolean).sort();
  const rightIds = [right?.buyer?.id, right?.seller?.id].filter(Boolean).sort();
  return leftIds.length === 2
    && rightIds.length === 2
    && leftIds[0] === rightIds[0]
    && leftIds[1] === rightIds[1];
}

function previousPairForSamePlayers(history, pair) {
  for (let index = (history || []).length - 1; index >= 0; index -= 1) {
    const previousPair = (history[index].pairs || []).find((item) => samePairMembers(item, pair));
    if (previousPair) return previousPair;
  }
  return null;
}

function updateBadgeInventory(player, event) {
  const existing = player.badges.find((badge) => badge.id === event.id);
  if (existing) {
    existing.count = event.count;
    existing.lastAwardedAt = event.awardedAt;
    return;
  }

  const catalog = BADGE_CATALOG[event.id];
  player.badges.push({
    id: event.id,
    title: catalog.title,
    description: catalog.description,
    version: catalog.version,
    count: event.count,
    firstAwardedAt: event.awardedAt,
    lastAwardedAt: event.awardedAt
  });
}

function createBadgeEvent({ badgeId, player, pair, scenario, roleContext, triggerEvent, now }) {
  const catalog = BADGE_CATALOG[badgeId];
  const count = (player.badgeCounts[badgeId] || 0) + 1;
  player.badgeCounts[badgeId] = count;

  return {
    id: badgeId,
    title: catalog.title,
    description: catalog.description,
    version: catalog.version,
    playerId: player.id,
    roundNumber: pair.roundNumber,
    scenarioId: scenario.key,
    role: roleContext.role,
    pairId: pair.id,
    badgeScope: badgeId === 'balanced_split' || badgeId === 'trust_worked' ? 'pair' : 'individual',
    triggerEvent,
    dealSuccess: Boolean(pair.deal),
    dealPrice: pair.deal?.price ?? null,
    firstOfferPrice: pair.firstOffer?.price ?? null,
    counterOfferPrice: pair.counterOffer?.price ?? null,
    playerSurplus: roleContext.benefit ?? null,
    partnerSurplus: roleContext.partnerBenefit ?? null,
    totalSurplus: pair.totalSurplus ?? null,
    surplusShare: roleContext.share ?? null,
    awardedAt: now(),
    shownToPlayer: false,
    isNew: count === 1,
    count
  };
}

function collectBadge(candidate, player, eventsByPlayer, roundAwardKeys) {
  const key = `${player.id}:${candidate.badgeId}`;
  if (roundAwardKeys.has(key)) return;
  roundAwardKeys.add(key);
  ensureBadgeState(player);
  const event = createBadgeEvent({ ...candidate, player });
  updateBadgeInventory(player, event);
  player.badgeHistory.push(event);
  eventsByPlayer[player.id] ||= [];
  eventsByPlayer[player.id].push(event);
}

function collectPairDealBadges({ pair, players, scenario, history, now, eventsByPlayer, roundAwardKeys }) {
  if (!pair.deal) return;
  const pairPlayerIds = [pair.buyer?.id, pair.seller?.id].filter(Boolean);
  const proposer = players[pair.firstOffer?.proposerId];
  const firstOfferAccepted = firstOfferWasAcceptedWithoutCounter(pair);
  const savedNegotiation = wasSavedNegotiation(pair);
  const previousPair = previousPairForSamePlayers(history, pair);
  const trustWorked = Boolean(previousPair?.deal);

  for (const playerId of pairPlayerIds) {
    const player = players[playerId];
    if (!player) continue;
    if (player.isBot) continue;
    ensureBadgeState(player);
    const roleContext = positiveBenefitForPlayer(pair, playerId);
    if (!roleContext) continue;

    if (scenarioAllowsBadge(scenario, 'first_deal') && roleContext.benefit > 0 && !playerHadPositiveDeal(player)) {
      collectBadge({
        badgeId: 'first_deal',
        pair,
        scenario,
        roleContext,
        triggerEvent: 'deal_success',
        now
      }, player, eventsByPlayer, roundAwardKeys);
    }

    if (scenarioAllowsBadge(scenario, 'balanced_split') && hasBalancedSplit(pair)) {
      collectBadge({
        badgeId: 'balanced_split',
        pair,
        scenario,
        roleContext,
        triggerEvent: 'deal_success',
        now
      }, player, eventsByPlayer, roundAwardKeys);
    }

    if (scenarioAllowsBadge(scenario, 'trust_worked') && trustWorked) {
      collectBadge({
        badgeId: 'trust_worked',
        pair,
        scenario,
        roleContext,
        triggerEvent: 'repeated_pair_block',
        now
      }, player, eventsByPlayer, roundAwardKeys);
    }

    if (scenarioAllowsBadge(scenario, 'saved_negotiation') && savedNegotiation) {
      collectBadge({
        badgeId: 'saved_negotiation',
        pair,
        scenario,
        roleContext,
        triggerEvent: 'counter_offer',
        now
      }, player, eventsByPlayer, roundAwardKeys);
    }
  }

  if (
    proposer
    && !proposer.isBot
    && scenarioAllowsBadge(scenario, 'good_first_offer')
    && firstOfferAccepted
    && pair.deal.buyerBenefit > 0
    && pair.deal.sellerBenefit > 0
  ) {
    const roleContext = positiveBenefitForPlayer(pair, proposer.id);
    collectBadge({
      badgeId: 'good_first_offer',
      pair,
      scenario,
      roleContext,
      triggerEvent: pair.deal ? 'deal_success' : 'valid_offer',
      now
    }, proposer, eventsByPlayer, roundAwardKeys);
  }
}

function collectOfferBadges({ pair, players, scenario, now, eventsByPlayer, roundAwardKeys }) {
  if (!scenarioAllowsBadge(scenario, 'valid_offer')) return;
  if (!firstOfferIsFeasible(pair)) return;
  const proposer = players[pair.firstOffer?.proposerId];
  if (!proposer) return;
  if (proposer.isBot) return;
  const roleContext = positiveBenefitForPlayer(pair, proposer.id) || {
    role: pair.buyer?.id === proposer.id ? 'buyer' : 'seller',
    benefit: null,
    partnerBenefit: null,
    share: null
  };

  collectBadge({
    badgeId: 'valid_offer',
    pair,
    scenario,
    roleContext,
    triggerEvent: 'deal_success',
    now
  }, proposer, eventsByPlayer, roundAwardKeys);
}

function compareBadgePriority(left, right) {
  const leftPriority = BADGE_CATALOG[left.id]?.priority ?? 999;
  const rightPriority = BADGE_CATALOG[right.id]?.priority ?? 999;
  return leftPriority - rightPriority || left.awardedAt - right.awardedAt || left.title.localeCompare(right.title, 'ru');
}

export function awardRoundBadges({ roundResult, history = [], players = {}, scenario, now = () => Date.now() }) {
  const eventsByPlayer = {};
  const roundAwardKeys = new Set();

  for (const player of Object.values(players)) {
    ensureBadgeState(player);
    player.lastBadges = [];
  }

  for (const rawPair of roundResult.pairs || []) {
    const pair = { ...rawPair, roundNumber: roundResult.roundNumber };
    collectOfferBadges({ pair, players, scenario, now, eventsByPlayer, roundAwardKeys });
    collectPairDealBadges({ pair, players, scenario, history, now, eventsByPlayer, roundAwardKeys });
  }

  for (const [playerId, events] of Object.entries(eventsByPlayer)) {
    const sortedEvents = events.sort(compareBadgePriority);
    const visibleEvents = sortedEvents.slice(0, 2);
    for (const event of visibleEvents) {
      event.shownToPlayer = true;
    }
    players[playerId].lastBadges = visibleEvents;
  }

  const allEvents = Object.values(eventsByPlayer).flat();
  return {
    eventsByPlayer,
    totalAwarded: allEvents.length,
    shownToPlayers: allEvents.filter((event) => event.shownToPlayer).length,
    catalogSize: P2P_BADGE_IDS.length
  };
}
