import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const scenarioConfig = require('../../../data/level-1.json');
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const settingsConfigPath = path.resolve(__dirname, '../../../data/level-1-settings.json');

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

const TRAINING_FLOW = {
  firstMoverRole: 'buyer',
  responderRole: 'seller'
};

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

const DEFAULT_SCENARIO = {
  gameId: 'buy-and-sell-scenario-1',
  title: 'Сценарий 1. Training Mode: Buyer and Seller',
  shortTitle: 'Training Mode',
  teacherHints: []
};

Object.assign(DEFAULT_SCENARIO, {
  ...scenarioConfig,
  teacherHints: scenarioConfig.teacherHints || DEFAULT_SCENARIO.teacherHints
});

function readSettingsConfigFile() {
  try {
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
  const min = clampNumber(range?.min ?? fallback.min, fallback.min, fallback.max);
  const max = clampNumber(range?.max ?? fallback.max, min, fallback.max);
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

function loadSettingsConfig() {
  const fileConfig = readSettingsConfigFile();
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

function createInitialState(settingsConfig = loadSettingsConfig(), settings = normalizeSettings({}, settingsConfig)) {
  return {
    sessionId: crypto.randomUUID(),
    gameId: DEFAULT_SCENARIO.gameId,
    title: DEFAULT_SCENARIO.title,
    shortTitle: DEFAULT_SCENARIO.shortTitle,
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
    history: []
  };
}

function resetRoundPlayer(player) {
  player.role = null;
  player.pairId = null;
  player.lastResult = null;
}

function getPartnerId(pair, playerId) {
  if (!pair) return null;
  return pair.buyerId === playerId ? pair.sellerId : pair.buyerId;
}

function getPairPlayerIds(pair) {
  return [pair.buyerId, pair.sellerId].filter(Boolean);
}

function getRolePlayerId(pair, role) {
  if (!pair) return null;
  if (role === 'buyer') return pair.buyerId;
  if (role === 'seller') return pair.sellerId;
  return null;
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
      turn: 'response',
      turnRole: pair.responderRole,
      turnPlayerId: pair.responderId
    };
  }

  return {
    turn: 'first_offer',
    turnRole: pair.firstMoverRole,
    turnPlayerId: pair.firstMoverId
  };
}

function computeDeal(settings, price) {
  const buyerBenefit = settings.buyerMax - price;
  const sellerBenefit = price - settings.sellerMin;
  const totalSurplus = settings.buyerMax - settings.sellerMin;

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
    action: offer.action,
    acceptedBy: offer.acceptedBy || null,
    rejectedBy: offer.rejectedBy || null,
    createdAt: offer.createdAt,
    acceptedAt: offer.acceptedAt || null,
    rejectedAt: offer.rejectedAt || null
  };
}

