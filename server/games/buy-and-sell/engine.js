import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  awardRoundBadges,
  publicBadgeCollection,
  publicBadgeHistory,
  publicLastBadges
} from './badges.js';

const require = createRequire(import.meta.url);
const scenarioConfigs = {
  'scenario-1': require('../../../data/level-1.json'),
  'scenario-2': require('../../../data/level-2.json'),
  'scenario-3': require('../../../data/level-3.json'),
  'scenario-4': require('../../../data/level-4.json'),
  'digital-market': require('../../../data/digital-market.json')
};
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const settingsConfigPaths = {
  'scenario-1': path.resolve(__dirname, '../../../data/level-1-settings.json'),
  'scenario-2': path.resolve(__dirname, '../../../data/level-2-settings.json'),
  'scenario-3': path.resolve(__dirname, '../../../data/level-3-settings.json'),
  'scenario-4': path.resolve(__dirname, '../../../data/level-4-settings.json'),
  'digital-market': path.resolve(__dirname, '../../../data/digital-market-settings.json')
};

const PHASES = {
  LOBBY: 'lobby',
  DECISION: 'decision',
  RESULT: 'result',
  GAME_OVER: 'game_over'
};

const DASHBOARD_VIEWS = {
  JOIN: 'join',
  WIFI: 'wifi',
  SUMMARY: 'summary'
};

const DEFAULT_SCENARIO_KEY = 'scenario-1';

const DIGITAL_MARKET_BUYER_VALUES = [10, 10, 9, 9, 8, 8, 7, 7, 6, 6];
const DIGITAL_MARKET_SELLER_VALUES = [4, 4, 5, 5, 6, 6, 7, 7, 8, 8];

const DEFAULT_SETTINGS_CONFIG = {
  defaultSettings: {
    roundsTotal: 1,
    buyerMax: 10,
    sellerMin: 5,
    dealSeconds: 120
  },
  options: {
    roundsTotal: [1, 2],
    dealSeconds: [60, 90, 120, 180]
  },
  ranges: {
    buyerMax: { min: 1, max: 100 },
    sellerMin: { min: 0, max: 99 }
  }
};

const SCENARIOS = {
  'scenario-1': {
    order: 1,
    key: 'scenario-1',
    gameId: 'buy-and-sell-scenario-1',
    title: 'Сценарий 1. Training Mode: Buyer and Seller',
    shortTitle: 'Training Mode',
    training: true,
    openData: true,
    scoring: 'no_ranking',
    firstMoverMode: 'buyer',
    valueMode: 'fixed',
    shufflePairs: true,
    teacherHints: []
  },
  'scenario-2': {
    order: 2,
    key: 'scenario-2',
    gameId: 'buy-and-sell-scenario-2',
    title: 'Сценарий 2. Закрытые данные: одно предложение',
    shortTitle: 'Закрытые данные',
    training: false,
    openData: false,
    scoring: 'profit',
    firstMoverMode: 'alternating',
    valueMode: 'private_random',
    shufflePairs: true,
    teacherHints: []
  },
  'scenario-3': {
    order: 3,
    key: 'scenario-3',
    gameId: 'buy-and-sell-scenario-3',
    title: 'Сценарий 3. Закрытые данные: короткий диалог',
    shortTitle: 'Короткий диалог',
    training: false,
    openData: false,
    scoring: 'profit',
    firstMoverMode: 'alternating',
    valueMode: 'private_random',
    shufflePairs: true,
    teacherHints: []
  },
  'scenario-4': {
    order: 4,
    key: 'scenario-4',
    gameId: 'buy-and-sell-scenario-4',
    title: 'Сценарий 4. Repeated Pairs: репутация и взаимность',
    shortTitle: 'Repeated Pairs',
    training: false,
    openData: false,
    scoring: 'profit',
    firstMoverMode: 'alternating',
    valueMode: 'private_random',
    repeatedPairs: true,
    repeatedPairRoleMode: 'swap_after_round_2',
    teacherHints: []
  },
  'digital-market': {
    order: 5,
    key: 'digital-market',
    gameId: 'buy-and-sell-digital-market',
    title: 'Групповая игра. Digital Market',
    shortTitle: 'Digital Market',
    training: false,
    openData: false,
    scoring: 'profit',
    scenarioType: 'digital-market',
    market: true,
    valueMode: 'market_grid',
    teacherHints: []
  }
};

const DEFAULT_SCENARIO = scenarioFromKey(DEFAULT_SCENARIO_KEY);

function scenarioFromKey(key = DEFAULT_SCENARIO_KEY) {
  const scenarioKey = SCENARIOS[key] ? key : DEFAULT_SCENARIO_KEY;
  const scenario = SCENARIOS[scenarioKey];
  const fileConfig = scenarioConfigs[scenarioKey] || {};
  return {
    ...scenario,
    ...fileConfig,
    key: scenario.key,
    training: scenario.training,
    openData: scenario.openData,
    scoring: scenario.scoring,
    firstMoverMode: scenario.firstMoverMode,
    valueMode: scenario.valueMode,
    order: scenario.order,
    shufflePairs: scenario.shufflePairs,
    repeatedPairs: scenario.repeatedPairs,
    repeatedPairRoleMode: scenario.repeatedPairRoleMode,
    market: Boolean(scenario.market),
    marketConfig: fileConfig.market || scenario.marketConfig || {},
    teacherHints: fileConfig.teacherHints || scenario.teacherHints || []
  };
}

function publicScenario(scenario) {
  return {
    id: scenario.key,
    order: scenario.order,
    gameId: scenario.gameId,
    title: scenario.title,
    shortTitle: scenario.shortTitle,
    training: scenario.training,
    openData: scenario.openData,
    scoring: scenario.scoring,
    scenarioType: scenario.scenarioType,
    repeatedPairs: Boolean(scenario.repeatedPairs),
    market: Boolean(scenario.market)
  };
}

function publicScenarios() {
  return Object.keys(SCENARIOS).map((key) => publicScenario(scenarioFromKey(key)));
}

function readSettingsConfigFile(scenarioKey = DEFAULT_SCENARIO_KEY) {
  try {
    const settingsConfigPath = settingsConfigPaths[scenarioKey] || settingsConfigPaths[DEFAULT_SCENARIO_KEY];
    return JSON.parse(fs.readFileSync(settingsConfigPath, 'utf8'));
  } catch {
    return {};
  }
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function normalizeNumberList(values, fallback, min, max) {
  const normalized = (Array.isArray(values) ? values : fallback)
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value))
    .map((value) => clampNumber(value, min, max));
  const unique = [...new Set(normalized)];
  return unique.length ? unique : fallback;
}

function normalizeRange(range, fallback) {
  const min = clampNumber(range?.min ?? fallback.min, fallback.min, Number.MAX_SAFE_INTEGER);
  const max = clampNumber(range?.max ?? fallback.max, min, Number.MAX_SAFE_INTEGER);
  return { min, max };
}

function normalizeSettingsConfig(raw = {}) {
  const ranges = {
    buyerMax: normalizeRange(raw.ranges?.buyerMax, DEFAULT_SETTINGS_CONFIG.ranges.buyerMax),
    sellerMin: normalizeRange(raw.ranges?.sellerMin, DEFAULT_SETTINGS_CONFIG.ranges.sellerMin)
  };
  const options = {
    roundsTotal: normalizeNumberList(raw.options?.roundsTotal, DEFAULT_SETTINGS_CONFIG.options.roundsTotal, 1, 6),
    dealSeconds: normalizeNumberList(raw.options?.dealSeconds, DEFAULT_SETTINGS_CONFIG.options.dealSeconds, 15, 600)
  };
  const sellerMin = clampNumber(
    raw.defaultSettings?.sellerMin ?? DEFAULT_SETTINGS_CONFIG.defaultSettings.sellerMin,
    ranges.sellerMin.min,
    ranges.sellerMin.max
  );
  const buyerMax = clampNumber(
    raw.defaultSettings?.buyerMax ?? DEFAULT_SETTINGS_CONFIG.defaultSettings.buyerMax,
    Math.max(ranges.buyerMax.min, sellerMin + 1),
    ranges.buyerMax.max
  );
  const roundsFallback = options.roundsTotal.includes(DEFAULT_SETTINGS_CONFIG.defaultSettings.roundsTotal)
    ? DEFAULT_SETTINGS_CONFIG.defaultSettings.roundsTotal
    : options.roundsTotal[0];
  const dealSecondsFallback = options.dealSeconds.includes(DEFAULT_SETTINGS_CONFIG.defaultSettings.dealSeconds)
    ? DEFAULT_SETTINGS_CONFIG.defaultSettings.dealSeconds
    : options.dealSeconds[0];
  const roundsCandidate = clampNumber(raw.defaultSettings?.roundsTotal, 1, 6);
  const dealSecondsCandidate = clampNumber(raw.defaultSettings?.dealSeconds, 15, 600);

  return {
    defaultSettings: {
      roundsTotal: options.roundsTotal.includes(roundsCandidate) ? roundsCandidate : roundsFallback,
      buyerMax,
      sellerMin,
      dealSeconds: options.dealSeconds.includes(dealSecondsCandidate) ? dealSecondsCandidate : dealSecondsFallback
    },
    options,
    ranges
  };
}

function loadSettingsConfig(scenarioKey = DEFAULT_SCENARIO_KEY) {
  const scenarioConfig = scenarioConfigs[scenarioKey] || scenarioConfigs[DEFAULT_SCENARIO_KEY] || {};
  const fileConfig = readSettingsConfigFile(scenarioKey);
  return normalizeSettingsConfig({
    defaultSettings: {
      ...(scenarioConfig.defaultSettings || {}),
      ...(fileConfig.defaultSettings || {})
    },
    options: {
      roundsTotal: fileConfig.options?.roundsTotal,
      dealSeconds: fileConfig.options?.dealSeconds || scenarioConfig.dealSecondsOptions
    },
    ranges: fileConfig.ranges || {}
  });
}

function publicSettingsControls(settingsConfig) {
  return {
    roundsTotalOptions: settingsConfig.options.roundsTotal,
    dealSecondsOptions: settingsConfig.options.dealSeconds,
    buyerMaxRange: settingsConfig.ranges.buyerMax,
    sellerMinRange: settingsConfig.ranges.sellerMin
  };
}

