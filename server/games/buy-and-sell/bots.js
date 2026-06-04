import { BOT_NAME_BASE_POOL, PHASES, botDisplayNameFromBase } from './engine.js';

const DEFAULT_TARGET_PAIRS = 10;
const MAX_BOT_PAIRS = Math.floor(BOT_NAME_BASE_POOL.length / 2);
const BOT_ID_PREFIX = 'bot-player-';
const MATCH_FILL_BOT_TYPE = 'match_fill_bot';
const TEST_BOT_TYPE = 'test_bot';

const DEFAULT_BOT_SETTINGS = {
  acceptProbability: 0.72,
  minActionDelayMs: 1000,
  maxActionDelayMs: 3000,
  autoAdvanceDelayMs: 1200
};

function clampInteger(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function normalizeTargetPairs(value) {
  return clampInteger(value ?? DEFAULT_TARGET_PAIRS, 1, MAX_BOT_PAIRS);
}

function randomInteger(min, max, random) {
  const low = Math.ceil(min);
  const high = Math.floor(max);
  if (high <= low) return low;
  return low + Math.floor(random() * (high - low + 1));
}

function actionDelay(settings, random) {
  const min = Math.max(0, settings.minActionDelayMs);
  const max = Math.max(min, settings.maxActionDelayMs);
  return randomInteger(min, max, random);
}

function botName(index) {
  return botDisplayNameFromBase(BOT_NAME_BASE_POOL[index - 1] || `Запас${index}`);
}

function botId(index) {
  return `${BOT_ID_PREFIX}${String(index).padStart(2, '0')}`;
}

function playerName(players, playerId) {
  return players.find((player) => player.id === playerId)?.name || 'Бот';
}

function playerById(players, playerId) {
  return players.find((player) => player.id === playerId) || null;
}

function botIndexFromPlayer(player) {
  const idMatch = String(player.id || '').match(/^bot-player-(\d+)$/);
  if (idMatch) return Number(idMatch[1]);
  const poolIndex = BOT_NAME_BASE_POOL.findIndex((base) => player.name === botDisplayNameFromBase(base));
  return poolIndex >= 0 ? poolIndex + 1 : null;
}

function nextBotIndex(players, reservedIndexes) {
  const used = new Set(reservedIndexes);
  for (const player of players) {
    const index = botIndexFromPlayer(player);
    if (Number.isFinite(index)) used.add(index);
  }

  let index = 1;
  while (used.has(index)) index += 1;
  return index;
}

function formatAction({ type, pairNumber, playerName: name, price, accepted }) {
  if (type === 'offer') return `${name} предложил ${price} в паре ${pairNumber}`;
  if (type === 'response') return `${name} ${accepted ? 'принял' : 'отклонил'} цену ${price} в паре ${pairNumber}`;
  if (type === 'market_offer') return `${name} выставил цену ${price} на общем рынке`;
  if (type === 'market_accept') return `${name} принял цену ${price} на общем рынке`;
  if (type === 'advance') return 'Боты перешли к следующему раунду';
  if (type === 'game_over') return 'Боты завершили симуляцию';
  return 'Боты сделали ход';
}

export function createBuyAndSellBotController({
  game,
  onStateChange = () => {},
  onLog = () => {},
  random = Math.random,
  setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
  settings = {}
} = {}) {
  const botSettings = { ...DEFAULT_BOT_SETTINGS, ...settings };
  const botPlayerIds = new Set();
  const scheduledActions = new Map();
  let enabled = false;
  let autoAdvance = false;
  let targetPairs = DEFAULT_TARGET_PAIRS;
  let lastAction = null;

  function currentState() {
    return game.publicStateForTeacher();
  }

  function currentBotPlayers(state = currentState()) {
    const players = state.players || [];
    const bots = players.filter((player) => player.isBot || botPlayerIds.has(player.id));
    botPlayerIds.clear();
    for (const player of bots) {
      botPlayerIds.add(player.id);
    }
    return bots;
  }

  function isBotPlayer(playerId, state = currentState()) {
    if (!playerId) return false;
    if (botPlayerIds.has(playerId)) return true;
    return currentBotPlayers(state).some((player) => player.id === playerId);
  }

  function shouldBotAct(playerId, state = currentState()) {
    if (!playerId || !isBotPlayer(playerId, state)) return false;
    if (enabled) return true;
    return playerById(state.players || [], playerId)?.botType === MATCH_FILL_BOT_TYPE;
  }

  function botTypeCounts(state = currentState()) {
    const bots = currentBotPlayers(state);
    return {
      matchFill: bots.filter((player) => player.botType === MATCH_FILL_BOT_TYPE).length,
      test: bots.filter((player) => player.botType === TEST_BOT_TYPE || !player.botType).length,
      demo: bots.filter((player) => player.botType === 'demo_bot').length
    };
  }

  function clearScheduledActions(prefixes = null) {
    for (const [key, timer] of scheduledActions.entries()) {
      if (!prefixes || prefixes.some((prefix) => key.startsWith(prefix))) {
        clearTimer(timer);
        scheduledActions.delete(key);
      }
    }
  }

  function scheduleAction(key, delayMs, callback) {
    if (scheduledActions.has(key)) return;
    const timer = setTimer(() => {
      scheduledActions.delete(key);
      callback();
    }, delayMs);
    scheduledActions.set(key, timer);
  }

  function recordAction(action, result = {}) {
    const normalizedAction = {
      ...action,
      is_bot: action.is_bot ?? (action.isBot ? true : undefined)
    };
    lastAction = {
      ...normalizedAction,
      ok: Boolean(result.ok),
      error: result.error || null,
      message: formatAction(normalizedAction),
      at: Date.now()
    };
    onLog(normalizedAction.event || 'bot_action', { action: lastAction, result });
  }

  function addBots({ pairs = targetPairs } = {}) {
    const state = currentState();
    if (state.phase !== PHASES.LOBBY) {
      return { error: 'Ботов можно добавлять только в лобби.' };
    }

    const requestedPairs = Number(pairs ?? targetPairs);
    if (Number.isFinite(requestedPairs) && requestedPairs * 2 > BOT_NAME_BASE_POOL.length) {
      return { error: 'Для большего числа ботов нужен расширенный пул имен.' };
    }

    targetPairs = normalizeTargetPairs(pairs);
    const targetPlayers = targetPairs * 2;
    const existingBots = currentBotPlayers(state)
      .filter((player) => player.botType !== MATCH_FILL_BOT_TYPE);
    const players = state.players || [];
    const reservedIds = new Set(players.map((player) => player.id));
    const reservedNames = new Set(players.map((player) => player.name));
    const reservedIndexes = new Set(existingBots.map(botIndexFromPlayer).filter(Number.isFinite));
    const addedPlayers = [];

    while (existingBots.length + addedPlayers.length < targetPlayers) {
      const index = nextBotIndex(players, reservedIndexes);
      reservedIndexes.add(index);
      const playerId = botId(index);
      const name = botName(index);
      if (reservedIds.has(playerId) || reservedNames.has(name)) continue;

      const result = game.addOrReconnectPlayer({
        name,
        playerId,
        isBot: true,
        botType: TEST_BOT_TYPE,
        botNameBase: BOT_NAME_BASE_POOL[index - 1]
      });
      if (result.error) return { error: result.error, addedPlayers };

      reservedIds.add(playerId);
      reservedNames.add(name);
      botPlayerIds.add(result.player.id);
      addedPlayers.push({ id: result.player.id, name: result.player.name });
    }

    return {
      ok: true,
      targetPairs,
      targetPlayers,
      addedCount: addedPlayers.length,
      botCount: existingBots.length + addedPlayers.length,
      addedPlayers
    };
  }

  function clearBots() {
    const state = currentState();
    if (state.phase !== PHASES.LOBBY) {
      return { error: 'Ботов можно убрать только в лобби.' };
    }

    clearScheduledActions();
    const ids = currentBotPlayers(state).map((player) => player.id);
    const result = game.removePlayers(ids);
    if (!result.error) {
      botPlayerIds.clear();
      lastAction = null;
    }
    return result;
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    if (!enabled) clearScheduledActions();
    return publicState();
  }

  function setAutoAdvance(value) {
    autoAdvance = Boolean(value);
    if (!autoAdvance) clearScheduledActions(['advance:']);
    return publicState();
  }

  function roleForPlayer(pair, playerId) {
    if (pair.buyer?.id === playerId) return 'buyer';
    if (pair.seller?.id === playerId) return 'seller';
    return pair.turnRole;
  }

  function chooseOfferPrice(pair, state, playerId = pair.turnPlayerId) {
    const role = roleForPlayer(pair, playerId);
    const bot = playerById(state.players || [], playerId);
    const useFairMidpoint = bot?.botType === MATCH_FILL_BOT_TYPE || bot?.botProfile === 'fair_midpoint';
    if (state.scenario?.openData === false) {
      if (role === 'buyer') {
        const min = state.settings.sellerMin;
        const max = pair.buyerMax;
        return useFairMidpoint ? Math.round((min + max) / 2) : randomInteger(min, max, random);
      }
      const min = pair.sellerMin;
      const max = Math.max(pair.sellerMin, state.settings.buyerMax);
      return useFairMidpoint ? Math.round((min + max) / 2) : randomInteger(min, max, random);
    }
    return useFairMidpoint ? Math.round((pair.sellerMin + pair.buyerMax) / 2) : randomInteger(pair.sellerMin, pair.buyerMax, random);
  }

  function marketParticipant(state, playerId) {
    return (state.market?.participants || []).find((participant) => participant.playerId === playerId) || null;
  }

  function marketOfferForPlayer(state, playerId) {
    return (state.market?.offers || []).find((offer) => offer.playerId === playerId) || null;
  }

  function marketOfferCanBeAccepted(state, participant, offer) {
    if (!participant || !offer || offer.playerId === participant.playerId || offer.role === participant.role) {
      return false;
    }
    const offerParticipant = marketParticipant(state, offer.playerId);
    if (!offerParticipant || offerParticipant.status !== 'active') return false;
    const buyer = participant.role === 'buyer' ? participant : offerParticipant;
    const seller = participant.role === 'seller' ? participant : offerParticipant;
    return offer.price <= buyer.value && offer.price >= seller.value;
  }

  function acceptableMarketOffers(state, participant) {
    return (state.market?.offers || [])
      .filter((offer) => marketOfferCanBeAccepted(state, participant, offer))
      .sort((left, right) => (
        participant.role === 'buyer'
          ? left.price - right.price
          : right.price - left.price
      ));
  }

  function chooseMarketOfferPrice(participant, state) {
    const buyerValues = (state.market?.participants || [])
      .filter((item) => item.role === 'buyer')
      .map((item) => item.value);
    const maxBuyerValue = buyerValues.length ? Math.max(...buyerValues) : participant.value;

    if (participant.role === 'buyer') {
      const low = Math.max(0, participant.value - 3);
      return randomInteger(low, participant.value, random);
    }

    const high = Math.max(participant.value, Math.min(maxBuyerValue, participant.value + 3));
    return randomInteger(participant.value, high, random);
  }

  function chooseMarketReplacementPrice(participant, ownOffer) {
    if (!ownOffer) return null;
    if (participant.role === 'buyer') {
      return ownOffer.price < participant.value ? ownOffer.price + 1 : null;
    }
    return ownOffer.price > participant.value ? ownOffer.price - 1 : null;
  }

  function openFirstBotPlayerId(pair, state) {
    if (pair.turnRole !== 'open') return pair.turnPlayerId;
    const candidates = [pair.buyer?.id, pair.seller?.id].filter((playerId) => isBotPlayer(playerId, state));
    if (!candidates.length) return null;
    return candidates[Math.floor(random() * candidates.length)] || candidates[0];
  }

  function runOffer(pairId, roundNumber, requestedPlayerId = null) {
    const state = currentState();
    if (state.phase !== PHASES.DECISION || state.isPaused || state.roundNumber !== roundNumber) return;

    const pair = state.pairs.find((item) => item.id === pairId);
    const playerId = requestedPlayerId || pair?.turnPlayerId;
    if (!pair || pair.currentOffer || pair.status !== 'waiting_offer' || !shouldBotAct(playerId, state)) return;
    if (pair.turnPlayerId && pair.turnPlayerId !== playerId) return;

    const price = chooseOfferPrice(pair, state, playerId);
    const result = game.submitOffer(playerId, price);
    recordAction({
      event: 'bot_offer_price',
      type: 'offer',
      roundNumber,
      pairId,
      pairNumber: pair.number,
      playerId,
      isBot: true,
      botType: playerById(state.players, playerId)?.botType || null,
      playerName: playerName(state.players, playerId),
      price
    }, result);
    onStateChange();
  }

  function runResponse(pairId, offerId, roundNumber) {
    const state = currentState();
    if (state.phase !== PHASES.DECISION || state.isPaused || state.roundNumber !== roundNumber) return;

    const pair = state.pairs.find((item) => item.id === pairId);
    const offer = pair?.currentOffer;
    if (!pair || !offer || offer.id !== offerId || !shouldBotAct(offer.responderId, state)) return;

    const canAccept = pair.dealPossible !== false;
    const canCounterOffer = (pair.offerActionsCount || 0) < (pair.maxOffers || 1);
    const accepted = canAccept && random() < botSettings.acceptProbability;
    const result = accepted
      ? game.acceptOffer(offer.responderId)
      : canCounterOffer
        ? game.submitOffer(offer.responderId, chooseOfferPrice(pair, state, offer.responderId))
        : game.rejectOffer(offer.responderId);
    recordAction({
      event: accepted ? 'bot_offer_accepted' : canCounterOffer ? 'bot_counter_offer' : 'bot_offer_rejected',
      type: 'response',
      roundNumber,
      pairId,
      pairNumber: pair.number,
      playerId: offer.responderId,
      isBot: true,
      botType: playerById(state.players, offer.responderId)?.botType || null,
      playerName: playerName(state.players, offer.responderId),
      price: offer.price,
      accepted
    }, result);
    onStateChange();
  }

  function runMarketAction(playerId, roundNumber) {
    const state = currentState();
    if (state.phase !== PHASES.DECISION || state.isPaused || state.roundNumber !== roundNumber || !state.scenario?.market) return;

    const participant = marketParticipant(state, playerId);
    if (!participant || participant.status !== 'active' || !shouldBotAct(playerId, state)) return;

    const acceptableOffers = acceptableMarketOffers(state, participant);
    if (acceptableOffers.length && random() < botSettings.acceptProbability) {
      const offer = acceptableOffers[0];
      const result = game.acceptMarketOffer(playerId, offer.id);
      recordAction({
        event: 'bot_market_offer_accepted',
        type: 'market_accept',
        roundNumber,
        playerId,
        isBot: true,
        botType: playerById(state.players, playerId)?.botType || null,
        playerName: playerName(state.players, playerId),
        offerId: offer.id,
        price: offer.price,
        accepted: true
      }, result);
      onStateChange();
      return;
    }

    const ownOffer = marketOfferForPlayer(state, playerId);
    const price = ownOffer
      ? chooseMarketReplacementPrice(participant, ownOffer)
      : chooseMarketOfferPrice(participant, state);
    if (!Number.isFinite(price)) return;

    const result = game.postMarketOffer(playerId, price);
    recordAction({
      event: ownOffer ? 'bot_market_offer_updated' : 'bot_market_offer_posted',
      type: 'market_offer',
      roundNumber,
      playerId,
      isBot: true,
      botType: playerById(state.players, playerId)?.botType || null,
      playerName: playerName(state.players, playerId),
      price
    }, result);
    onStateChange();
  }

  function runAutoAdvance(roundNumber) {
    const state = currentState();
    if (state.phase !== PHASES.RESULT || state.roundNumber !== roundNumber) return;

    const result = game.nextRound();
    recordAction({
      event: result.gameOver ? 'bot_simulation_finished' : 'bot_next_round',
      type: result.gameOver ? 'game_over' : 'advance',
      roundNumber
    }, result);
    onStateChange();
  }

  function handleStateChanged() {
    const state = currentState();
    const bots = currentBotPlayers(state);
    const hasAutoMatchFillBot = bots.some((player) => player.botType === MATCH_FILL_BOT_TYPE);

    if (!enabled && !hasAutoMatchFillBot) {
      clearScheduledActions();
      return;
    }

    if (state.phase !== PHASES.DECISION) clearScheduledActions(['offer:', 'response:', 'market:']);
    if (state.phase !== PHASES.RESULT) clearScheduledActions(['advance:']);

    if (state.phase === PHASES.DECISION && !state.isPaused) {
      if (state.scenario?.market) {
        for (const participant of state.market?.participants || []) {
          if (participant.status !== 'active' || !shouldBotAct(participant.playerId, state)) continue;
          scheduleAction(
            `market:${state.roundNumber}:${participant.playerId}`,
            actionDelay(botSettings, random),
            () => runMarketAction(participant.playerId, state.roundNumber)
          );
        }
        return;
      }

      for (const pair of state.pairs || []) {
        const turnPlayerId = pair.turnPlayerId || openFirstBotPlayerId(pair, state);
        if (pair.status === 'waiting_offer' && !pair.currentOffer && shouldBotAct(turnPlayerId, state)) {
          scheduleAction(
            `offer:${state.roundNumber}:${pair.id}:${turnPlayerId}`,
            actionDelay(botSettings, random),
            () => runOffer(pair.id, state.roundNumber, turnPlayerId)
          );
        }

        if (pair.status === 'offer_pending' && pair.currentOffer && shouldBotAct(pair.currentOffer.responderId, state)) {
          scheduleAction(
            `response:${state.roundNumber}:${pair.currentOffer.id}`,
            actionDelay(botSettings, random),
            () => runResponse(pair.id, pair.currentOffer.id, state.roundNumber)
          );
        }
      }
    }

    if (state.phase === PHASES.RESULT && autoAdvance) {
      scheduleAction(
        `advance:${state.roundNumber}`,
        botSettings.autoAdvanceDelayMs,
        () => runAutoAdvance(state.roundNumber)
      );
    }
  }

  function resetRuntime() {
    clearScheduledActions();
    botPlayerIds.clear();
    lastAction = null;
    enabled = false;
    autoAdvance = false;
    targetPairs = DEFAULT_TARGET_PAIRS;
  }

  function publicState() {
    const bots = currentBotPlayers();
    const counts = botTypeCounts();
    return {
      enabled,
      autoAdvance,
      targetPairs,
      targetPlayers: targetPairs * 2,
      maxPairs: MAX_BOT_PAIRS,
      botCount: bots.length,
      matchFillBotName: bots.find((player) => player.botType === MATCH_FILL_BOT_TYPE)?.botDisplayName || null,
      matchFillBotCount: counts.matchFill,
      testBotCount: counts.test,
      demoBotCount: counts.demo,
      classroomAutoActive: counts.matchFill > 0,
      botPairs: Math.floor(bots.length / 2),
      pendingActions: scheduledActions.size,
      lastAction
    };
  }

  return {
    addBots,
    clearBots,
    handleStateChanged,
    publicState,
    resetRuntime,
    setAutoAdvance,
    setEnabled
  };
}

export { DEFAULT_BOT_SETTINGS, DEFAULT_TARGET_PAIRS, MAX_BOT_PAIRS };