function summarizePair(pair, players, settings) {
  const buyer = players[pair.buyerId] || null;
  const seller = players[pair.sellerId] || null;
  const deal = pair.deal ? computeDeal(settings, pair.deal.price) : null;
  const turnState = getTurnState(pair);
  const offerSummaries = pair.offers.map((offer) => publicOfferSummary(offer, players)).filter(Boolean);
  const firstOffer = offerSummaries.find((offer) => offer.action === 'offer') || null;
  const lastOffer = offerSummaries[offerSummaries.length - 1] || null;

  return {
    id: pair.id,
    number: pair.number,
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
    lastOffer,
    offersCount: pair.offers.length,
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

function createRoundFromPlayers(players, playerOrder, roundNumber, settings, now) {
  const orderedPlayers = playerOrder
    .map((playerId) => players[playerId])
    .filter(Boolean);
  const pairs = [];
  const unpairedPlayerIds = [];

  for (const player of orderedPlayers) {
    resetRoundPlayer(player);
  }

  for (let index = 0; index < orderedPlayers.length; index += 2) {
    const first = orderedPlayers[index];
    const second = orderedPlayers[index + 1];

    if (!first || !second) {
      if (first) {
        first.role = 'observer';
        first.pairId = null;
        unpairedPlayerIds.push(first.id);
      }
      continue;
    }

    const pairNumber = pairs.length + 1;
    const shouldSwapRoles = roundNumber % 2 === 0;
    const buyer = shouldSwapRoles ? second : first;
    const seller = shouldSwapRoles ? first : second;
    const pairId = `pair-${roundNumber}-${pairNumber}`;

    buyer.role = 'buyer';
    seller.role = 'seller';
    buyer.pairId = pairId;
    seller.pairId = pairId;
    const firstMoverRole = TRAINING_FLOW.firstMoverRole;
    const responderRole = TRAINING_FLOW.responderRole;

    pairs.push({
      id: pairId,
      number: pairNumber,
      buyerId: buyer.id,
      sellerId: seller.id,
      firstMoverRole,
      firstMoverId: getRolePlayerId({ buyerId: buyer.id, sellerId: seller.id }, firstMoverRole),
      responderRole,
      responderId: getRolePlayerId({ buyerId: buyer.id, sellerId: seller.id }, responderRole),
      buyerMax: settings.buyerMax,
      sellerMin: settings.sellerMin,
      totalSurplus: settings.buyerMax - settings.sellerMin,
      status: 'waiting_offer',
      currentOffer: null,
      offers: [],
      deal: null,
      noDealReason: null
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

  return {
    roundNumber: round.number,
    finishReason: reason,
    totalPairs: pairs.length,
    completedPairs,
    averagePrice,
    averageBuyerBenefit,
    averageSellerBenefit,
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

export function createBuyAndSellGame({ now = () => Date.now() } = {}) {
  let state = createInitialState();

  function logContext() {
    return {
      gameId: state.gameId,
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

  function updateSettings(patch = {}) {
    if (state.phase !== PHASES.LOBBY && state.phase !== PHASES.RESULT) return state.settings;
    state.settings = normalizeSettings({ ...state.settings, ...patch }, state.settingsConfig);
    return state.settings;
  }

  function reloadSettingsFromFile({ applyDefaults = false } = {}) {
    if (![PHASES.LOBBY, PHASES.RESULT, PHASES.GAME_OVER].includes(state.phase)) {
      return { ok: false, skipped: true, reason: 'round_in_progress', settings: state.settings };
    }

    const settingsConfig = loadSettingsConfig();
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
      player.history = [];
      player.lastResult = null;
    }
    state.history = [];
    state.round = createRoundFromPlayers(state.players, state.playerOrder, state.roundNumber, state.settings, now);
    state.phase = PHASES.DECISION;
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    state.timerEndsAt = now() + state.settings.dealSeconds * 1000;
    state.isPaused = false;
    state.pausedRemainingMs = null;
    return { ok: true };
  }

  function submitOffer(playerId, price) {
    const pair = getPairByPlayer(state.round, playerId);
    if (state.phase !== PHASES.DECISION || state.isPaused || !pair || pairIsSettled(pair)) {
      return { error: 'Сейчас нельзя предложить цену.' };
    }

    const requestedPrice = Number(price);
    if (!Number.isFinite(requestedPrice)) {
      return { error: 'Введите цену числом.' };
    }

    const normalizedPrice = clampNumber(price, state.settings.sellerMin, state.settings.buyerMax);
    if (requestedPrice < state.settings.sellerMin) {
      return { error: `Цена слишком низкая для Seller. Seller не может продать ниже ${state.settings.sellerMin}.` };
    }
    if (requestedPrice > state.settings.buyerMax) {
      return { error: `Цена слишком высокая для Buyer. Buyer не может купить дороже ${state.settings.buyerMax}.` };
    }

    const partnerId = getPartnerId(pair, playerId);
    if (!partnerId) return { error: 'У вас пока нет пары.' };
    if (pair.currentOffer) {
      return { error: 'Цена уже отправлена. Партнер должен принять или отклонить.' };
    }
    if (pair.firstMoverId !== playerId) {
      return { error: 'Первую цену в этом раунде предлагает Buyer. Seller отвечает.' };
    }

    const offer = {
      id: crypto.randomUUID(),
      price: normalizedPrice,
      proposerId: playerId,
      responderId: partnerId,
      createdAt: now()
    };
    pair.currentOffer = offer;
    pair.offers.push({ ...offer, action: 'offer' });
    pair.status = 'offer_pending';

    return {
      ok: true,
      offer: publicOffer(offer, state.players),
      dealPreview: computeDeal(state.settings, normalizedPrice)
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
    pair.deal = {
      price: acceptedOffer.price,
      acceptedBy: playerId,
      proposedBy: acceptedOffer.proposerId,
      finishedAt: now()
    };
    pair.offers.push({ ...acceptedOffer, action: 'accepted', acceptedBy: playerId, acceptedAt: now() });
    pair.currentOffer = null;
    pair.status = 'deal';

    const deal = computeDeal(state.settings, pair.deal.price);
    const buyer = state.players[pair.buyerId];
    const seller = state.players[pair.sellerId];
    const personalResults = [
      {
        playerId: pair.buyerId,
        role: 'buyer',
        roundNumber: state.round.number,
        pairNumber: pair.number,
        price: deal.price,
        benefit: deal.buyerBenefit,
        partnerBenefit: deal.sellerBenefit
      },
      {
        playerId: pair.sellerId,
        role: 'seller',
        roundNumber: state.round.number,
        pairNumber: pair.number,
        price: deal.price,
        benefit: deal.sellerBenefit,
        partnerBenefit: deal.buyerBenefit
      }
    ];
    for (const result of personalResults) {
      const player = state.players[result.playerId];
      if (player) {
        player.lastResult = result;
        player.history.push(result);
      }
    }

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
    if (state.phase !== PHASES.DECISION || state.isPaused || !pair || !pair.currentOffer) {
      return { error: 'Сейчас нечего отклонять.' };
    }
    if (pair.currentOffer.proposerId === playerId) {
      return { error: 'Свое предложение принимает или отклоняет партнер.' };
    }

    pair.offers.push({ ...pair.currentOffer, action: 'rejected', rejectedBy: playerId, rejectedAt: now() });
    pair.currentOffer = null;
    pair.status = 'no_deal';
    pair.noDealReason = 'rejected';

    if (allPairsSettled(state.round)) {
      finishRound('all_pairs_done');
    }

    return { ok: true, pairId: pair.id, noDeal: true };
  }

  function togglePause() {
    if (state.phase !== PHASES.DECISION || !state.round) {
      return { error: 'Сейчас нельзя поставить паузу.' };
    }

    if (state.isPaused) {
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

  function finishRound(reason = 'teacher') {
    if (state.phase !== PHASES.DECISION || !state.round) return { error: 'Раунд не идет.' };

    for (const pair of state.round.pairs) {
      if (!pairIsSettled(pair)) {
        pair.status = 'no_deal';
        pair.noDealReason = reason === 'timer' ? 'timeout' : 'facilitator_finished';
        pair.currentOffer = null;
      }
    }

    const result = buildRoundResult(state.round, state.players, state.settings, reason);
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

    state.roundNumber += 1;
    state.round = createRoundFromPlayers(state.players, state.playerOrder, state.roundNumber, state.settings, now);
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
      .map((player) => ({
        id: player.id,
        name: player.name,
        connected: player.connected,
        isBot: Boolean(player.isBot),
        role: player.role,
        pairId: player.pairId,
        pairNumber: state.round?.pairs.find((pair) => pair.id === player.pairId)?.number || null
      }));
  }

  function basePublicState() {
    return {
      gameId: state.gameId,
      title: state.title,
      shortTitle: state.shortTitle,
      scenario: {
        id: DEFAULT_SCENARIO.gameId,
        title: DEFAULT_SCENARIO.title,
        shortTitle: DEFAULT_SCENARIO.shortTitle,
        training: true,
        openData: true,
        scoring: 'no_ranking'
      },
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
      history: state.history
    };
  }

  function publicStateForTeacher() {
    return {
      ...basePublicState(),
      players: publicPlayers(),
      pairs: state.round?.pairs.map((pair) => summarizePair(pair, state.players, state.settings)) || [],
      round: state.round
        ? {
            number: state.round.number,
            startedAt: state.round.startedAt,
            unpairedPlayerIds: state.round.unpairedPlayerIds,
            result: state.round.result
          }
        : null,
      teacherHints: DEFAULT_SCENARIO.teacherHints
    };
  }

  function publicStateForDashboard() {
    return {
      ...basePublicState(),
      pairs: state.round?.pairs.map((pair) => summarizePair(pair, state.players, state.settings)) || [],
      round: state.round
        ? {
            number: state.round.number,
            result: state.round.result
          }
        : null,
      players: publicPlayers()
    };
  }

  function publicStateForPlayer(playerId) {
    const player = state.players[playerId] || null;
    const pair = getPairByPlayer(state.round, playerId);
    const partnerId = getPartnerId(pair, playerId);
    const partner = partnerId ? state.players[partnerId] : null;
    const pairSummary = pair ? summarizePair(pair, state.players, state.settings) : null;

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
            history: player.history
          }
        : null,
      pair: pairSummary,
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
    addOrReconnectPlayer,
    finishRound,
    logContext,
    markDisconnected,
    maybeExpireRound,
    nextRound,
    publicStateForDashboard,
    publicStateForPlayer,
    publicStateForTeacher,
    rejectOffer,
    reloadSettingsFromFile,
    removePlayers,
    reset,
    start,
    submitOffer,
    togglePause,
    updateDashboardAnalyticsView,
    updateDashboardView,
    updateSettings
  };
}

export { DASHBOARD_VIEWS, DEFAULT_SCENARIO, PHASES, normalizeSettings, normalizeSettingsConfig };