function cleanPlayerName(name) {
  return String(name || '')
    .normalize('NFKC')
    .replace(/\p{C}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

function normalizePlayerName(name) {
  const homoglyphs = {
    a: 'а',
    b: 'в',
    c: 'с',
    e: 'е',
    h: 'н',
    k: 'к',
    m: 'м',
    o: 'о',
    p: 'р',
    t: 'т',
    x: 'х',
    y: 'у'
  };

  return cleanPlayerName(name)
    .toLocaleLowerCase('ru')
    .replace(/[abcehkmoptxy]/g, (letter) => homoglyphs[letter] || letter);
}

function normalizeSettings(settings = {}, settingsConfig = loadSettingsConfig()) {
  const defaults = settingsConfig.defaultSettings;
  const roundsTotalCandidate = clampNumber(settings.roundsTotal ?? defaults.roundsTotal, 1, 6);
  const roundsTotal = settingsConfig.options.roundsTotal.includes(roundsTotalCandidate)
    ? roundsTotalCandidate
    : defaults.roundsTotal;
  const sellerMin = clampNumber(
    settings.sellerMin ?? defaults.sellerMin,
    settingsConfig.ranges.sellerMin.min,
    settingsConfig.ranges.sellerMin.max
  );
  const buyerMax = clampNumber(
    settings.buyerMax ?? defaults.buyerMax,
    Math.max(settingsConfig.ranges.buyerMax.min, sellerMin + 1),
    settingsConfig.ranges.buyerMax.max
  );
  const dealSecondsCandidate = clampNumber(settings.dealSeconds ?? defaults.dealSeconds, 15, 600);
  const dealSeconds = settingsConfig.options.dealSeconds.includes(dealSecondsCandidate)
    ? dealSecondsCandidate
    : defaults.dealSeconds;

  return {
    roundsTotal,
    buyerMax,
    sellerMin,
    dealSeconds
  };
}

function createInitialState(
  scenarioKey = DEFAULT_SCENARIO_KEY,
  settingsConfig = loadSettingsConfig(scenarioKey),
  settings = normalizeSettings({}, settingsConfig)
) {
  const scenario = scenarioFromKey(scenarioKey);
  return {
    sessionId: crypto.randomUUID(),
    scenarioKey: scenario.key,
    gameId: scenario.gameId,
    title: scenario.title,
    shortTitle: scenario.shortTitle,
    phase: PHASES.LOBBY,
    dashboardView: DASHBOARD_VIEWS.JOIN,
    dashboardAnalyticsView: 'simple',
    settingsConfig,
    settings,
    players: {},
    playerOrder: [],
    roundNumber: 0,
    round: null,
    history: [],
    isPaused: false,
    timerEndsAt: null,
    pausedRemainingMs: null
  };
}

function makePlayer(name, playerId, { isBot = false } = {}) {
  return {
    id: playerId || crypto.randomUUID(),
    name: cleanPlayerName(name),
    connected: true,
    isBot,
    role: null,
    pairId: null,
    lastResult: null,
    history: [],
    badges: [],
    badgeHistory: [],
    badgeCounts: {},
    lastBadges: []
  };
}

function resetRoundPlayer(player) {
  player.role = null;
  player.pairId = null;
  player.lastResult = null;
  player.lastBadges = [];
}

function resetPlayerSessionProgress(player) {
  player.history = [];
  player.lastResult = null;
  player.badges = [];
  player.badgeHistory = [];
  player.badgeCounts = {};
  player.lastBadges = [];
}

function getPartnerId(pair, playerId) {
  if (!pair) return null;
  return pair.buyerId === playerId ? pair.sellerId : pair.buyerId;
}

function pairMemberIds(pair) {
  return [
    pair?.buyerId ?? pair?.buyer?.id,
    pair?.sellerId ?? pair?.seller?.id
  ].filter(Boolean).sort();
}

function samePairMembers(left, right) {
  const leftIds = pairMemberIds(left);
  const rightIds = pairMemberIds(right);
  return leftIds.length === 2
    && rightIds.length === 2
    && leftIds[0] === rightIds[0]
    && leftIds[1] === rightIds[1];
}

function getRolePlayerId(pair, role) {
  if (!pair) return null;
  if (role === 'buyer') return pair.buyerId;
  if (role === 'seller') return pair.sellerId;
  return null;
}

function getPlayerRole(pair, playerId) {
  if (!pair) return null;
  if (pair.buyerId === playerId) return 'buyer';
  if (pair.sellerId === playerId) return 'seller';
  return null;
}

function oppositeRole(role) {
  if (role === 'buyer') return 'seller';
  if (role === 'seller') return 'buyer';
  return null;
}

function offerActionsForPair(pair) {
  return (pair?.offers || []).filter((offer) => offer.action === 'offer');
}

function maxOffersForScenario(scenario) {
  return clampNumber(scenario.maxOffers ?? 1, 1, 4);
}

function randomInteger(min, max, random) {
  const low = Math.ceil(min);
  const high = Math.floor(max);
  if (high <= low) return low;
  return low + Math.floor(random() * (high - low + 1));
}

function firstMoverRoleForScenario(scenario, roundNumber, random) {
  if (scenario.firstMoverMode === 'open') return 'open';
  if (scenario.firstMoverMode === 'buyer') return 'buyer';
  if (scenario.firstMoverMode === 'seller') return 'seller';
  if (roundNumber === 1) return 'buyer';
  if (roundNumber === 2) return 'seller';
  return random() < 0.5 ? 'buyer' : 'seller';
}

function createPairValues(settings, scenario, random) {
  if (scenario.valueMode !== 'private_random') {
    return {
      buyerMax: settings.buyerMax,
      sellerMin: settings.sellerMin
    };
  }

  const low = Math.max(0, settings.sellerMin);
  const high = Math.max(low + 1, settings.buyerMax);
  const availableSurplus = high - low;
  const minSurplus = clampNumber(scenario.minPrivateSurplus ?? 1, 1, availableSurplus);
  const sellerMin = randomInteger(low, high - minSurplus, random);
  return {
    buyerMax: randomInteger(sellerMin + minSurplus, high, random),
    sellerMin
  };
}

function shuffleItems(items, random) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function previousPartnerId(previousRound, playerId) {
  const previousPair = getPairByPlayer(previousRound, playerId);
  return getPartnerId(previousPair, playerId);
}

function previousRole(previousRound, playerId) {
  const previousPair = getPairByPlayer(previousRound, playerId);
  return getPlayerRole(previousPair, playerId);
}

function repeatsPreviousPair(previousRound, buyer, seller) {
  if (!previousRound || !buyer || !seller) return false;
  return previousPartnerId(previousRound, buyer.id) === seller.id;
}

function createSequentialPairPlans(orderedPlayers, roundNumber) {
  const plans = [];
  for (let index = 0; index < orderedPlayers.length; index += 2) {
    const first = orderedPlayers[index];
    const second = orderedPlayers[index + 1];

    if (!first || !second) {
      if (first) plans.push({ observer: first });
      continue;
    }

    const shouldSwapRoles = roundNumber % 2 === 0;
    plans.push({
      buyer: shouldSwapRoles ? second : first,
      seller: shouldSwapRoles ? first : second
    });
  }
  return plans;
}

function createRepeatedPairPlans(orderedPlayers, previousRound, roundNumber, scenario) {
  const playersById = new Map(orderedPlayers.map((player) => [player.id, player]));
  const usedPlayerIds = new Set();
  const plans = [];
  const shouldSwapRoles = scenario.repeatedPairRoleMode === 'swap_after_round_2' && roundNumber >= 3;

  for (const previousPair of previousRound?.pairs || []) {
    const baseBuyer = playersById.get(previousPair.baseBuyerId || previousPair.buyerId);
    const baseSeller = playersById.get(previousPair.baseSellerId || previousPair.sellerId);

    if (baseBuyer && baseSeller) {
      usedPlayerIds.add(baseBuyer.id);
      usedPlayerIds.add(baseSeller.id);
      plans.push({
        buyer: shouldSwapRoles ? baseSeller : baseBuyer,
        seller: shouldSwapRoles ? baseBuyer : baseSeller,
        baseBuyer,
        baseSeller,
        repeatedPairId: previousPair.repeatedPairId || `repeat-${previousPair.number}`,
        roundInPair: (previousPair.roundInPair || 1) + 1
      });
      continue;
    }

    const lonePlayer = baseBuyer || baseSeller;
    if (lonePlayer) {
      usedPlayerIds.add(lonePlayer.id);
      plans.push({ observer: lonePlayer });
    }
  }

  const remainingPlayers = orderedPlayers.filter((player) => !usedPlayerIds.has(player.id));
  return [
    ...plans,
    ...createSequentialPairPlans(remainingPlayers, 1)
  ];
}

function assignUnplacedPlayersToRoleGroups(unplacedPlayers, buyers, sellers, random) {
  for (const player of shuffleItems(unplacedPlayers, random)) {
    if (buyers.length < sellers.length) {
      buyers.push(player);
    } else if (sellers.length < buyers.length) {
      sellers.push(player);
    } else if (random() < 0.5) {
      buyers.push(player);
    } else {
      sellers.push(player);
    }
  }
}

function avoidPreviousPartnerRepeats(buyers, sellers, previousRound) {
  const plannedSellers = [...sellers];
  if (!previousRound || buyers.length < 2) return plannedSellers;

  for (let index = 0; index < buyers.length; index += 1) {
    if (!repeatsPreviousPair(previousRound, buyers[index], plannedSellers[index])) continue;

    for (let swapIndex = 0; swapIndex < plannedSellers.length; swapIndex += 1) {
      if (swapIndex === index) continue;

      const currentSeller = plannedSellers[index];
      const candidateSeller = plannedSellers[swapIndex];
      const otherBuyer = buyers[swapIndex];
      const fixesCurrentPair = !repeatsPreviousPair(previousRound, buyers[index], candidateSeller);
      const keepsOtherPairFresh = !repeatsPreviousPair(previousRound, otherBuyer, currentSeller);
      if (!fixesCurrentPair || !keepsOtherPairFresh) continue;

      plannedSellers[index] = candidateSeller;
      plannedSellers[swapIndex] = currentSeller;
      break;
    }
  }

  return plannedSellers;
}

function createShuffledRoleRotationPairPlans(orderedPlayers, previousRound, random) {
  const buyers = [];
  const sellers = [];
  const unplacedPlayers = [];

  for (const player of orderedPlayers) {
    const nextRole = oppositeRole(previousRole(previousRound, player.id));
    if (nextRole === 'buyer') {
      buyers.push(player);
    } else if (nextRole === 'seller') {
      sellers.push(player);
    } else {
      unplacedPlayers.push(player);
    }
  }

  assignUnplacedPlayersToRoleGroups(unplacedPlayers, buyers, sellers, random);

  const shuffledBuyers = shuffleItems(buyers, random);
  const shuffledSellers = shuffleItems(sellers, random);
  const pairCount = Math.min(shuffledBuyers.length, shuffledSellers.length);
  const pairBuyers = shuffledBuyers.slice(0, pairCount);
  const pairSellers = avoidPreviousPartnerRepeats(
    pairBuyers,
    shuffledSellers.slice(0, pairCount),
    previousRound
  );
  const observers = [
    ...shuffledBuyers.slice(pairCount),
    ...shuffledSellers.slice(pairCount)
  ];

  return [
    ...pairBuyers.map((buyer, index) => ({ buyer, seller: pairSellers[index] })),
    ...observers.map((observer) => ({ observer }))
  ];
}

function createPairPlans(orderedPlayers, roundNumber, scenario, random, previousRound) {
  if (scenario.repeatedPairs && previousRound) {
    return createRepeatedPairPlans(orderedPlayers, previousRound, roundNumber, scenario);
  }
  if (scenario.shufflePairs && previousRound) {
    return createShuffledRoleRotationPairPlans(orderedPlayers, previousRound, random);
  }
  return createSequentialPairPlans(orderedPlayers, roundNumber);
}

function offerRangeForPlayer(pair, playerId, settings, scenario) {
  if (!pair) return null;
  if (scenario.openData) {
    return { min: pair.sellerMin, max: pair.buyerMax };
  }

  const role = pair.buyerId === playerId ? 'buyer' : pair.sellerId === playerId ? 'seller' : null;
  if (role === 'buyer') return { min: settings.sellerMin, max: pair.buyerMax };
  if (role === 'seller') return { min: pair.sellerMin, max: Math.max(pair.sellerMin, settings.buyerMax) };
  return null;
}

function offerFeasibility(pair, price) {
  const buyerSurplusIfAccepted = pair.buyerMax - price;
  const sellerSurplusIfAccepted = price - pair.sellerMin;
  const totalSurplus = pair.buyerMax - pair.sellerMin;
  const dealPossible = buyerSurplusIfAccepted >= 0 && sellerSurplusIfAccepted >= 0;
  let rejectType = dealPossible ? 'possible_but_rejected' : 'impossible';
  if (price < pair.sellerMin) rejectType = 'below_seller_minimum';
  if (price > pair.buyerMax) rejectType = 'above_buyer_maximum';

  return {
    dealPossible,
    buyerSurplusIfAccepted,
    sellerSurplusIfAccepted,
    surplusShareIfAccepted: totalSurplus > 0
      ? {
          buyer: buyerSurplusIfAccepted / totalSurplus,
          seller: sellerSurplusIfAccepted / totalSurplus
        }
      : { buyer: 0, seller: 0 },
    rejectType
  };
}

function getTurnState(pair) {
  if (!pair || pairIsSettled(pair)) {
    return {
      turn: 'finished',
      turnRole: null,
      turnPlayerId: null
    };
  }

  if (pair.currentOffer) {
    return {
      turn: pair.currentOffer.stage === 'counter_offer' ? 'final_response' : 'response',
      turnRole: pair.currentOffer.responderRole || getPlayerRole(pair, pair.currentOffer.responderId),
      turnPlayerId: pair.currentOffer.responderId
    };
  }

  if (pair.firstMoverRole === 'open' && !pair.firstMoverId) {
    return {
      turn: 'first_offer',
      turnRole: 'open',
      turnPlayerId: null
    };
  }

  return {
    turn: 'first_offer',
    turnRole: pair.firstMoverRole,
    turnPlayerId: pair.firstMoverId
  };
}

function computeDeal(pairOrSettings, price) {
  const buyerBenefit = pairOrSettings.buyerMax - price;
  const sellerBenefit = price - pairOrSettings.sellerMin;
  const totalSurplus = pairOrSettings.buyerMax - pairOrSettings.sellerMin;

  return {
    price,
    buyerBenefit,
    sellerBenefit,
    totalSurplus,
    buyerShare: totalSurplus > 0 ? buyerBenefit / totalSurplus : 0,
    sellerShare: totalSurplus > 0 ? sellerBenefit / totalSurplus : 0
  };
}

function publicOffer(offer, players) {
  if (!offer) return null;
  return {
    id: offer.id,
    price: offer.price,
    proposerId: offer.proposerId,
    proposerName: players[offer.proposerId]?.name || 'Игрок',
    responderId: offer.responderId,
    responderName: players[offer.responderId]?.name || 'Партнер',
    responderRole: offer.responderRole || null,
    proposerRole: offer.proposerRole || null,
    stage: offer.stage || 'first_offer',
    sequence: offer.sequence || 1,
    createdAt: offer.createdAt
  };
}

function publicOfferSummary(offer, players) {
  if (!offer) return null;
  return {
    id: offer.id,
    price: offer.price,
    proposerId: offer.proposerId,
    proposerName: players[offer.proposerId]?.name || 'Игрок',
    responderId: offer.responderId,
    responderName: players[offer.responderId]?.name || 'Партнер',
    responderRole: offer.responderRole || null,
    proposerRole: offer.proposerRole || null,
    stage: offer.stage || 'first_offer',
    sequence: offer.sequence || 1,
    action: offer.action,
    acceptedBy: offer.acceptedBy || null,
    rejectedBy: offer.rejectedBy || null,
    rejectType: offer.rejectType || null,
    blockedBy: offer.blockedBy || null,
    blockReason: offer.blockReason || null,
    createdAt: offer.createdAt,
    acceptedAt: offer.acceptedAt || null,
    rejectedAt: offer.rejectedAt || null,
    blockedAt: offer.blockedAt || null
  };
}

function summarizePair(pair, players, settings) {
  const buyer = players[pair.buyerId] || null;
  const seller = players[pair.sellerId] || null;
  const deal = pair.deal ? computeDeal(pair, pair.deal.price) : null;
  const turnState = getTurnState(pair);
  const offerSummaries = pair.offers.map((offer) => publicOfferSummary(offer, players)).filter(Boolean);
  const offerActions = offerSummaries.filter((offer) => offer.action === 'offer');
  const firstOffer = offerSummaries.find((offer) => offer.action === 'offer') || null;
  const counterOffer = offerActions[1] || null;
  const lastOffer = offerSummaries[offerSummaries.length - 1] || null;
  const offerForFeasibility = pair.currentOffer || firstOffer || pair.deal;
  const feasibility = offerForFeasibility
    ? offerFeasibility(pair, offerForFeasibility.price)
    : null;

  return {
    id: pair.id,
    number: pair.number,
    repeatedPairId: pair.repeatedPairId || null,
    roundInPair: pair.roundInPair || null,
    status: pair.status,
    buyer: buyer ? { id: buyer.id, name: buyer.name, connected: buyer.connected, isBot: Boolean(buyer.isBot) } : null,
    seller: seller ? { id: seller.id, name: seller.name, connected: seller.connected, isBot: Boolean(seller.isBot) } : null,
    firstMoverRole: pair.firstMoverRole,
    firstMoverId: pair.firstMoverId,
    firstMoverName: players[pair.firstMoverId]?.name || null,
    responderRole: pair.responderRole,
    responderId: pair.responderId,
    responderName: players[pair.responderId]?.name || null,
    ...turnState,
    buyerMax: pair.buyerMax,
    sellerMin: pair.sellerMin,
    totalSurplus: pair.totalSurplus,
    currentOffer: publicOffer(pair.currentOffer, players),
    firstOffer,
    counterOffer,
    lastOffer,
    offersCount: pair.offers.length,
    offerActionsCount: offerActions.length,
    counterOffersCount: Math.max(0, offerActions.length - 1),
    maxOffers: pair.maxOffers || 1,
    dealPossible: feasibility?.dealPossible ?? null,
    buyerSurplusIfAccepted: feasibility?.buyerSurplusIfAccepted ?? null,
    sellerSurplusIfAccepted: feasibility?.sellerSurplusIfAccepted ?? null,
    surplusShareIfAccepted: feasibility?.surplusShareIfAccepted ?? null,
    rejectType: pair.rejectType || feasibility?.rejectType || null,
    deal: deal
      ? {
          ...deal,
          acceptedBy: pair.deal.acceptedBy,
          proposedBy: pair.deal.proposedBy,
          finishedAt: pair.deal.finishedAt
        }
      : null,
    noDealReason: pair.noDealReason || null
  };
}

function repeatedPairHistoryForPlayer(pair, playerId, history = []) {
  const pairHistory = [];
  for (const roundResult of history) {
    const previousPair = (roundResult.pairs || []).find((item) => samePairMembers(item, pair));
    if (!previousPair) continue;

    const isBuyer = previousPair.buyer?.id === playerId;
    const isSeller = previousPair.seller?.id === playerId;
    if (!isBuyer && !isSeller) continue;

    pairHistory.push({
      roundNumber: roundResult.roundNumber,
      roundInPair: pairHistory.length + 1,
      role: isBuyer ? 'buyer' : 'seller',
      dealSuccess: Boolean(previousPair.deal),
      price: previousPair.deal?.price ?? null,
      ownBenefit: previousPair.deal ? (isBuyer ? previousPair.deal.buyerBenefit : previousPair.deal.sellerBenefit) : 0,
      partnerBenefit: previousPair.deal ? (isBuyer ? previousPair.deal.sellerBenefit : previousPair.deal.buyerBenefit) : 0,
      noDealReason: previousPair.noDealReason || null
    });
  }
  return pairHistory;
}

function pairReputationFromHistory(pairHistory = []) {
  const successfulDeals = pairHistory.filter((item) => item.dealSuccess).length;
  const last = pairHistory[pairHistory.length - 1] || null;
  const averageBenefitGap = successfulDeals
    ? Number((
        pairHistory
          .filter((item) => item.dealSuccess)
          .reduce((sum, item) => sum + Math.abs(item.ownBenefit - item.partnerBenefit), 0) / successfulDeals
      ).toFixed(1))
    : null;

  return {
    roundsTogether: pairHistory.length,
    successfulDeals,
    noDeals: pairHistory.length - successfulDeals,
    averageBenefitGap,
    lastDealSuccess: last?.dealSuccess ?? null
  };
}

function marketValue(values, index, fallback) {
  const list = Array.isArray(values) && values.length ? values : [fallback];
  return clampNumber(list[index % list.length], 0, Number.MAX_SAFE_INTEGER);
}

function createMarketRoundFromPlayers(players, playerOrder, roundNumber, now, scenario) {
  const orderedPlayers = playerOrder
    .map((playerId) => players[playerId])
    .filter(Boolean);
  const buyerCount = Math.ceil(orderedPlayers.length / 2);
  const buyerValues = scenario.marketConfig?.buyerValues || DIGITAL_MARKET_BUYER_VALUES;
  const sellerValues = scenario.marketConfig?.sellerValues || DIGITAL_MARKET_SELLER_VALUES;
  const participants = [];

  for (const player of orderedPlayers) {
    resetRoundPlayer(player);
  }

  for (const [index, player] of orderedPlayers.entries()) {
    const role = index < buyerCount ? 'buyer' : 'seller';
    const roleIndex = role === 'buyer' ? index : index - buyerCount;
    const value = role === 'buyer'
      ? marketValue(buyerValues, roleIndex, 10)
      : marketValue(sellerValues, roleIndex, 4);

    player.role = role;
    player.pairId = null;
    participants.push({
      playerId: player.id,
      role,
      value,
      status: 'active',
      activeOfferId: null,
      dealId: null
    });
  }

  return {
    number: roundNumber,
    startedAt: now(),
    market: true,
    pairs: [],
    participants,
    offers: [],
    deals: [],
    unpairedPlayerIds: [],
    result: null
  };
}

function marketParticipantByPlayer(round, playerId) {
  if (!round?.market) return null;
  return round.participants.find((participant) => participant.playerId === playerId) || null;
}

function marketPlayerStatus(round, playerId) {
  return marketParticipantByPlayer(round, playerId)?.status || null;
}

function marketMaxDeals(round) {
  const buyers = (round?.participants || []).filter((participant) => participant.role === 'buyer').length;
  const sellers = (round?.participants || []).filter((participant) => participant.role === 'seller').length;
  return Math.min(buyers, sellers);
}

function marketPossibleStats(round) {
  if (!round?.market) return { possibleDeals: 0, possibleSurplus: 0 };
  const buyers = round.participants
    .filter((participant) => participant.role === 'buyer')
    .map((participant) => participant.value)
    .sort((left, right) => right - left);
  const sellers = round.participants
    .filter((participant) => participant.role === 'seller')
    .map((participant) => participant.value)
    .sort((left, right) => left - right);
  let possibleDeals = 0;
  let possibleSurplus = 0;

  for (let index = 0; index < Math.min(buyers.length, sellers.length); index += 1) {
    if (buyers[index] < sellers[index]) break;
    possibleDeals += 1;
    possibleSurplus += buyers[index] - sellers[index];
  }

  return { possibleDeals, possibleSurplus };
}

function activeMarketOffers(round) {
  return (round?.offers || []).filter((offer) => offer.status === 'active');
}

function publicMarketOffer(offer, players) {
  const player = players[offer.playerId] || null;
  return {
    id: offer.id,
    role: offer.role,
    type: offer.role === 'buyer' ? 'bid' : 'ask',
    playerId: offer.playerId,
    playerName: player?.name || (offer.role === 'buyer' ? 'Buyer' : 'Seller'),
    price: offer.price,
    status: offer.status,
    createdAt: offer.createdAt
  };
}

function marketDealBenefits(deal) {
  const buyerBenefit = deal.buyerMax - deal.price;
  const sellerBenefit = deal.price - deal.sellerMin;
  const totalSurplus = deal.buyerMax - deal.sellerMin;
  return {
    buyerBenefit,
    sellerBenefit,
    totalSurplus,
    buyerShare: totalSurplus > 0 ? buyerBenefit / totalSurplus : 0,
    sellerShare: totalSurplus > 0 ? sellerBenefit / totalSurplus : 0
  };
}

function publicMarketDeal(deal, players) {
  const benefits = marketDealBenefits(deal);
  return {
    id: deal.id,
    number: deal.number,
    buyer: players[deal.buyerId]
      ? { id: deal.buyerId, name: players[deal.buyerId].name, isBot: Boolean(players[deal.buyerId].isBot) }
      : null,
    seller: players[deal.sellerId]
      ? { id: deal.sellerId, name: players[deal.sellerId].name, isBot: Boolean(players[deal.sellerId].isBot) }
      : null,
    price: deal.price,
    buyerMax: deal.buyerMax,
    sellerMin: deal.sellerMin,
    acceptedBy: deal.acceptedBy,
    proposedBy: deal.proposedBy,
    finishedAt: deal.finishedAt,
    ...benefits
  };
}

function marketDealAsPair(deal, players) {
  const publicDeal = publicMarketDeal(deal, players);
  return {
    id: deal.id,
    number: deal.number,
    status: 'deal',
    buyer: publicDeal.buyer,
    seller: publicDeal.seller,
    firstMoverRole: 'market',
    firstMoverId: deal.proposedBy,
    firstMoverName: players[deal.proposedBy]?.name || null,
    responderRole: null,
    responderId: deal.acceptedBy,
    responderName: players[deal.acceptedBy]?.name || null,
    turn: 'finished',
    turnRole: null,
    turnPlayerId: null,
    buyerMax: deal.buyerMax,
    sellerMin: deal.sellerMin,
    totalSurplus: publicDeal.totalSurplus,
    currentOffer: null,
    firstOffer: {
      id: deal.offerId,
      price: deal.price,
      proposerId: deal.proposedBy,
      proposerName: players[deal.proposedBy]?.name || 'Игрок',
      action: 'offer',
      createdAt: deal.createdAt
    },
    counterOffer: null,
    lastOffer: null,
    offersCount: 1,
    offerActionsCount: 1,
    counterOffersCount: 0,
    maxOffers: 1,
    dealPossible: true,
    buyerSurplusIfAccepted: publicDeal.buyerBenefit,
    sellerSurplusIfAccepted: publicDeal.sellerBenefit,
    surplusShareIfAccepted: {
      buyer: publicDeal.buyerShare,
      seller: publicDeal.sellerShare
    },
    rejectType: null,
    deal: {
      price: deal.price,
      buyerBenefit: publicDeal.buyerBenefit,
      sellerBenefit: publicDeal.sellerBenefit,
      totalSurplus: publicDeal.totalSurplus,
      buyerShare: publicDeal.buyerShare,
      sellerShare: publicDeal.sellerShare,
      acceptedBy: deal.acceptedBy,
      proposedBy: deal.proposedBy,
      finishedAt: deal.finishedAt
    },
    noDealReason: null
  };
}

function summarizeMarket(round, players) {
  if (!round?.market) return null;
  const offers = activeMarketOffers(round).map((offer) => publicMarketOffer(offer, players));
  const deals = (round.deals || []).map((deal) => publicMarketDeal(deal, players));
  const prices = deals.map((deal) => deal.price).filter(Number.isFinite);
  const activeBuyers = round.participants.filter((participant) => participant.role === 'buyer' && participant.status === 'active').length;
  const activeSellers = round.participants.filter((participant) => participant.role === 'seller' && participant.status === 'active').length;
  const possibleStats = marketPossibleStats(round);
  const totalMarketSurplus = deals.reduce((sum, deal) => sum + deal.totalSurplus, 0);

  return {
    activeBuyers,
    activeSellers,
    maxDeals: marketMaxDeals(round),
    possibleDeals: possibleStats.possibleDeals,
    possibleSurplus: possibleStats.possibleSurplus,
    completedDeals: deals.length,
    averagePrice: prices.length ? Number((prices.reduce((sum, price) => sum + price, 0) / prices.length).toFixed(1)) : null,
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    totalMarketSurplus,
    marketEfficiency: possibleStats.possibleSurplus > 0 ? totalMarketSurplus / possibleStats.possibleSurplus : null,
    participants: round.participants.map((participant) => ({
      ...participant,
      name: players[participant.playerId]?.name || 'Игрок',
      isBot: Boolean(players[participant.playerId]?.isBot)
    })),
    offers,
    bids: offers.filter((offer) => offer.role === 'buyer').sort((left, right) => right.price - left.price),
    asks: offers.filter((offer) => offer.role === 'seller').sort((left, right) => left.price - right.price),
    deals,
    recentPrices: prices.slice(-8),
    buyersWithoutDeal: round.participants.filter((participant) => participant.role === 'buyer' && participant.status !== 'deal').length,
    sellersWithoutDeal: round.participants.filter((participant) => participant.role === 'seller' && participant.status !== 'deal').length
  };
}

function marketOfferRange(round, participant) {
  if (!round?.market || !participant) return null;
  const buyerValues = round.participants
    .filter((item) => item.role === 'buyer')
    .map((item) => item.value);
  const maxBuyerValue = buyerValues.length ? Math.max(...buyerValues) : 10;
  if (participant.role === 'buyer') {
    return { min: 0, max: participant.value };
  }
  return { min: participant.value, max: Math.max(participant.value, maxBuyerValue) };
}

function marketAcceptanceCheck(round, acceptingPlayerId, offer) {
  if (!round?.market) return { ok: false, error: 'Сейчас нет общего рынка.' };
  const participant = marketParticipantByPlayer(round, acceptingPlayerId);
  if (!participant) return { ok: false, error: 'Вы пока не участвуете в рынке.' };
  if (participant.status !== 'active') return { ok: false, error: 'Вы уже завершили сделку. Ждите следующий раунд.' };
  if (!offer || offer.status !== 'active') return { ok: false, error: 'Эта заявка уже недоступна.' };
  if (offer.playerId === acceptingPlayerId) return { ok: false, error: 'Свою заявку принимает другой игрок.' };
  if (offer.role === participant.role) return { ok: false, error: 'Можно принимать только заявку другой роли.' };

  const offerParticipant = marketParticipantByPlayer(round, offer.playerId);
  if (!offerParticipant || offerParticipant.status !== 'active') {
    return { ok: false, error: 'Автор заявки уже завершил сделку.' };
  }

  const buyer = participant.role === 'buyer' ? participant : offerParticipant;
  const seller = participant.role === 'seller' ? participant : offerParticipant;

  if (offer.price > buyer.value) {
    return {
      ok: false,
      error: `Цена выше максимума Buyer (${buyer.value}). Сделку нельзя принять.`,
      reason: 'above_buyer_value',
      buyer,
      seller
    };
  }

  if (offer.price < seller.value) {
    return {
      ok: false,
      error: `Цена ниже минимума Seller (${seller.value}). Сделку нельзя принять.`,
      reason: 'below_seller_value',
      buyer,
      seller
    };
  }

  return { ok: true, buyer, seller };
}

function publicMarketForPlayer(round, playerId, players) {
  if (!round?.market) return null;
  const participant = marketParticipantByPlayer(round, playerId);
  if (!participant) return null;
  const ownOffer = participant.activeOfferId
    ? activeMarketOffers(round).find((offer) => offer.id === participant.activeOfferId) || null
    : null;
  const deal = participant.dealId
    ? (round.deals || []).find((item) => item.id === participant.dealId) || null
    : null;
  const publicOffers = activeMarketOffers(round)
    .filter((offer) => offer.playerId !== playerId)
    .map((offer) => {
      const check = marketAcceptanceCheck(round, playerId, offer);
      return {
        ...publicMarketOffer(offer, players),
        canAccept: Boolean(check.ok),
        acceptReason: check.ok ? null : check.error
      };
    });
  const summary = summarizeMarket(round, players);

  return {
    participant: {
      ...participant,
      name: players[playerId]?.name || 'Игрок'
    },
    offerRange: marketOfferRange(round, participant),
    ownOffer: ownOffer ? publicMarketOffer(ownOffer, players) : null,
    availableOffers: publicOffers
      .filter((offer) => offer.role !== participant.role)
      .sort((left, right) => (
        participant.role === 'buyer'
          ? left.price - right.price
          : right.price - left.price
      )),
    bids: summary.bids,
    asks: summary.asks,
    deal: deal ? publicMarketDeal(deal, players) : null,
    summary: {
      activeBuyers: summary.activeBuyers,
      activeSellers: summary.activeSellers,
      completedDeals: summary.completedDeals,
      maxDeals: summary.maxDeals,
      possibleDeals: summary.possibleDeals,
      averagePrice: summary.averagePrice,
      recentPrices: summary.recentPrices,
      totalMarketSurplus: summary.totalMarketSurplus,
      possibleSurplus: summary.possibleSurplus,
      marketEfficiency: summary.marketEfficiency
    }
  };
}

function createRoundFromPlayers(players, playerOrder, roundNumber, settings, now, scenario, random, previousRound = null) {
  const orderedPlayers = playerOrder
    .map((playerId) => players[playerId])
    .filter(Boolean);
  const pairs = [];
  const unpairedPlayerIds = [];

  for (const player of orderedPlayers) {
    resetRoundPlayer(player);
  }

  for (const plan of createPairPlans(orderedPlayers, roundNumber, scenario, random, previousRound)) {
    if (plan.observer) {
      plan.observer.role = 'observer';
      plan.observer.pairId = null;
      unpairedPlayerIds.push(plan.observer.id);
      continue;
    }

    const pairNumber = pairs.length + 1;
    const buyer = plan.buyer;
    const seller = plan.seller;
    const pairId = `pair-${roundNumber}-${pairNumber}`;

    buyer.role = 'buyer';
    seller.role = 'seller';
    buyer.pairId = pairId;
    seller.pairId = pairId;
    const firstMoverRole = firstMoverRoleForScenario(scenario, roundNumber, random);
    const responderRole = firstMoverRole === 'open' ? null : oppositeRole(firstMoverRole);
    const pairValues = createPairValues(settings, scenario, random);

    pairs.push({
      id: pairId,
      number: pairNumber,
      repeatedPairId: plan.repeatedPairId || (scenario.repeatedPairs ? `repeat-${pairNumber}` : null),
      roundInPair: plan.roundInPair || (scenario.repeatedPairs ? 1 : null),
      baseBuyerId: plan.baseBuyer?.id || buyer.id,
      baseSellerId: plan.baseSeller?.id || seller.id,
      buyerId: buyer.id,
      sellerId: seller.id,
      firstMoverRole,
      firstMoverId: getRolePlayerId({ buyerId: buyer.id, sellerId: seller.id }, firstMoverRole),
      responderRole,
      responderId: getRolePlayerId({ buyerId: buyer.id, sellerId: seller.id }, responderRole),
      maxOffers: maxOffersForScenario(scenario),
      buyerMax: pairValues.buyerMax,
      sellerMin: pairValues.sellerMin,
      totalSurplus: pairValues.buyerMax - pairValues.sellerMin,
      status: 'waiting_offer',
      currentOffer: null,
      offers: [],
      deal: null,
      noDealReason: null,
      rejectType: null
    });
  }

  return {
    number: roundNumber,
    startedAt: now(),
    pairs,
    unpairedPlayerIds,
    result: null
  };
}

function buildRoundResult(round, players, settings, reason) {
  const pairs = round.pairs.map((pair) => summarizePair(pair, players, settings));
  const completedPairs = pairs.filter((pair) => pair.deal).length;
  const prices = pairs
    .map((pair) => pair.deal?.price)
    .filter((price) => Number.isFinite(price));
  const averagePrice = prices.length
    ? Number((prices.reduce((sum, price) => sum + price, 0) / prices.length).toFixed(1))
    : null;
  const averageBuyerBenefit = pairs.length
    ? Number((pairs.reduce((sum, pair) => sum + (pair.deal?.buyerBenefit || 0), 0) / pairs.length).toFixed(1))
    : 0;
  const averageSellerBenefit = pairs.length
    ? Number((pairs.reduce((sum, pair) => sum + (pair.deal?.sellerBenefit || 0), 0) / pairs.length).toFixed(1))
    : 0;
  const possibleButRejected = pairs.filter((pair) => pair.noDealReason === 'possible_but_rejected').length;
  const impossibleOffers = pairs.filter((pair) => [
    'impossible',
    'below_seller_minimum',
    'above_buyer_maximum',
    'impossible_timeout'
  ].includes(pair.noDealReason)).length;
  const counterOffers = pairs.reduce((sum, pair) => sum + (pair.counterOffersCount || 0), 0);
  const dealsAfterFirstOffer = pairs.filter((pair) => pair.deal && (pair.offerActionsCount || 0) <= 1).length;
  const dealsAfterCounterOffer = pairs.filter((pair) => pair.deal && (pair.offerActionsCount || 0) > 1).length;

  return {
    roundNumber: round.number,
    finishReason: reason,
    totalPairs: pairs.length,
    completedPairs,
    averagePrice,
    averageBuyerBenefit,
    averageSellerBenefit,
    possibleButRejected,
    impossibleOffers,
    counterOffers,
    dealsAfterFirstOffer,
    dealsAfterCounterOffer,
    pairs
  };
}

function buildMarketRoundResult(round, players, reason) {
  const market = summarizeMarket(round, players);
  const pairs = (round.deals || []).map((deal) => marketDealAsPair(deal, players));
  const averageBuyerBenefit = pairs.length
    ? Number((pairs.reduce((sum, pair) => sum + (pair.deal?.buyerBenefit || 0), 0) / pairs.length).toFixed(1))
    : 0;
  const averageSellerBenefit = pairs.length
    ? Number((pairs.reduce((sum, pair) => sum + (pair.deal?.sellerBenefit || 0), 0) / pairs.length).toFixed(1))
    : 0;

  return {
    roundNumber: round.number,
    finishReason: reason,
    totalPairs: market.possibleDeals,
    maxDeals: market.maxDeals,
    completedPairs: market.completedDeals,
    averagePrice: market.averagePrice,
    averageBuyerBenefit,
    averageSellerBenefit,
    possibleButRejected: 0,
    impossibleOffers: 0,
    counterOffers: 0,
    dealsAfterFirstOffer: market.completedDeals,
    dealsAfterCounterOffer: 0,
    minPrice: market.minPrice,
    maxPrice: market.maxPrice,
    buyersWithoutDeal: market.buyersWithoutDeal,
    sellersWithoutDeal: market.sellersWithoutDeal,
    totalMarketSurplus: market.totalMarketSurplus,
    possibleMarketSurplus: market.possibleSurplus,
    marketEfficiency: market.marketEfficiency,
    market,
    pairs
  };
}

function getPairByPlayer(round, playerId) {
  if (!round) return null;
  return round.pairs.find((pair) => pair.buyerId === playerId || pair.sellerId === playerId) || null;
}

function pairIsSettled(pair) {
  return pair.status === 'deal' || pair.status === 'no_deal';
}

function allPairsSettled(round) {
  return round && round.pairs.length > 0 && round.pairs.every(pairIsSettled);
}

export function createBuyAndSellGame({ now = () => Date.now(), random = Math.random } = {}) {
  let state = createInitialState();

  function activeScenario() {
    return scenarioFromKey(state.scenarioKey);
  }

  function logContext() {
    return {
      gameId: state.gameId,
      scenarioKey: state.scenarioKey,
      phase: state.phase,
      sessionId: state.sessionId,
      roundNumber: state.roundNumber
    };
  }

  function addOrReconnectPlayer({ name, playerId, isBot = false } = {}) {
    if (playerId && state.players[playerId]) {
      const existing = state.players[playerId];
      existing.connected = true;
      if (isBot) existing.isBot = true;
      return { player: existing, reconnected: true };
    }

    if (state.phase !== PHASES.LOBBY) {
      return { error: 'Игра уже началась. Попросите ведущего сбросить сессию.' };
    }

    const cleanName = cleanPlayerName(name);
    if (!cleanName) return { error: 'Введите имя.' };
    const normalizedName = normalizePlayerName(cleanName);
    const duplicate = Object.values(state.players).some((player) => normalizePlayerName(player.name) === normalizedName);
    if (duplicate) return { error: 'Такое имя уже есть в игре.' };

    const player = makePlayer(cleanName, playerId, { isBot });
    state.players[player.id] = player;
    state.playerOrder.push(player.id);
    return { player, reconnected: false };
  }

  function removePlayers(playerIds = []) {
    if (state.phase !== PHASES.LOBBY) {
      return { error: 'Игроков можно убирать только до старта сценария.' };
    }

    const requestedIds = new Set(Array.isArray(playerIds) ? playerIds : []);
    const removedPlayerIds = [];
    for (const playerId of state.playerOrder) {
      if (requestedIds.has(playerId) && state.players[playerId]) {
        delete state.players[playerId];
        removedPlayerIds.push(playerId);
      }
    }
    state.playerOrder = state.playerOrder.filter((playerId) => !requestedIds.has(playerId));
    return { ok: true, removedPlayerIds, removedCount: removedPlayerIds.length };
  }

  function markDisconnected(playerId) {
    if (state.players[playerId]) {
      state.players[playerId].connected = false;
    }
  }

  function recordPlayerRoundResult(result) {
    const player = state.players[result.playerId];
    if (!player) return;
    player.lastResult = result;
    const existingIndex = player.history.findIndex((item) => (
      item.roundNumber === result.roundNumber && item.pairNumber === result.pairNumber
    ));
    if (existingIndex >= 0) {
      player.history[existingIndex] = { ...player.history[existingIndex], ...result };
      return;
    }
    player.history.push(result);
  }

  function personalResultForPair(pair, playerId, badgesByPlayer = {}) {
    const playerRole = pair.buyer?.id === playerId ? 'buyer' : pair.seller?.id === playerId ? 'seller' : null;
    if (!playerRole) return null;
    const isBuyer = playerRole === 'buyer';
    const benefit = pair.deal
      ? (isBuyer ? pair.deal.buyerBenefit : pair.deal.sellerBenefit)
      : 0;
    const partnerBenefit = pair.deal
      ? (isBuyer ? pair.deal.sellerBenefit : pair.deal.buyerBenefit)
      : 0;

    return {
      playerId,
      role: playerRole,
      roundNumber: pair.roundNumber,
      pairNumber: pair.number,
      pairId: pair.id,
      price: pair.deal?.price ?? null,
      benefit,
      partnerBenefit,
      dealSuccess: Boolean(pair.deal),
      noDealReason: pair.noDealReason || null,
      badges: (badgesByPlayer[playerId] || []).filter((badge) => badge.shownToPlayer).map((badge) => ({
        id: badge.id,
        title: badge.title,
        description: badge.description,
        isNew: badge.isNew,
        count: badge.count
      }))
    };
  }

  function recordRoundResultsForPlayers(roundResult, badgeEventsByPlayer = {}) {
    if (roundResult.market) {
      for (const participant of roundResult.market.participants || []) {
        const deal = (roundResult.market.deals || []).find((item) => (
          item.buyer?.id === participant.playerId || item.seller?.id === participant.playerId
        ));
        const isBuyer = participant.role === 'buyer';
        const benefit = deal ? (isBuyer ? deal.buyerBenefit : deal.sellerBenefit) : 0;
        const partnerBenefit = deal ? (isBuyer ? deal.sellerBenefit : deal.buyerBenefit) : 0;
        recordPlayerRoundResult({
          playerId: participant.playerId,
          role: participant.role,
          roundNumber: roundResult.roundNumber,
          pairNumber: deal?.number ?? null,
          pairId: deal?.id ?? null,
          price: deal?.price ?? null,
          benefit,
          partnerBenefit,
          dealSuccess: Boolean(deal),
          noDealReason: deal ? null : 'market_no_deal',
          badges: []
        });
      }
      return;
    }

    for (const pair of roundResult.pairs || []) {
      for (const playerId of [pair.buyer?.id, pair.seller?.id].filter(Boolean)) {
        const personalResult = personalResultForPair(pair, playerId, badgeEventsByPlayer);
        if (personalResult) recordPlayerRoundResult(personalResult);
      }
    }
  }

  function getBadgeSummary() {
    const events = Object.values(state.players).flatMap((player) => player.badgeHistory || []);
    const byBadge = {};
    for (const event of events) {
      byBadge[event.id] ||= { id: event.id, title: event.title, count: 0 };
      byBadge[event.id].count += 1;
    }
    return {
      totalAwarded: events.length,
      byBadge: Object.values(byBadge).sort((left, right) => right.count - left.count || left.title.localeCompare(right.title, 'ru'))
    };
  }

  function updateSettings(patch = {}) {
    if (![PHASES.LOBBY, PHASES.RESULT, PHASES.GAME_OVER].includes(state.phase)) return state.settings;
    state.settings = normalizeSettings({ ...state.settings, ...patch }, state.settingsConfig);
    return state.settings;
  }

  function selectScenario(scenarioKey) {
    if (![PHASES.LOBBY, PHASES.GAME_OVER].includes(state.phase)) {
      return { error: 'Сценарий можно менять до старта или после финала.' };
    }
    if (!SCENARIOS[scenarioKey]) {
      return { error: 'Неизвестный сценарий.' };
    }

    const settingsConfig = loadSettingsConfig(scenarioKey);
    const scenario = scenarioFromKey(scenarioKey);
    state.scenarioKey = scenario.key;
    state.gameId = scenario.gameId;
    state.title = scenario.title;
    state.shortTitle = scenario.shortTitle;
    state.phase = PHASES.LOBBY;
    state.dashboardView = DASHBOARD_VIEWS.JOIN;
    state.settingsConfig = settingsConfig;
    state.settings = normalizeSettings({}, settingsConfig);
    state.history = [];
    state.roundNumber = 0;
    state.round = null;
    state.isPaused = false;
    state.timerEndsAt = null;
    state.pausedRemainingMs = null;
    for (const player of Object.values(state.players)) {
      resetRoundPlayer(player);
      resetPlayerSessionProgress(player);
    }
    return { ok: true, scenario: publicScenario(scenario), settings: state.settings };
  }

  function reloadSettingsFromFile({ applyDefaults = false } = {}) {
    if (![PHASES.LOBBY, PHASES.RESULT, PHASES.GAME_OVER].includes(state.phase)) {
      return { ok: false, skipped: true, reason: 'round_in_progress', settings: state.settings };
    }

    const settingsConfig = loadSettingsConfig(state.scenarioKey);
    state.settingsConfig = settingsConfig;
    state.settings = normalizeSettings(applyDefaults ? {} : state.settings, settingsConfig);
    return { ok: true, settings: state.settings, settingsControls: publicSettingsControls(settingsConfig) };
  }

  function updateDashboardView(view) {
    if (!Object.values(DASHBOARD_VIEWS).includes(view)) return state.dashboardView;
    state.dashboardView = view;
    return state.dashboardView;
  }

  function updateDashboardAnalyticsView(view) {
    state.dashboardAnalyticsView = view === 'advanced' ? 'advanced' : 'simple';
    return state.dashboardAnalyticsView;
  }

  function start() {
    if (state.phase !== PHASES.LOBBY) return { error: 'Сценарий уже запущен.' };
    if (state.playerOrder.length < 2) return { error: 'Для сценария нужна хотя бы одна пара игроков.' };

    state.roundNumber = 1;
    for (const player of Object.values(state.players)) {
      resetPlayerSessionProgress(player);
    }
    state.history = [];
    const scenario = activeScenario();
    state.round = scenario.market
      ? createMarketRoundFromPlayers(state.players, state.playerOrder, state.roundNumber, now, scenario)
      : createRoundFromPlayers(
          state.players,
          state.playerOrder,
          state.roundNumber,
          state.settings,
          now,
          scenario,
          random
        );
    state.phase = PHASES.DECISION;
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    state.timerEndsAt = now() + state.settings.dealSeconds * 1000;
    state.isPaused = false;
    state.pausedRemainingMs = null;
    return { ok: true };
  }

  function submitOffer(playerId, price) {
    const pair = getPairByPlayer(state.round, playerId);
    const scenario = activeScenario();
    if (state.round?.market) {
      return { error: 'В этом сценарии используйте заявку на общем рынке.' };
    }
    if (state.phase !== PHASES.DECISION) {
      const message = state.phase === PHASES.RESULT || state.phase === PHASES.GAME_OVER
        ? 'Раунд уже завершен. Ждите следующий раунд.'
        : 'Игра еще не началась.';
      return { error: message };
    }
    if (state.isPaused) {
      return { error: 'Игра на паузе. Ждите команду ведущего.' };
    }
    if (!pair) {
      return { error: 'У вас пока нет пары.' };
    }
    if (pairIsSettled(pair)) {
      return { error: 'Пара уже завершила раунд. Ждите следующий раунд.' };
    }

    const requestedPrice = Number(price);
    if (!Number.isFinite(requestedPrice)) {
      return { error: 'Введите цену числом.' };
    }

    const offerRange = offerRangeForPlayer(pair, playerId, state.settings, scenario);
    if (!offerRange) return { error: 'У вас пока нет пары.' };
    const normalizedPrice = clampNumber(price, offerRange.min, offerRange.max);
    if (requestedPrice < offerRange.min) {
      return { error: `Цена слишком низкая. Минимум для вашей роли: ${offerRange.min}.` };
    }
    if (requestedPrice > offerRange.max) {
      return { error: `Цена слишком высокая. Максимум для вашей роли: ${offerRange.max}.` };
    }

    const partnerId = getPartnerId(pair, playerId);
    if (!partnerId) return { error: 'У вас пока нет пары.' };

    const offerActions = offerActionsForPair(pair);
    const maxOffers = pair.maxOffers || maxOffersForScenario(scenario);
    const role = getPlayerRole(pair, playerId);
    const isFirstOffer = !pair.currentOffer && offerActions.length === 0;
    const isCounterOffer = Boolean(
      pair.currentOffer
      && pair.currentOffer.responderId === playerId
      && offerActions.length < maxOffers
    );

    if (!isFirstOffer && !isCounterOffer) {
      if (pair.currentOffer?.proposerId === playerId) {
        return { error: 'Цена уже отправлена. Партнер должен ответить.' };
      }
      if (pair.currentOffer && offerActions.length >= maxOffers) {
        return { error: 'После встречного предложения можно только принять или отклонить.' };
      }
      return { error: 'Сейчас не ваш ход предлагать цену.' };
    }

    if (isFirstOffer && pair.firstMoverRole !== 'open' && pair.firstMoverId !== playerId) {
      return { error: `Первую цену в этом раунде предлагает ${pair.firstMoverRole === 'buyer' ? 'Buyer' : 'Seller'}.` };
    }

    if (isFirstOffer && pair.firstMoverRole === 'open') {
      pair.firstMoverRole = role;
      pair.firstMoverId = playerId;
      pair.responderRole = oppositeRole(role);
      pair.responderId = partnerId;
    }

    const sequence = offerActions.length + 1;
    if (isCounterOffer && normalizedPrice === pair.currentOffer.price) {
      return { error: 'Встречная цена должна отличаться от предложения партнера.' };
    }

    const offer = {
      id: crypto.randomUUID(),
      price: normalizedPrice,
      proposerId: playerId,
      proposerRole: role,
      responderId: partnerId,
      responderRole: oppositeRole(role),
      stage: sequence === 1 ? 'first_offer' : 'counter_offer',
      sequence,
      createdAt: now()
    };
    pair.currentOffer = offer;
    pair.responderRole = offer.responderRole;
    pair.responderId = offer.responderId;
    pair.offers.push({ ...offer, action: 'offer' });
    pair.status = 'offer_pending';

    return {
      ok: true,
      offer: publicOffer(offer, state.players),
      dealPreview: computeDeal(pair, normalizedPrice)
    };
  }

  function acceptOffer(playerId) {
    const pair = getPairByPlayer(state.round, playerId);
    if (state.phase !== PHASES.DECISION || state.isPaused || !pair || !pair.currentOffer) {
      return { error: 'Сейчас нечего принимать.' };
    }
    if (pair.currentOffer.proposerId === playerId) {
      return { error: 'Свое предложение принимает партнер.' };
    }

    const acceptedOffer = pair.currentOffer;
    const feasibility = offerFeasibility(pair, acceptedOffer.price);
    if (!feasibility.dealPossible) {
      const message = acceptedOffer.price < pair.sellerMin
        ? `Цена ниже минимума Seller (${pair.sellerMin}). Сделку нельзя принять.`
        : `Цена выше максимума Buyer (${pair.buyerMax}). Сделку нельзя принять.`;
      pair.offers.push({
        ...acceptedOffer,
        action: 'blocked',
        blockedBy: playerId,
        blockedAt: now(),
        blockReason: feasibility.rejectType
      });
      pair.rejectType = feasibility.rejectType;
      return { error: message, blocked: true, rejectType: feasibility.rejectType };
    }

    pair.deal = {
      price: acceptedOffer.price,
      acceptedBy: playerId,
      proposedBy: acceptedOffer.proposerId,
      finishedAt: now()
    };
    pair.offers.push({ ...acceptedOffer, action: 'accepted', acceptedBy: playerId, acceptedAt: now() });
    pair.currentOffer = null;
    pair.status = 'deal';

    const deal = computeDeal(pair, pair.deal.price);
    const buyer = state.players[pair.buyerId];
    const seller = state.players[pair.sellerId];
    const result = {
      ok: true,
      pairId: pair.id,
      buyerName: buyer?.name || 'Buyer',
      sellerName: seller?.name || 'Seller',
      deal
    };

    if (allPairsSettled(state.round)) {
      finishRound('all_pairs_done');
    }

    return result;
  }

  function rejectOffer(playerId) {
    const pair = getPairByPlayer(state.round, playerId);
    const scenario = activeScenario();
    if (state.phase !== PHASES.DECISION || state.isPaused || !pair || !pair.currentOffer) {
      return { error: 'Сейчас нечего отклонять.' };
    }
    if (pair.currentOffer.proposerId === playerId) {
      return { error: 'Свое предложение принимает или отклоняет партнер.' };
    }

    const offerActions = offerActionsForPair(pair);
    if ((pair.maxOffers || maxOffersForScenario(scenario)) > offerActions.length) {
      return { error: 'На первом ответе можно принять или предложить другую цену.' };
    }

    const feasibility = offerFeasibility(pair, pair.currentOffer.price);
    pair.offers.push({
      ...pair.currentOffer,
      action: 'rejected',
      rejectedBy: playerId,
      rejectedAt: now(),
      rejectType: feasibility.rejectType
    });
    pair.currentOffer = null;
    pair.status = 'no_deal';
    pair.noDealReason = scenario.openData ? 'rejected' : feasibility.rejectType;
    pair.rejectType = feasibility.rejectType;

    if (allPairsSettled(state.round)) {
      finishRound('all_pairs_done');
    }

    return { ok: true, pairId: pair.id, noDeal: true };
  }

  function postMarketOffer(playerId, price) {
    if (state.phase !== PHASES.DECISION) {
      const message = state.phase === PHASES.RESULT || state.phase === PHASES.GAME_OVER
        ? 'Раунд уже завершен. Ждите следующий раунд.'
        : 'Игра еще не началась.';
      return { error: message };
    }
    if (state.isPaused) return { error: 'Игра на паузе. Ждите команду ведущего.' };
    if (!state.round?.market) return { error: 'Сейчас нет общего рынка.' };

    const participant = marketParticipantByPlayer(state.round, playerId);
    if (!participant) return { error: 'Вы пока не участвуете в рынке.' };
    if (participant.status !== 'active') {
      return { error: 'Вы уже завершили сделку. Ждите следующий раунд.' };
    }

    const requestedPrice = Number(price);
    if (!Number.isFinite(requestedPrice)) return { error: 'Введите цену числом.' };

    const offerRange = marketOfferRange(state.round, participant);
    const normalizedPrice = clampNumber(price, offerRange.min, offerRange.max);
    if (requestedPrice < offerRange.min) {
      return { error: `Цена слишком низкая. Минимум для вашей роли: ${offerRange.min}.` };
    }
    if (requestedPrice > offerRange.max) {
      return { error: `Цена слишком высокая. Максимум для вашей роли: ${offerRange.max}.` };
    }

    const createdAt = now();
    const replaced = Boolean(participant.activeOfferId);
    for (const offer of state.round.offers) {
      if (offer.playerId === playerId && offer.status === 'active') {
        offer.status = 'replaced';
        offer.replacedAt = createdAt;
      }
    }

    const offer = {
      id: crypto.randomUUID(),
      playerId,
      role: participant.role,
      price: normalizedPrice,
      status: 'active',
      roundNumber: state.roundNumber,
      createdAt
    };
    state.round.offers.push(offer);
    participant.activeOfferId = offer.id;

    return {
      ok: true,
      offer: publicMarketOffer(offer, state.players),
      replaced
    };
  }

  function acceptMarketOffer(playerId, offerId) {
    if (state.phase !== PHASES.DECISION) {
      const message = state.phase === PHASES.RESULT || state.phase === PHASES.GAME_OVER
        ? 'Раунд уже завершен. Ждите следующий раунд.'
        : 'Игра еще не началась.';
      return { error: message };
    }
    if (state.isPaused) return { error: 'Игра на паузе. Ждите команду ведущего.' };
    if (!state.round?.market) return { error: 'Сейчас нет общего рынка.' };

    const offer = activeMarketOffers(state.round).find((item) => item.id === offerId) || null;
    const check = marketAcceptanceCheck(state.round, playerId, offer);
    if (!check.ok) return { error: check.error, reason: check.reason || null };

    const acceptedAt = now();
    const deal = {
      id: `market-deal-${state.round.number}-${state.round.deals.length + 1}`,
      number: state.round.deals.length + 1,
      buyerId: check.buyer.playerId,
      sellerId: check.seller.playerId,
      buyerMax: check.buyer.value,
      sellerMin: check.seller.value,
      price: offer.price,
      offerId: offer.id,
      proposedBy: offer.playerId,
      acceptedBy: playerId,
      createdAt: offer.createdAt,
      finishedAt: acceptedAt
    };

    for (const item of state.round.offers) {
      if (item.status === 'active' && [deal.buyerId, deal.sellerId].includes(item.playerId)) {
        item.status = item.id === offer.id ? 'accepted' : 'closed';
        item.closedAt = acceptedAt;
      }
    }

    check.buyer.status = 'deal';
    check.buyer.dealId = deal.id;
    check.buyer.activeOfferId = null;
    check.seller.status = 'deal';
    check.seller.dealId = deal.id;
    check.seller.activeOfferId = null;
    state.round.deals.push(deal);

    let finished = null;
    const possibleDeals = marketPossibleStats(state.round).possibleDeals;
    if (state.round.deals.length >= possibleDeals) {
      finished = finishRound('all_market_done');
    }

    return {
      ok: true,
      deal: publicMarketDeal(deal, state.players),
      roundFinished: Boolean(finished?.ok),
      result: finished?.result || null
    };
  }

  function setPause(paused) {
    if (state.phase !== PHASES.DECISION || !state.round) {
      return { error: 'Сейчас нельзя поставить паузу.' };
    }

    const nextPaused = Boolean(paused);
    if (state.isPaused === nextPaused) {
      return { ok: true, isPaused: state.isPaused, unchanged: true };
    }

    if (!nextPaused) {
      const remainingMs = Math.max(0, state.pausedRemainingMs ?? state.settings.dealSeconds * 1000);
      state.timerEndsAt = now() + remainingMs;
      state.pausedRemainingMs = null;
      state.isPaused = false;
      return { ok: true, isPaused: false };
    }

    state.pausedRemainingMs = Math.max(0, (state.timerEndsAt ?? now()) - now());
    state.timerEndsAt = null;
    state.isPaused = true;
    return { ok: true, isPaused: true };
  }

  function togglePause() {
    return setPause(!state.isPaused);
  }

  function finishRound(reason = 'teacher') {
    if (state.phase !== PHASES.DECISION || !state.round) return { error: 'Раунд не идет.' };

    if (state.round.market) {
      const finishedAt = now();
      for (const participant of state.round.participants) {
        if (participant.status === 'active') {
          participant.status = 'no_deal';
          participant.activeOfferId = null;
        }
      }
      for (const offer of state.round.offers) {
        if (offer.status === 'active') {
          offer.status = reason === 'timer' ? 'expired' : 'closed';
          offer.closedAt = finishedAt;
        }
      }
    } else {
      for (const pair of state.round.pairs) {
        if (!pairIsSettled(pair)) {
          const feasibility = pair.currentOffer ? offerFeasibility(pair, pair.currentOffer.price) : null;
          pair.status = 'no_deal';
          pair.noDealReason = reason === 'timer'
            ? (feasibility?.dealPossible === false ? 'impossible_timeout' : 'timeout')
            : 'facilitator_finished';
          pair.rejectType = feasibility?.rejectType || null;
          pair.currentOffer = null;
        }
      }
    }

    const result = state.round.market
      ? buildMarketRoundResult(state.round, state.players, reason)
      : buildRoundResult(state.round, state.players, state.settings, reason);
    const badgeAwards = awardRoundBadges({
      roundResult: result,
      history: state.history,
      players: state.players,
      scenario: activeScenario(),
      now
    });
    result.badgeSummary = {
      totalAwarded: badgeAwards.totalAwarded,
      shownToPlayers: badgeAwards.shownToPlayers
    };
    recordRoundResultsForPlayers(result, badgeAwards.eventsByPlayer);
    state.round.result = result;
    state.history.push(result);
    state.phase = PHASES.RESULT;
    state.timerEndsAt = null;
    state.isPaused = false;
    state.pausedRemainingMs = null;
    return { ok: true, result };
  }

  function nextRound() {
    if (state.phase !== PHASES.RESULT) return { error: 'Сначала завершите текущий раунд.' };
    if (state.roundNumber >= state.settings.roundsTotal) {
      state.phase = PHASES.GAME_OVER;
      state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
      return { ok: true, gameOver: true };
    }

    const previousRound = state.round;
    state.roundNumber += 1;
    const scenario = activeScenario();
    state.round = scenario.market
      ? createMarketRoundFromPlayers(state.players, state.playerOrder, state.roundNumber, now, scenario)
      : createRoundFromPlayers(
          state.players,
          state.playerOrder,
          state.roundNumber,
          state.settings,
          now,
          scenario,
          random,
          previousRound
        );
    state.phase = PHASES.DECISION;
    state.timerEndsAt = now() + state.settings.dealSeconds * 1000;
    state.isPaused = false;
    state.pausedRemainingMs = null;
    return { ok: true };
  }

  function reset() {
    state = createInitialState();
    return state;
  }

  function maybeExpireRound() {
    if (state.phase === PHASES.DECISION && !state.isPaused && state.timerEndsAt && now() >= state.timerEndsAt) {
      finishRound('timer');
      return true;
    }
    return false;
  }

  function getRoundProgress() {
    if (state.round?.market) {
      const market = summarizeMarket(state.round, state.players);
      return {
        totalPairs: market.possibleDeals,
        maxMarketDeals: market.maxDeals,
        completedPairs: market.completedDeals,
        settledPairs: market.completedDeals,
        averagePrice: market.averagePrice,
        unpairedCount: 0,
        activeBuyers: market.activeBuyers,
        activeSellers: market.activeSellers
      };
    }

    const totalPairs = state.round?.pairs.length || 0;
    const completedPairs = state.round?.pairs.filter((pair) => pair.status === 'deal').length || 0;
    const settledPairs = state.round?.pairs.filter(pairIsSettled).length || 0;
    const prices = state.round?.pairs
      .map((pair) => pair.deal?.price)
      .filter((price) => Number.isFinite(price)) || [];
    const averagePrice = prices.length
      ? Number((prices.reduce((sum, price) => sum + price, 0) / prices.length).toFixed(1))
      : null;

    return {
      totalPairs,
      completedPairs,
      settledPairs,
      averagePrice,
      unpairedCount: state.round?.unpairedPlayerIds.length || 0
    };
  }

  function publicPlayers() {
    return state.playerOrder
      .map((playerId) => state.players[playerId])
      .filter(Boolean)
      .map((player) => {
        const participant = marketParticipantByPlayer(state.round, player.id);
        return {
          id: player.id,
          name: player.name,
          connected: player.connected,
          isBot: Boolean(player.isBot),
          role: player.role,
          pairId: player.pairId,
          pairNumber: state.round?.pairs.find((pair) => pair.id === player.pairId)?.number || null,
          marketValue: participant?.value ?? null,
          marketStatus: participant?.status || null,
          marketOfferId: participant?.activeOfferId || null,
          marketDealId: participant?.dealId || null
        };
      });
  }

  function basePublicState() {
    const scenario = activeScenario();
    return {
      gameId: state.gameId,
      title: state.title,
      shortTitle: state.shortTitle,
      activeScenarioId: scenario.key,
      scenario: publicScenario(scenario),
      scenarios: publicScenarios(),
      phase: state.phase,
      dashboardView: state.dashboardView,
      dashboardAnalyticsView: state.dashboardAnalyticsView,
      dashboardViews: DASHBOARD_VIEWS,
      sessionId: state.sessionId,
      roundNumber: state.roundNumber,
      settings: state.settings,
      settingsControls: publicSettingsControls(state.settingsConfig),
      playerCount: state.playerOrder.length,
      connectedCount: Object.values(state.players).filter((player) => player.connected).length,
      isPaused: state.isPaused,
      timerEndsAt: state.timerEndsAt,
      pausedRemainingMs: state.pausedRemainingMs,
      progress: getRoundProgress(),
      badgeSummary: getBadgeSummary(),
      history: state.history
    };
  }

  function publicStateForTeacher() {
    const scenario = activeScenario();
    const market = summarizeMarket(state.round, state.players);
    return {
      ...basePublicState(),
      players: publicPlayers(),
      pairs: state.round?.market
        ? (state.round.deals || []).map((deal) => marketDealAsPair(deal, state.players))
        : state.round?.pairs.map((pair) => summarizePair(pair, state.players, state.settings)) || [],
      market,
      round: state.round
        ? {
            number: state.round.number,
            startedAt: state.round.startedAt,
            unpairedPlayerIds: state.round.unpairedPlayerIds,
            result: state.round.result
        }
        : null,
      teacherHints: scenario.teacherHints,
      aiBrief: scenario.aiBrief || null
    };
  }

  function publicStateForDashboard() {
    const market = summarizeMarket(state.round, state.players);
    return {
      ...basePublicState(),
      pairs: state.round?.market
        ? (state.round.deals || []).map((deal) => marketDealAsPair(deal, state.players))
        : state.round?.pairs.map((pair) => summarizePair(pair, state.players, state.settings)) || [],
      market,
      round: state.round
        ? {
            number: state.round.number,
            result: state.round.result
          }
        : null,
      players: publicPlayers()
    };
  }

  function publicPairForPlayer(pair, playerId) {
    if (!pair) return null;
    const scenario = activeScenario();
    const pairSummary = summarizePair(pair, state.players, state.settings);
    const offerRange = offerRangeForPlayer(pair, playerId, state.settings, scenario);
    const repeatedPairHistory = scenario.repeatedPairs
      ? repeatedPairHistoryForPlayer(pair, playerId, state.history)
      : [];
    const repeatedPairData = scenario.repeatedPairs
      ? {
          repeatedPairHistory,
          pairReputation: pairReputationFromHistory(repeatedPairHistory)
        }
      : {};
    if (scenario.openData) {
      return {
        ...pairSummary,
        openData: true,
        offerRange,
        ...repeatedPairData
      };
    }

    const role = pair.buyerId === playerId ? 'buyer' : pair.sellerId === playerId ? 'seller' : null;
    return {
      ...pairSummary,
      openData: false,
      hiddenPartnerData: true,
      offerRange,
      buyerMax: role === 'buyer' || pairIsSettled(pair) ? pair.buyerMax : null,
      sellerMin: role === 'seller' || pairIsSettled(pair) ? pair.sellerMin : null,
      totalSurplus: pairIsSettled(pair) ? pair.totalSurplus : null,
      dealPossible: pairIsSettled(pair) ? pairSummary.dealPossible : null,
      buyerSurplusIfAccepted: role === 'buyer' || pairIsSettled(pair) ? pairSummary.buyerSurplusIfAccepted : null,
      sellerSurplusIfAccepted: role === 'seller' || pairIsSettled(pair) ? pairSummary.sellerSurplusIfAccepted : null,
      ...repeatedPairData
    };
  }

  function publicStateForPlayer(playerId) {
    const player = state.players[playerId] || null;
    const pair = getPairByPlayer(state.round, playerId);
    const partnerId = getPartnerId(pair, playerId);
    const partner = partnerId ? state.players[partnerId] : null;
    const market = publicMarketForPlayer(state.round, playerId, state.players);

    return {
      ...basePublicState(),
      me: player
        ? {
            playerId: player.id,
            name: player.name,
            connected: player.connected,
            role: player.role,
            pairId: player.pairId,
            pairNumber: pair?.number || null,
            partner: partner
              ? {
                  id: partner.id,
                  name: partner.name,
                  role: partner.role,
                  connected: partner.connected
                }
              : null,
            lastResult: player.lastResult,
            history: player.history,
            badges: publicBadgeCollection(player),
            badgeHistory: publicBadgeHistory(player),
            lastBadges: publicLastBadges(player)
          }
        : null,
      pair: state.round?.market ? null : publicPairForPlayer(pair, playerId),
      market,
      round: state.round
        ? {
            number: state.round.number,
            result: state.round.result
          }
        : null
    };
  }

  return {
    acceptOffer,
    acceptMarketOffer,
    addOrReconnectPlayer,
    finishRound,
    logContext,
    markDisconnected,
    maybeExpireRound,
    nextRound,
    publicStateForDashboard,
    publicStateForPlayer,
    publicStateForTeacher,
    postMarketOffer,
    rejectOffer,
    reloadSettingsFromFile,
    removePlayers,
    reset,
    selectScenario,
    setPause,
    start,
    submitOffer,
    togglePause,
    updateDashboardAnalyticsView,
    updateDashboardView,
    updateSettings
  };
}

export {
  DASHBOARD_VIEWS,
  DEFAULT_SCENARIO,
  PHASES,
  SCENARIOS,
  normalizeSettings,
  normalizeSettingsConfig
};
