import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import './styles.css';
import { PlayerGate, TeacherGate, TrackingNotice, installGameCommands } from '@decisionlab/platform/client';
import './teacher.css';

// Keep the pre-login tablet connection independent of authenticated handshakes.
const socket = io({ autoConnect: false, forceNew: true });
const currentPath = window.location.pathname;
const isTeacher = currentPath === '/teacher';
if (isTeacher) document.body.classList.add('teacherPage');
const isDashboard = currentPath === '/dashboard';
installGameCommands(socket, { teacher: isTeacher });
// Retire unverified legacy browser identities and stored teacher credentials.
localStorage.removeItem('buyAndSellPlayerId');
sessionStorage.removeItem('buyAndSellTeacher');
sessionStorage.removeItem('buyAndSellTeacherPassword');
const MARKET_PULSE_PRE = 'pre_game';
const MARKET_PULSE_POST = 'post_game';
const MARKET_PULSE_ASSOCIATION = 'association';
const MARKET_PULSE_EMOTION = 'emotion';
const PRODUCT_PULSE_PRODUCT_VOTE = 'product_vote';
const PRODUCT_PULSE_SELLER_PRICE = 'seller_price';
const PRODUCT_PULSE_BUYER_PRICE = 'buyer_price';
const PRODUCT_DASHBOARD_VOTE = 'product_vote';
const PRODUCT_DASHBOARD_PRICE = 'price_comparison';

function pickRandomItems(items, count) {
  return [...items].sort(() => Math.random() - 0.5).slice(0, count);
}

function useSocketState() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const handleJoinError = (payload) => setError(payload.message);
    const handleTeacherAuthError = (payload) => setError(payload.message);
    const handleSessionReset = () => {
      setState(null);
    };

    socket.on('state', setState);
    socket.on('join_error', handleJoinError);
    socket.on('teacher_auth_error', handleTeacherAuthError);
    socket.on('session_reset', handleSessionReset);

    return () => {
      socket.off('state', setState);
      socket.off('join_error', handleJoinError);
      socket.off('teacher_auth_error', handleTeacherAuthError);
      socket.off('session_reset', handleSessionReset);
    };
  }, []);

  return { state, error, setError };
}

function useNow(interval = 500) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);

  return now;
}

function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setReducedMotion(mediaQuery.matches);
    handleChange();
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  return reducedMotion;
}

function requestAppFullscreen() {
  const target = document.documentElement;
  if (target.requestFullscreen) return target.requestFullscreen();
  if (target.webkitRequestFullscreen) return target.webkitRequestFullscreen();
  return Promise.resolve();
}

function useAutoFullscreen(enabled) {
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined;

    const canRequest = Boolean(
      document.fullscreenEnabled
      || document.documentElement?.requestFullscreen
      || document.documentElement?.webkitRequestFullscreen
    );
    if (!canRequest) return undefined;

    let isDisposed = false;

    const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    const tryFullscreen = async () => {
      if (isDisposed || isFullscreen()) return;
      try {
        await requestAppFullscreen();
      } catch {
        // Android Chrome usually requires a user gesture; the next touch/click retries.
      }
    };

    const handleGesture = () => {
      tryFullscreen();
    };

    tryFullscreen();
    document.addEventListener('pointerdown', handleGesture, { capture: true });
    document.addEventListener('touchend', handleGesture, { capture: true });
    document.addEventListener('keydown', handleGesture, { capture: true });

    return () => {
      isDisposed = true;
      document.removeEventListener('pointerdown', handleGesture, { capture: true });
      document.removeEventListener('touchend', handleGesture, { capture: true });
      document.removeEventListener('keydown', handleGesture, { capture: true });
    };
  }, [enabled]);
}

function formatTimeLeft(state, now) {
  if (!state?.timerEndsAt) return state?.isPaused ? 'Пауза' : '';
  const seconds = Math.max(0, Math.ceil((state.timerEndsAt - now) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return `${minutes}:${rest}`;
}

function clampPrice(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function dealMath(pair, price) {
  if (!pair || pair.buyerMax == null || pair.sellerMin == null) return null;
  const totalSurplus = pair.totalSurplus || Math.max(0, pair.buyerMax - pair.sellerMin);
  const normalizedPrice = clampPrice(price, pair.sellerMin, pair.buyerMax);
  return {
    price: normalizedPrice,
    buyerBenefit: pair.buyerMax - normalizedPrice,
    sellerBenefit: normalizedPrice - pair.sellerMin,
    totalSurplus,
    buyerShare: totalSurplus > 0 ? (pair.buyerMax - normalizedPrice) / totalSurplus : 0,
    sellerShare: totalSurplus > 0 ? (normalizedPrice - pair.sellerMin) / totalSurplus : 0
  };
}

function privateProfitPreview(pair, role, price) {
  if (!pair) return null;
  if (role === 'buyer' && Number.isFinite(pair.buyerMax)) {
    return {
      label: 'Твоя выгода при сделке',
      value: pair.buyerMax - price,
      note: `Максимум ${pair.buyerMax} - цена ${price}`
    };
  }
  if (role === 'seller' && Number.isFinite(pair.sellerMin)) {
    return {
      label: 'Твоя выгода при сделке',
      value: price - pair.sellerMin,
      note: `Цена ${price} - минимум ${pair.sellerMin}`
    };
  }
  return null;
}

function offerAcceptanceForRole(pair, role, price) {
  if (!pair) return { canAccept: true, message: '' };
  if (role === 'buyer' && Number.isFinite(pair.buyerMax) && price > pair.buyerMax) {
    return {
      canAccept: false,
      message: `Цена выше твоего максимума ${pair.buyerMax}. Принять нельзя.`
    };
  }
  if (role === 'seller' && Number.isFinite(pair.sellerMin) && price < pair.sellerMin) {
    return {
      canAccept: false,
      message: `Цена ниже твоего минимума ${pair.sellerMin}. Принять нельзя.`
    };
  }
  return { canAccept: true, message: '' };
}

function roleLabel(role) {
  if (role === 'buyer') return 'Buyer';
  if (role === 'seller') return 'Seller';
  if (role === 'open') return 'Любой';
  if (role === 'observer') return 'Без пары';
  return 'Игрок';
}

function scenarioMenuLabel(scenario) {
  return scenario.order ? `${scenario.order}. ${scenario.shortTitle}` : scenario.shortTitle;
}

function phaseLabel(phase) {
  if (phase === 'lobby') return 'Лобби';
  if (phase === 'decision') return 'Сделки';
  if (phase === 'result') return 'Итоги раунда';
  if (phase === 'game_over') return 'Финал';
  return phase || 'Загрузка';
}

function marketPulsePhaseTitle(phase) {
  return phase === MARKET_PULSE_POST ? 'После игры' : 'Перед игрой';
}

function marketPulsePhaseName(phase) {
  return phase === MARKET_PULSE_POST ? 'после игры' : 'до игры';
}

function marketPulseAssociationQuestion(phase) {
  return phase === MARKET_PULSE_POST
    ? 'Какие слова теперь связаны у тебя с рынком?'
    : 'Когда ты слышишь слово "рынок", что первым приходит в голову?';
}

function marketPulseEmotionQuestion(phase) {
  return phase === MARKET_PULSE_POST
    ? 'Какое чувство теперь связано у тебя с рынком?'
    : 'Какое чувство связано у тебя со словом "рынок"?';
}

function marketPulseSavedText(phase) {
  return phase === MARKET_PULSE_POST
    ? 'Сейчас посмотрим, что изменилось у класса.'
    : 'Скоро начнем игру.';
}

function marketPulseStepName(step) {
  return step === MARKET_PULSE_EMOTION ? 'чувства' : 'ассоциации';
}

function marketPulseDisplayTitle(surveyPhase, pollStep) {
  const phase = surveyPhase === MARKET_PULSE_POST ? 'После игры' : 'До игры';
  return `${phase}: ${pollStep === MARKET_PULSE_EMOTION ? 'чувства' : 'ассоциации'}`;
}

function marketPulseDistributionFor(aggregates = {}, surveyPhase, pollStep) {
  if (surveyPhase === MARKET_PULSE_POST) {
    return pollStep === MARKET_PULSE_EMOTION
      ? aggregates.postEmotionDistribution || []
      : aggregates.postAssociationDistribution || [];
  }
  return pollStep === MARKET_PULSE_EMOTION
    ? aggregates.preEmotionDistribution || []
    : aggregates.preAssociationDistribution || [];
}

function marketPulseSubmittedFor(aggregates = {}, surveyPhase, pollStep) {
  if (surveyPhase === MARKET_PULSE_POST) {
    return pollStep === MARKET_PULSE_EMOTION
      ? aggregates.postEmotionSubmitted || 0
      : aggregates.postAssociationSubmitted || 0;
  }
  return pollStep === MARKET_PULSE_EMOTION
    ? aggregates.preEmotionSubmitted || 0
    : aggregates.preAssociationSubmitted || 0;
}

function productPulseStepTitle(step) {
  if (step === PRODUCT_PULSE_PRODUCT_VOTE) return 'Выбор продукта';
  if (step === PRODUCT_PULSE_SELLER_PRICE) return 'Цена продавца';
  if (step === PRODUCT_PULSE_BUYER_PRICE) return 'Цена покупателя';
  return 'Продукт занятия';
}

function productPulseSelectedProduct(pulse) {
  return pulse?.selectedProduct || pulse?.defaultProduct || { label: 'товар' };
}

function ProductImage({ product, className = 'productImage' }) {
  if (!product?.imageUrl) {
    return (
      <span className={`${className} productImageFallback`} aria-hidden="true">
        {(product?.label || 'товар').trim().slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className={className}
      src={product.imageUrl}
      alt={product.imageAlt || product.label || 'товар'}
      loading="lazy"
      decoding="async"
    />
  );
}

function ProductLabel({ product }) {
  return (
    <span className="productLabelWithImage">
      <ProductImage product={product} className="productThumb" />
      <b>{product?.label || 'товар'}</b>
    </span>
  );
}

function productPulseSubmittedCount(pulse) {
  const aggregates = pulse?.aggregates || {};
  if (pulse?.activeStep === PRODUCT_PULSE_PRODUCT_VOTE) return aggregates.voteSubmitted || 0;
  if (pulse?.activeStep === PRODUCT_PULSE_SELLER_PRICE) return aggregates.sellerPriceSubmitted || 0;
  if (pulse?.activeStep === PRODUCT_PULSE_BUYER_PRICE) return aggregates.buyerPriceSubmitted || 0;
  if (pulse?.dashboardView === PRODUCT_DASHBOARD_PRICE) return aggregates.completedPriceQuestions || 0;
  return aggregates.voteSubmitted || 0;
}

function productStatLine(stats = {}) {
  if (!stats || !stats.count) return 'пока нет данных';
  return `средняя ${formatNumber(stats.average)}, медиана ${formatNumber(stats.median)}`;
}

function customStatusLabel(status, aiUnavailable = false) {
  if (aiUnavailable) return 'AI недоступен';
  if (status === 'free_text_pending') return 'проверяется';
  if (status === 'approved') return 'показать';
  if (status === 'normalized') return 'исправлено';
  if (status === 'hidden') return 'скрыто';
  if (status === 'needs_facilitator_review') return 'ручная проверка';
  return 'нет';
}

function customStatusClass(status, aiUnavailable = false) {
  if (aiUnavailable) return 'review';
  if (status === 'approved' || status === 'normalized') return 'safe';
  if (status === 'hidden') return 'hidden';
  if (status === 'free_text_pending' || status === 'needs_facilitator_review') return 'review';
  return 'empty';
}

function formatSecondsOption(seconds) {
  const value = Number(seconds);
  const minutes = Math.floor(value / 60);
  const rest = String(value % 60).padStart(2, '0');
  return `${minutes}:${rest}`;
}

function formatPercent(value) {
  if (!Number.isFinite(value)) return '-';
  return `${Math.round(value * 100)}%`;
}

function formatSignedPercent(value) {
  if (!Number.isFinite(value)) return '-';
  const rounded = Math.round(value * 100);
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return '-';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatProfit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  return number > 0 ? `+${formatNumber(number)}` : formatNumber(number);
}

function formatCompactNumber(value) {
  if (!Number.isFinite(value)) return '-';
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return formatNumber(value);
}

function formatBotAction(action) {
  if (!action) return 'Ходов еще не было';
  const time = action.at
    ? new Date(action.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';
  return time ? `${time} · ${action.message}` : action.message;
}

function insightSeverityLabel(severity) {
  if (severity === 'good') return 'стабильно';
  if (severity === 'critical') return 'нужен разбор';
  return 'внимание';
}

function offerPrice(pair) {
  return pair?.firstOffer?.price ?? pair?.deal?.price ?? pair?.currentOffer?.price ?? null;
}

function buildRoundAnalytics(history = []) {
  return history.map((round) => {
    const pairs = round.pairs || [];
    const totalPairs = round.totalPairs || pairs.length;
    const completedPairs = round.completedPairs || pairs.filter((pair) => pair.deal).length;
    const noDealPairs = Math.max(0, totalPairs - completedPairs);
    const offeredPairs = pairs.filter((pair) => Number.isFinite(offerPrice(pair))).length;
    const rejectedPairs = pairs.filter((pair) => pair.noDealReason === 'rejected').length;
    const noOfferPairs = pairs.filter((pair) => pair.noDealReason === 'timeout' && !Number.isFinite(offerPrice(pair))).length;
    const offerPrices = pairs.map(offerPrice).filter((price) => Number.isFinite(price));
    const averageOfferPrice = offerPrices.length
      ? offerPrices.reduce((sum, price) => sum + price, 0) / offerPrices.length
      : null;

    return {
      roundNumber: round.roundNumber,
      totalPairs,
      completedPairs,
      noDealPairs,
      offeredPairs,
      rejectedPairs,
      noOfferPairs,
      dealRate: totalPairs > 0 ? completedPairs / totalPairs : 0,
      averagePrice: round.averagePrice,
      averageOfferPrice,
      averageBuyerBenefit: round.averageBuyerBenefit,
      averageSellerBenefit: round.averageSellerBenefit,
      pairs
    };
  });
}

function buildDecisionRows(history = [], limit = 12) {
  return history
    .flatMap((round) => (round.pairs || []).map((pair) => {
      const price = offerPrice(pair);
      const result = pair.deal ? 'Сделка' : 'Нет сделки';
      const reason = pair.deal
        ? `${pair.deal.buyerBenefit}/${pair.deal.sellerBenefit}`
        : pair.noDealReason === 'rejected'
          ? 'Seller отклонил'
          : 'Не успели';

      return {
        id: `${round.roundNumber}-${pair.id}`,
        roundNumber: round.roundNumber,
        pairNumber: pair.number,
        buyerName: pair.buyer?.name || '-',
        sellerName: pair.seller?.name || '-',
        price,
        result,
        reason,
        deal: pair.deal
      };
    }))
    .reverse()
    .slice(0, limit);
}

function median(values = []) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function createPlayerMetric(player = {}) {
  return {
    id: player.id || player.name || `player-${Math.random().toString(16).slice(2)}`,
    name: player.name || 'Игрок',
    isBot: Boolean(player.isBot),
    totalProfit: 0,
    buyerProfit: 0,
    sellerProfit: 0,
    deals: 0,
    buyerDeals: 0,
    sellerDeals: 0,
    roundWins: 0,
    roundProfits: {}
  };
}

function buildSessionAnalytics(history = [], players = []) {
  const playerMap = new Map();
  const rounds = [];
  const deals = [];
  let tradingVolume = 0;
  let realizedSurplus = 0;
  let possibleSurplus = 0;
  let totalPairs = 0;
  let completedDeals = 0;
  let rejectedDeals = 0;
  let noOfferPairs = 0;
  let buyerProfit = 0;
  let sellerProfit = 0;

  function getPlayer(player = {}) {
    const id = player.id || player.name;
    if (!id) return createPlayerMetric(player);
    if (!playerMap.has(id)) playerMap.set(id, createPlayerMetric(player));
    const metric = playerMap.get(id);
    metric.name = player.name || metric.name;
    metric.isBot = metric.isBot || Boolean(player.isBot);
    return metric;
  }

  for (const player of players || []) {
    getPlayer(player);
  }

  for (const round of history || []) {
    const roundNumber = round.roundNumber;
    const roundProfits = new Map();
    let roundVolume = 0;
    let roundCompletedDeals = 0;
    let roundPossibleSurplus = 0;
    let roundRealizedSurplus = 0;

    for (const pair of round.pairs || []) {
      const buyer = getPlayer(pair.buyer);
      const seller = getPlayer(pair.seller);
      const pairSurplus = Math.max(0, Number(pair.totalSurplus ?? pair.deal?.totalSurplus ?? 0));
      possibleSurplus += pairSurplus;
      roundPossibleSurplus += pairSurplus;
      totalPairs += 1;

      if (!pair.deal) {
        if (pair.noDealReason === 'rejected') rejectedDeals += 1;
        if (!Number.isFinite(offerPrice(pair))) noOfferPairs += 1;
        continue;
      }

      const price = Number(pair.deal.price);
      const buyerBenefit = Number(pair.deal.buyerBenefit || 0);
      const sellerBenefit = Number(pair.deal.sellerBenefit || 0);
      const dealSurplus = buyerBenefit + sellerBenefit;

      completedDeals += 1;
      roundCompletedDeals += 1;
      tradingVolume += Number.isFinite(price) ? price : 0;
      roundVolume += Number.isFinite(price) ? price : 0;
      realizedSurplus += dealSurplus;
      roundRealizedSurplus += dealSurplus;
      buyerProfit += buyerBenefit;
      sellerProfit += sellerBenefit;

      buyer.totalProfit += buyerBenefit;
      buyer.buyerProfit += buyerBenefit;
      buyer.deals += 1;
      buyer.buyerDeals += 1;
      buyer.roundProfits[roundNumber] = (buyer.roundProfits[roundNumber] || 0) + buyerBenefit;

      seller.totalProfit += sellerBenefit;
      seller.sellerProfit += sellerBenefit;
      seller.deals += 1;
      seller.sellerDeals += 1;
      seller.roundProfits[roundNumber] = (seller.roundProfits[roundNumber] || 0) + sellerBenefit;

      roundProfits.set(buyer.id, (roundProfits.get(buyer.id) || 0) + buyerBenefit);
      roundProfits.set(seller.id, (roundProfits.get(seller.id) || 0) + sellerBenefit);

      deals.push({
        id: `${roundNumber}-${pair.id}`,
        roundNumber,
        pairNumber: pair.number,
        price,
        buyer,
        seller,
        buyerBenefit,
        sellerBenefit,
        totalProfit: dealSurplus,
        gap: Math.abs(buyerBenefit - sellerBenefit)
      });
    }

    const winnerEntry = [...roundProfits.entries()]
      .map(([playerId, profit]) => ({ player: playerMap.get(playerId), profit }))
      .filter((entry) => !entry.player?.isBot)
      .sort((a, b) => b.profit - a.profit || a.player.name.localeCompare(b.player.name, 'ru'))[0] || null;
    if (winnerEntry?.player) winnerEntry.player.roundWins += 1;

    rounds.push({
      roundNumber,
      completedDeals: roundCompletedDeals,
      totalPairs: round.totalPairs || (round.pairs || []).length,
      tradingVolume: roundVolume,
      possibleSurplus: roundPossibleSurplus,
      realizedSurplus: roundRealizedSurplus,
      dealRate: (round.totalPairs || (round.pairs || []).length) > 0
        ? roundCompletedDeals / (round.totalPairs || (round.pairs || []).length)
        : 0,
      winner: winnerEntry
    });
  }

  const playerList = [...playerMap.values()]
    .map((player) => {
      let cumulative = 0;
      const cumulativeByRound = rounds.map((round) => {
        cumulative += player.roundProfits[round.roundNumber] || 0;
        return {
          roundNumber: round.roundNumber,
          profit: player.roundProfits[round.roundNumber] || 0,
          cumulative
        };
      });
      return { ...player, cumulativeByRound };
    })
    .sort((a, b) => b.totalProfit - a.totalProfit || b.deals - a.deals || a.name.localeCompare(b.name, 'ru'));

  const publicPlayerList = playerList.filter((player) => !player.isBot);
  const profits = publicPlayerList.map((player) => player.totalProfit);
  const leader = publicPlayerList[0] || null;
  const lastPlayer = publicPlayerList[publicPlayerList.length - 1] || null;
  const highlightBy = (selector, order = 'desc') => [...deals].sort((a, b) => (
    order === 'asc' ? selector(a) - selector(b) : selector(b) - selector(a)
  ))[0] || null;

  return {
    rounds,
    players: publicPlayerList,
    virtualPlayers: playerList.filter((player) => player.isBot),
    deals,
    leader,
    lastPlayer,
    tradingVolume,
    totalPairs,
    completedDeals,
    rejectedDeals,
    noOfferPairs,
    realizedSurplus,
    possibleSurplus,
    averageProfit: publicPlayerList.length ? publicPlayerList.reduce((sum, player) => sum + player.totalProfit, 0) / publicPlayerList.length : null,
    medianProfit: median(profits),
    leaderGap: leader && lastPlayer ? leader.totalProfit - lastPlayer.totalProfit : null,
    dealRate: totalPairs > 0 ? completedDeals / totalPairs : 0,
    marketEfficiency: possibleSurplus > 0 ? realizedSurplus / possibleSurplus : 0,
    averageDealsPerPlayer: publicPlayerList.length ? publicPlayerList.reduce((sum, player) => sum + player.deals, 0) / publicPlayerList.length : 0,
    buyerProfit,
    sellerProfit,
    highlights: {
      bestBuyer: highlightBy((deal) => deal.buyerBenefit),
      bestSeller: highlightBy((deal) => deal.sellerBenefit),
      mostEqual: highlightBy((deal) => deal.gap, 'asc'),
      mostUnequal: highlightBy((deal) => deal.gap)
    }
  };
}

function draftFromSettings(settings) {
  if (!settings) return null;
  return {
    roundsTotal: String(settings.roundsTotal),
    buyerMax: String(settings.buyerMax),
    sellerMin: String(settings.sellerMin),
    dealSeconds: String(settings.dealSeconds)
  };
}

function cleanIntegerDraft(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.replace(/^0+(?=\d)/, '');
}

function App() {
  const { state, error, setError } = useSocketState();
  if (isDashboard) return <><TrackingNotice state={state} socket={socket}/><DashboardApp state={state} /></>;
  if (isTeacher) return (
    <TeacherGate socket={socket} playerScreenCount={state?.playerScreenCount}>
      <TrackingNotice state={state} socket={socket} teacher />
      <TeacherApp state={state} error={error} setError={setError} />
    </TeacherGate>
  );
  return <PlayerGate socket={socket}>{({participant,onOpenProfile})=><><TrackingNotice state={state} socket={socket}/><button className="platform-profile-button" onClick={onOpenProfile}>Профиль</button><PlayerApp state={state} error={error} setError={setError} participant={participant} onOpenProfile={onOpenProfile}/></>}</PlayerGate>;
}

function PlayerApp({ state, error, setError, participant, onOpenProfile }) {
  const [joined, setJoined] = useState(false);
  useAutoFullscreen(true);
  useEffect(() => {
    const join = () => socket.emit('join_game');
    const done = () => { setJoined(true); setError(''); };
    const reset = () => { setJoined(false); join(); };
    socket.on('connect', join); socket.on('join_ack', done); socket.on('reconnect_ack', done); socket.on('session_reset', reset);
    socket.connect();
    return () => { socket.off('connect', join); socket.off('join_ack', done); socket.off('reconnect_ack', done); socket.off('session_reset', reset); socket.disconnect(); };
  }, [participant.id]);
  if (!joined || !state?.me) return <Shell><h1>Подключаемся к игре…</h1>{error && <p className="error">{error}</p>}<button onClick={()=>socket.emit('join_game')}>Повторить вход</button><button onClick={onOpenProfile}>Профиль</button></Shell>;

  if (state.productPulse?.activeStep) {
    return state.productPulse.submitted
      ? <ProductPulseSubmitted pulse={state.productPulse} />
      : <ProductPulsePlayerSurvey pulse={state.productPulse} error={error} />;
  }

  if (state.marketPulse?.activePhase || state.marketPulse?.activeStep) {
    if (!state.marketPulse.activeStep) return <MarketPulseStepWaiting pulse={state.marketPulse} />;
    return state.marketPulse.submitted
      ? <MarketPulseSubmitted pulse={state.marketPulse} />
      : <MarketPulsePlayerSurvey pulse={state.marketPulse} error={error} />;
  }

  if (state.phase === 'lobby') return <WaitingRoom state={state} />;
  if (state.phase === 'decision') {
    return state.scenario?.market
      ? <MarketScreen state={state} error={error} />
      : <DealScreen state={state} error={error} />;
  }
  if (state.phase === 'result' || state.phase === 'game_over') {
    return state.scenario?.market ? <MarketPlayerResult state={state} /> : <PlayerResult state={state} />;
  }

  return <LoadingScreen />;
}

function ProductPulsePlayerSurvey({ pulse, error }) {
  const step = pulse.activeStep;
  const config = pulse.config || {};
  const selectedProduct = productPulseSelectedProduct(pulse);
  const minSelections = config.minSelections || 2;
  const maxSelections = config.maxSelections || 3;
  const isSellerQuestion = step === PRODUCT_PULSE_SELLER_PRICE;
  const priceMin = isSellerQuestion ? config.sellerPriceMin : config.buyerPriceMin;
  const priceMax = isSellerQuestion ? config.sellerPriceMax : config.buyerPriceMax;
  const reference = isSellerQuestion ? config.sellerReferenceCost : config.buyerReferenceBudget;
  const [selectedIds, setSelectedIds] = useState([]);
  const [price, setPrice] = useState(Math.round(((priceMin || 50) + (priceMax || 100)) / 2));

  useEffect(() => {
    setSelectedIds([]);
    setPrice(Math.round(((priceMin || 50) + (priceMax || 100)) / 2));
  }, [step, priceMin, priceMax]);

  function toggleProduct(productId) {
    setSelectedIds((current) => {
      if (current.includes(productId)) return current.filter((id) => id !== productId);
      if (current.length >= maxSelections) return current;
      return [...current, productId];
    });
  }

  function submit() {
    if (step === PRODUCT_PULSE_PRODUCT_VOTE) {
      if (selectedIds.length < minSelections) return;
      socket.emit('product_pulse_submit', { selectedProductIds: selectedIds });
      return;
    }
    socket.emit('product_pulse_submit', { price: clampPrice(price, priceMin, priceMax) });
  }

  if (step === PRODUCT_PULSE_PRODUCT_VOTE) {
    const canSubmit = selectedIds.length >= minSelections;
    return (
      <Shell className="playerShell pulsePlayerShell">
        <section className="panel pulsePlayerPanel">
          <header className="pulsePlayerHeader">
            <div>
              <p className="eyebrow gameTitle">Product Vote</p>
              <h1>Чем будем торговать сегодня?</h1>
            </div>
            <div className="pulseStepBadge">1 / 3</div>
          </header>

          <section className="pulseQuestionBlock productVoteBlock">
            <h2>Выбери {minSelections}-{maxSelections} продукта</h2>
            <div className="productChoiceGrid">
              {(config.products || []).map((product) => (
                <button
                  key={product.id}
                  type="button"
                  className={selectedIds.includes(product.id) ? 'productOptionCard selected' : 'productOptionCard'}
                  disabled={!selectedIds.includes(product.id) && selectedIds.length >= maxSelections}
                  onClick={() => toggleProduct(product.id)}
                >
                  <ProductImage product={product} />
                  <span>{product.label}</span>
                </button>
              ))}
            </div>
          </section>

          <footer className="pulsePlayerFooter">
            <span>{selectedIds.length}/{maxSelections}</span>
            <button className={canSubmit ? 'primary big' : 'ghost big'} disabled={!canSubmit} onClick={submit}>
              Сохранить голос
            </button>
          </footer>
          {error && <p className="error">{error}</p>}
        </section>
      </Shell>
    );
  }

  const normalizedPrice = clampPrice(price, priceMin, priceMax);
  const canSubmit = Number.isFinite(normalizedPrice);
  return (
    <Shell className="playerShell pulsePlayerShell">
      <section className="panel pulsePlayerPanel">
        <header className="pulsePlayerHeader">
          <div className="productQuestionTitle">
            <ProductImage product={selectedProduct} className="productHeaderImage" />
            <p className="eyebrow gameTitle">{selectedProduct.label}</p>
            <h1>{isSellerQuestion ? 'Представь, что ты продавец' : 'Представь, что ты покупатель'}</h1>
          </div>
          <div className="pulseStepBadge">{isSellerQuestion ? '2 / 3' : '3 / 3'}</div>
        </header>

        <section className="pulseQuestionBlock productPriceBlock">
          <h2>
            {isSellerQuestion
              ? `За сколько монет ты бы продавал ${selectedProduct.label}?`
              : `За сколько монет ты бы покупал ${selectedProduct.label}?`}
          </h2>
          <p className="muted">
            {isSellerQuestion
              ? `Себестоимость: ${reference} монет. Ниже ${reference} продавать невыгодно.`
              : `Бюджет покупателя: ${reference} монет. Чем ниже цена, тем больше монет останется.`}
          </p>
          <div className="productPriceControl">
            <strong>{normalizedPrice} монет</strong>
            <div className="priceStepper">
              <button className="ghost square" onClick={() => setPrice(normalizedPrice - 1)}>-</button>
              <input
                value={normalizedPrice}
                inputMode="numeric"
                onChange={(event) => setPrice(event.target.value)}
              />
              <button className="ghost square" onClick={() => setPrice(normalizedPrice + 1)}>+</button>
            </div>
          </div>
          <input
            className="priceRange"
            type="range"
            min={priceMin}
            max={priceMax}
            value={normalizedPrice}
            onChange={(event) => setPrice(event.target.value)}
          />
          <div className="rangeLabels">
            <span>{priceMin}</span>
            <span>{priceMax}</span>
          </div>
        </section>

        <footer className="pulsePlayerFooter">
          <span>Цена от {priceMin} до {priceMax}</span>
          <button className={canSubmit ? 'primary big' : 'ghost big'} disabled={!canSubmit} onClick={submit}>
            Сохранить цену
          </button>
        </footer>
        {error && <p className="error">{error}</p>}
      </section>
    </Shell>
  );
}

function ProductPulseSubmitted({ pulse }) {
  const step = pulse.activeStep;
  const selectedProduct = productPulseSelectedProduct(pulse);
  return (
    <Shell className="playerShell pulsePlayerShell">
      <section className="panel narrow centeredPanel">
        <p className="eyebrow gameTitle">{productPulseStepTitle(step)}</p>
        <h1>Ответ сохранен</h1>
        <p className="muted">
          {step === PRODUCT_PULSE_PRODUCT_VOTE
            ? 'Сейчас посмотрим, какой продукт выбрал класс.'
            : `Сохранили ожидание цены для продукта: ${selectedProduct.label}.`}
        </p>
      </section>
    </Shell>
  );
}

function MarketPulsePlayerSurvey({ pulse, error }) {
  const phase = pulse.activePhase || MARKET_PULSE_PRE;
  const step = pulse.activeStep || MARKET_PULSE_ASSOCIATION;
  const config = pulse.config || {};
  const maxAssociationSelections = config.maxAssociationSelections || 3;
  const customTextMaxLength = config.customTextMaxLength || 80;
  const [associationIds, setAssociationIds] = useState([]);
  const [associationCustomText, setAssociationCustomText] = useState('');
  const [emotionId, setEmotionId] = useState('');
  const [emotionCustomText, setEmotionCustomText] = useState('');

  const hasAssociation = associationIds.length > 0 || associationCustomText.trim();
  const hasEmotion = Boolean(emotionId || emotionCustomText.trim());
  const canSubmit = step === MARKET_PULSE_EMOTION ? hasEmotion : hasAssociation;

  function toggleAssociation(id) {
    setAssociationIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= maxAssociationSelections) return current;
      return [...current, id];
    });
  }

  function submitSurvey() {
    if (!canSubmit) return;
    socket.emit('market_pulse_submit', {
      surveyPhase: phase,
      pollStep: step,
      associationSelectedIds: associationIds,
      associationCustomText,
      emotionSelectedId: emotionId,
      emotionCustomText
    });
  }

  return (
    <Shell className="playerShell pulsePlayerShell">
      <section className="panel pulsePlayerPanel">
        <header className="pulsePlayerHeader">
          <div>
            <p className="eyebrow gameTitle">{marketPulsePhaseTitle(phase)}</p>
            <h1>{step === MARKET_PULSE_EMOTION ? 'Настроение' : 'Про рынок'}</h1>
          </div>
          <div className="pulseStepBadge">{step === MARKET_PULSE_EMOTION ? '2 / 2' : '1 / 2'}</div>
        </header>

        <div className="pulseQuestionGrid single">
          {step === MARKET_PULSE_ASSOCIATION ? (
          <section className="pulseQuestionBlock">
            <h2>{marketPulseAssociationQuestion(phase)}</h2>
            <p className="muted">Выбери до {maxAssociationSelections} вариантов.</p>
            <div className="chipGrid">
              {(config.associationOptions || []).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={associationIds.includes(option.id) ? 'surveyChip selected' : 'surveyChip'}
                  disabled={!associationIds.includes(option.id) && associationIds.length >= maxAssociationSelections}
                  onClick={() => toggleAssociation(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {pulse.freeTextEnabled && (
              <label className="pulseTextLabel">
                Хочешь добавить свое слово?
                <input
                  value={associationCustomText}
                  maxLength={customTextMaxLength}
                  onChange={(event) => setAssociationCustomText(event.target.value)}
                  placeholder="Напиши коротко"
                />
              </label>
            )}
          </section>
          ) : (
          <section className="pulseQuestionBlock">
            <h2>{marketPulseEmotionQuestion(phase)}</h2>
            <p className="muted">Выбери одно чувство.</p>
            <div className="chipGrid emotionChips">
              {(config.emotionOptions || []).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={emotionId === option.id ? 'surveyChip selected' : 'surveyChip'}
                  onClick={() => setEmotionId(emotionId === option.id ? '' : option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {pulse.freeTextEnabled && (
              <label className="pulseTextLabel">
                Хочешь добавить свое чувство?
                <input
                  value={emotionCustomText}
                  maxLength={customTextMaxLength}
                  onChange={(event) => setEmotionCustomText(event.target.value)}
                  placeholder="Напиши коротко"
                />
              </label>
            )}
          </section>
          )}
        </div>

        <footer className="pulsePlayerFooter">
          <p className="muted">
            {pulse.freeTextEnabled
              ? 'Свободные слова проверяются перед общим экраном.'
              : 'Сейчас свободные ответы не показываются.'}
          </p>
          <button className="primary big" disabled={!canSubmit} onClick={submitSurvey}>
            {step === MARKET_PULSE_EMOTION ? 'Сохранить настроение' : 'Сохранить ассоциации'}
          </button>
        </footer>
        {error && <p className="error">{error}</p>}
      </section>
    </Shell>
  );
}

function MarketPulseSubmitted({ pulse }) {
  const phase = pulse.activePhase || pulse.currentResponse?.surveyPhase || MARKET_PULSE_PRE;
  const step = pulse.activeStep || pulse.currentResponse?.pollStep || MARKET_PULSE_ASSOCIATION;
  const response = pulse.currentResponse || {};
  const hasPendingText = step === MARKET_PULSE_EMOTION
    ? response.emotionCustomStatus === 'free_text_pending'
    : response.associationCustomStatus === 'free_text_pending';

  return (
    <Shell className="playerShell">
      <section className="panel narrow centeredPanel pulseSavedPanel">
        <p className="eyebrow gameTitle">{marketPulsePhaseTitle(phase)}</p>
        <h1>Ответ сохранен</h1>
        <p className="muted">
          {step === MARKET_PULSE_EMOTION ? marketPulseSavedText(phase) : 'Скоро ведущий покажет следующий вопрос.'}
        </p>
        {hasPendingText && (
          <div className="pulseNotice">
            Твое слово сохранено. Перед показом на общем экране система проверит его.
          </div>
        )}
      </section>
    </Shell>
  );
}

function MarketPulseStepWaiting({ pulse }) {
  const phase = pulse.activePhase || MARKET_PULSE_PRE;
  return (
    <Shell className="playerShell">
      <section className="panel narrow centeredPanel pulseSavedPanel">
        <p className="eyebrow gameTitle">{marketPulsePhaseTitle(phase)}</p>
        <h1>Ответ сохранен</h1>
        <p className="muted">Ждем следующий мини-опрос от ведущего.</p>
      </section>
    </Shell>
  );
}

function WaitingRoom({ state }) {
  return (
    <Shell className="playerShell">
      <section className="panel narrow centeredPanel">
        <p className="eyebrow gameTitle">Buy & Sell</p>
        <h1>Ждем старт</h1>
        <div className="statusPills">
          <span>{state.playerCount} игроков</span>
          <span>{Math.floor(state.playerCount / 2)} пар</span>
          <span>{state.scenario?.shortTitle || 'Scenario'}</span>
        </div>
        <ProductBadge pulse={state.productPulse} />
        <p className="muted">Ведущий запустит выбранный сценарий.</p>
      </section>
    </Shell>
  );
}

function ProductBadge({ pulse }) {
  if (!pulse?.selectedProduct) return null;
  const product = pulse.selectedProduct;
  return (
    <div className="productTextBadge">
      <ProductImage product={product} className="productBadgeImage" />
      <span>Товар</span>
      <strong>{product.label}</strong>
    </div>
  );
}

function playerDisplayName(player) {
  if (!player) return '-';
  return player.isBot ? (player.botDisplayName || player.name || 'Бот') : player.name;
}

function VirtualPlayerNote({ player }) {
  if (!player?.isBot) return null;
  return (
    <div className="virtualPlayerNote">
      <p>Бот помогает завершить раунд, когда не хватает пары.</p>
    </div>
  );
}

function marketRoleTitle(role) {
  return role === 'buyer' ? 'Покупатель' : role === 'seller' ? 'Продавец' : 'Игрок';
}

function marketValueLabel(role) {
  return role === 'buyer' ? 'Твой максимум' : 'Твой минимум';
}

function marketProfitForPrice(participant, price) {
  if (!participant) return 0;
  return participant.role === 'buyer' ? participant.value - price : price - participant.value;
}

function MarketScreen({ state, error }) {
  const now = useNow();
  const market = state.market;
  const participant = market?.participant;
  const range = market?.offerRange || { min: 0, max: 10 };
  const ownOffer = market?.ownOffer || null;
  const [price, setPrice] = useState(ownOffer?.price ?? Math.round((range.min + range.max) / 2));

  useEffect(() => {
    const nextRange = market?.offerRange || { min: 0, max: 10 };
    const fallback = participant?.role === 'buyer'
      ? Math.min(participant.value ?? nextRange.max, Math.max(nextRange.min, 7))
      : Math.max(participant?.value ?? nextRange.min, Math.min(nextRange.max, 7));
    setPrice(ownOffer?.price ?? fallback);
  }, [state.roundNumber, participant?.role, participant?.value, range.min, range.max, ownOffer?.id]);

  if (!market || !participant) {
    return (
      <Shell className="playerShell">
        <section className="panel narrow centeredPanel">
          <p className="eyebrow gameTitle">Buy & Sell</p>
          <h1>Ждем рынок</h1>
          <p className="muted">Ведущий готовит общий рынок.</p>
        </section>
      </Shell>
    );
  }

  const normalizedPrice = clampPrice(price, range.min, range.max);
  const isPaused = state.isPaused;
  const deal = market.deal;
  const isFinished = participant.status === 'deal' || participant.status === 'no_deal';
  const priceChanged = !ownOffer || ownOffer.price !== normalizedPrice;
  const canPostOffer = !isPaused && !isFinished && priceChanged;
  const profitPreview = marketProfitForPrice(participant, normalizedPrice);
  const availableOffers = market.availableOffers || [];

  function postOffer() {
    if (!canPostOffer) return;
    socket.emit('market_post_offer', { price: normalizedPrice });
  }

  return (
    <Shell className="playerShell marketShell">
      <section className={`marketSurface${isPaused ? ' isPaused' : ''}`}>
        <header className="dealHeader">
          <div>
            <p className="eyebrow gameTitle">Digital Market</p>
            <h1>{marketRoleTitle(participant.role)}</h1>
          </div>
          <div className="timerBadge">{formatTimeLeft(state, now)}</div>
        </header>

        {isPaused && (
          <div className="pauseOverlay" role="status" aria-live="polite">
            <div>
              <span>Пауза</span>
              <strong>Игра остановлена ведущим</strong>
              <p>Продолжим после команды ведущего.</p>
            </div>
          </div>
        )}

        <div className="marketGrid">
          <section className={`roleCard marketRoleCard ${participant.role}`}>
            <span>Твоя роль</span>
            <strong>{marketRoleTitle(participant.role)}</strong>
            <ProductBadge pulse={state.productPulse} />
            <p>{marketValueLabel(participant.role)}: {participant.value}</p>
            {state.productPulse?.selectedProduct && (
              <p className="turnCue">
                {participant.role === 'buyer'
                  ? `Покупай ${state.productPulse.selectedProduct.label} дешевле своего максимума.`
                  : `Продавай ${state.productPulse.selectedProduct.label} дороже своего минимума.`}
              </p>
            )}
            {deal ? (
              <div className="marketDealMini">
                <span>Сделка закрыта</span>
                <strong>{deal.price} монет</strong>
                <p>Твоя выгода: {formatProfit(marketProfitForPrice(participant, deal.price))}</p>
              </div>
            ) : ownOffer ? (
              <div className="marketDealMini">
                <span>Твоя заявка</span>
                <strong>{ownOffer.price} монет</strong>
                <p>Ее может принять игрок другой роли.</p>
              </div>
            ) : (
              <p className="turnCue">Выставь свою цену или прими подходящую заявку.</p>
            )}
          </section>

          <section className="numbersCard marketNumbers">
            <div>
              <span>Сделки</span>
              <strong>{market.summary.completedDeals}/{market.summary.possibleDeals}</strong>
            </div>
            <div>
              <span>Средняя цена</span>
              <strong>{market.summary.averagePrice ?? '-'}</strong>
            </div>
            <div>
              <span>Buyer на рынке</span>
              <strong>{market.summary.activeBuyers}</strong>
            </div>
            <div>
              <span>Seller на рынке</span>
              <strong>{market.summary.activeSellers}</strong>
            </div>
          </section>

          <section className="panel marketPostPanel">
            <div className="sectionHeader">
              <div>
                <p className="eyebrow">{ownOffer ? 'Обновить заявку' : 'Новая заявка'}</p>
                <h2>{normalizedPrice} монет</h2>
              </div>
              <div className="priceStepper">
                <button className="ghost square" disabled={isPaused || isFinished} onClick={() => setPrice(normalizedPrice - 1)}>-</button>
                <input
                  value={normalizedPrice}
                  disabled={isPaused || isFinished}
                  inputMode="numeric"
                  onChange={(event) => setPrice(event.target.value)}
                />
                <button className="ghost square" disabled={isPaused || isFinished} onClick={() => setPrice(normalizedPrice + 1)}>+</button>
              </div>
            </div>
            <input
              className="priceRange"
              type="range"
              min={range.min}
              max={range.max}
              value={normalizedPrice}
              disabled={isPaused || isFinished}
              onChange={(event) => setPrice(event.target.value)}
            />
            <div className="rangeLabels">
              <span>{range.min}</span>
              <span>{range.max}</span>
            </div>
            <div className="privatePreview">
              <span>Твоя выгода при сделке</span>
              <strong>{formatProfit(profitPreview)}</strong>
              <small>Данные других игроков скрыты.</small>
            </div>
            <button className={canPostOffer ? 'primary big' : 'ghost big'} disabled={!canPostOffer} onClick={postOffer}>
              {ownOffer ? 'Обновить цену' : 'Выставить цену'}
            </button>
          </section>

          <section className="panel marketBoardPanel">
            <div className="sectionHeader">
              <div>
                <p className="eyebrow">Доступные заявки</p>
                <h2>{participant.role === 'buyer' ? 'Seller asks' : 'Buyer bids'}</h2>
              </div>
            </div>
            <MarketOfferList offers={availableOffers} disabled={isPaused || isFinished} />
            {error && <p className="error">{error}</p>}
          </section>
        </div>
      </section>
    </Shell>
  );
}

function MarketOfferList({ offers = [], disabled = false }) {
  const visibleOffers = offers.slice(0, 6);
  if (!visibleOffers.length) {
    return (
      <div className="emptyMarketBoard">
        <strong>Пока нет заявок</strong>
        <p>Можно выставить свою цену и ждать ответа.</p>
      </div>
    );
  }

  return (
    <div className="marketOfferList">
      {visibleOffers.map((offer) => (
        <article key={offer.id} className={offer.canAccept ? 'marketOfferCard' : 'marketOfferCard blocked'}>
          <div>
            <span>{offer.type === 'bid' ? 'Покупает' : 'Продает'}</span>
            <strong>{offer.price}</strong>
            <small>{offer.playerName}</small>
          </div>
          <button
            className={offer.canAccept ? 'success' : 'ghost'}
            disabled={disabled || !offer.canAccept}
            onClick={() => socket.emit('market_accept_offer', { offerId: offer.id })}
          >
            Принять
          </button>
        </article>
      ))}
    </div>
  );
}

function DealScreen({ state, error }) {
  const now = useNow();
  const pair = state.pair;
  const me = state.me;
  const initialRange = pair?.offerRange || { min: 0, max: 10 };
  const [price, setPrice] = useState(Math.round((initialRange.min + initialRange.max) / 2));

  useEffect(() => {
    if (pair && !pair.deal) {
      const range = pair.offerRange || { min: 0, max: 10 };
      setPrice(pair.currentOffer?.price ?? Math.round((range.min + range.max) / 2));
    }
  }, [pair?.id, pair?.offerRange?.min, pair?.offerRange?.max, pair?.currentOffer?.id]);

  if (me.role === 'observer' || !pair) {
    return (
      <Shell className="playerShell">
        <section className="panel narrow centeredPanel">
          <p className="eyebrow gameTitle">Buy & Sell</p>
          <h1>Пока нет пары</h1>
          <p className="muted">Если подключится еще один игрок, ведущий сможет перезапустить тренировку.</p>
        </section>
      </Shell>
    );
  }

  const isOpenData = pair.openData !== false;
  const min = pair.offerRange?.min ?? pair.sellerMin ?? 0;
  const max = pair.offerRange?.max ?? pair.buyerMax ?? 10;
  const normalizedPrice = clampPrice(price, min, max);
  const preview = dealMath(pair, normalizedPrice);
  const privatePreview = isOpenData ? null : privateProfitPreview(pair, me.role, normalizedPrice);
  const currentOffer = pair.currentOffer;
  const incomingOffer = currentOffer && currentOffer.responderId === me.playerId;
  const ownOffer = currentOffer && currentOffer.proposerId === me.playerId;
  const isFinished = pair.status === 'deal' || pair.status === 'no_deal';
  const isPaused = state.isPaused;
  const isOpenFirst = pair.firstMoverRole === 'open' && !pair.firstMoverId;
  const isFirstMover = pair.firstMoverId === me.playerId;
  const offerActionsCount = pair.offerActionsCount ?? pair.offersCount ?? 0;
  const maxOffers = pair.maxOffers ?? 1;
  const canCounterOffer = Boolean(incomingOffer && offerActionsCount < maxOffers && !isFinished && !isPaused);
  const counterOfferChanged = Boolean(canCounterOffer && currentOffer && normalizedPrice !== currentOffer.price);
  const canFirstOffer = Boolean(!currentOffer && !isFinished && !isPaused && (isOpenFirst || isFirstMover));
  const canEditPrice = canFirstOffer || canCounterOffer;
  const canSubmitOffer = canFirstOffer || (canCounterOffer && counterOfferChanged);
  const firstMoverLabel = roleLabel(pair.firstMoverRole);
  const orderLabel = isOpenFirst
    ? 'Открытый ход'
    : canCounterOffer
      ? 'Ответ'
      : incomingOffer
        ? 'Финальный ответ'
        : isFirstMover
          ? 'Первый ход'
          : 'Ответ';
  const orderNote = isOpenFirst
    ? 'Любой в паре может первым назвать цену.'
    : canCounterOffer
      ? 'Можно принять или предложить другую цену.'
      : incomingOffer
        ? 'После отказа сделки не будет.'
        : isFirstMover
          ? 'Ты первым называешь цену.'
          : `Первым цену называет ${firstMoverLabel}.`;
  const priceControlsDisabled = !canEditPrice;
  const offerButtonLabel = canCounterOffer
    ? 'Предложить другую цену'
    : canFirstOffer
      ? 'Отправить цену'
      : ownOffer
        ? (currentOffer.stage === 'counter_offer' ? 'Встречная цена отправлена' : 'Цена отправлена')
        : isOpenFirst
          ? 'Любой может начать'
          : `Ждем ${firstMoverLabel}`;

  function submitOffer() {
    if (!canSubmitOffer) return;
    socket.emit('offer_price', { price: normalizedPrice });
  }

  return (
    <Shell className="playerShell dealShell">
      <section className={`dealSurface${isPaused ? ' isPaused' : ''}`}>
        <header className="dealHeader">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>{roleLabel(me.role)}</h1>
          </div>
          <div className="timerBadge">{formatTimeLeft(state, now)}</div>
        </header>

        {isPaused && (
          <div className="pauseOverlay" role="status" aria-live="polite">
            <div>
              <span>Пауза</span>
              <strong>Игра остановлена ведущим</strong>
              <p>Продолжим после команды ведущего.</p>
            </div>
          </div>
        )}

        <div className="dealGrid">
          <section className={`roleCard ${me.role}`}>
            <span>Твоя роль</span>
            <strong>{me.role === 'buyer' ? 'Покупатель' : 'Продавец'}</strong>
            <ProductBadge pulse={state.productPulse} />
            <p className="turnCue">{orderLabel}. {orderNote}</p>
            {state.productPulse?.selectedProduct && (
              <p>
                {me.role === 'buyer'
                  ? `Твоя цель: купить ${state.productPulse.selectedProduct.label}.`
                  : `Твоя цель: продать ${state.productPulse.selectedProduct.label}.`}
              </p>
            )}
            <p>{me.partner ? `Партнер: ${playerDisplayName(me.partner)}` : 'Пара назначается системой'}</p>
            <VirtualPlayerNote player={me.partner} />
            <PairMemory pair={pair} />
          </section>

          <RoundNumbersCard pair={pair} me={me} firstMoverLabel={firstMoverLabel} />

          <section className="panel pricePanel">
            <div className="sectionHeader">
              <div>
                <p className="eyebrow">Цена сделки</p>
                <h2>{normalizedPrice} монет</h2>
              </div>
              <div className="priceStepper">
                <button className="ghost square" disabled={priceControlsDisabled} onClick={() => setPrice(normalizedPrice - 1)}>-</button>
                <input
                  value={normalizedPrice}
                  disabled={priceControlsDisabled}
                  inputMode="numeric"
                  onChange={(event) => setPrice(event.target.value)}
                />
                <button className="ghost square" disabled={priceControlsDisabled} onClick={() => setPrice(normalizedPrice + 1)}>+</button>
              </div>
            </div>

            <input
              className="priceRange"
              type="range"
              min={min}
              max={max}
              value={normalizedPrice}
              disabled={priceControlsDisabled}
              onChange={(event) => setPrice(event.target.value)}
            />
            <div className="rangeLabels">
              <span>{min}</span>
              <span>{max}</span>
            </div>

            <div className="dealActions">
              <button className={canSubmitOffer ? 'primary big' : 'ghost big'} disabled={!canSubmitOffer} onClick={submitOffer}>
                {offerButtonLabel}
              </button>
            </div>

            {isOpenData ? <BenefitBar deal={preview} /> : <PrivateProfitPreview preview={privatePreview} />}
          </section>

          <section className="panel offerPanel">
            {pair.deal ? (
              <DealSummary pair={pair} currentPlayerId={me.playerId} />
            ) : isFinished ? (
              <NoDealSummary />
            ) : incomingOffer ? (
              <IncomingOffer
                offer={currentOffer}
                pair={pair}
                role={me.role}
                disabled={isPaused}
                canCounterOffer={canCounterOffer}
                counterOfferChanged={counterOfferChanged}
                onAccept={() => socket.emit('accept_offer')}
                onReject={() => socket.emit('reject_offer')}
                onCounterOffer={submitOffer}
              />
            ) : ownOffer ? (
              <PendingOffer offer={currentOffer} pair={pair} />
            ) : (
              <EmptyOffer role={me.role} isFirstMover={isFirstMover || isOpenFirst} isOpenFirst={isOpenFirst} firstMoverRole={pair.firstMoverRole} />
            )}
            {error && <p className="error">{error}</p>}
          </section>
        </div>
      </section>
    </Shell>
  );
}

function PairMemory({ pair }) {
  const history = pair.repeatedPairHistory || [];
  if (!history.length) return null;

  const reputation = pair.pairReputation || {};
  const last = history[history.length - 1];

  return (
    <div className="pairMemory">
      <span>История пары</span>
      <strong>{reputation.successfulDeals || 0}/{history.length} сделок</strong>
      <p>
        {last.dealSuccess
          ? `Прошлый раунд: цена ${formatNumber(last.price)}, ты +${formatNumber(last.ownBenefit)}, партнер +${formatNumber(last.partnerBenefit)}.`
          : 'В прошлом раунде сделки не было.'}
      </p>
    </div>
  );
}

function RoundNumbersCard({ pair, me, firstMoverLabel }) {
  if (pair.openData === false) {
    const privateLabel = me.role === 'buyer' ? 'Твой максимум' : 'Твой минимум';
    const privateValue = me.role === 'buyer' ? pair.buyerMax : pair.sellerMin;

    return (
      <section className="numbersCard">
        <div>
          <span>{privateLabel}</span>
          <strong>{privateValue}</strong>
        </div>
        <div>
          <span>Данные партнера</span>
          <strong>?</strong>
        </div>
        <div>
          <span>Диапазон цены</span>
          <strong>{pair.offerRange?.min}-{pair.offerRange?.max}</strong>
        </div>
        <div>
          <span>Первый ход</span>
          <strong>{firstMoverLabel}</strong>
        </div>
      </section>
    );
  }

  return (
    <section className="numbersCard">
      <div>
        <span>Buyer максимум</span>
        <strong>{pair.buyerMax}</strong>
      </div>
      <div>
        <span>Seller минимум</span>
        <strong>{pair.sellerMin}</strong>
      </div>
      <div>
        <span>Общий выигрыш</span>
        <strong>{pair.totalSurplus}</strong>
      </div>
      <div>
        <span>Первый ход</span>
        <strong>{firstMoverLabel}</strong>
      </div>
    </section>
  );
}

function PrivateProfitPreview({ preview }) {
  if (!preview) return null;
  return (
    <div className="privatePreview">
      <span>{preview.label}</span>
      <strong>{preview.value}</strong>
      <small>{preview.note}. Данные партнера скрыты.</small>
    </div>
  );
}

function BenefitBar({ deal }) {
  if (!deal) return null;
  const buyerPercent = Math.max(0, Math.min(100, deal.buyerShare * 100));
  const sellerPercent = Math.max(0, Math.min(100, deal.sellerShare * 100));

  return (
    <div className="benefitBlock">
      <div className="benefitBar" style={{ '--buyer': `${buyerPercent}%`, '--seller': `${sellerPercent}%` }}>
        <div className="benefitBuyer" />
        <div className="benefitSeller" />
      </div>
      <div className="benefitValues">
        <span>Buyer: {deal.buyerBenefit}</span>
        <span>Seller: {deal.sellerBenefit}</span>
      </div>
    </div>
  );
}

function resultFailureCopy(pair, currentPlayerId) {
  const reason = pair?.noDealReason || '';
  const rejectedBy = pair?.lastOffer?.rejectedBy || null;

  if (!pair) {
    return {
      type: 'failed_no_match',
      title: 'Раунд завершен',
      reason: 'Сделки не было'
    };
  }

  if (reason.includes('timeout')) {
    return {
      type: 'failed_timeout',
      title: 'Время вышло',
      reason: 'Сделка не была заключена'
    };
  }

  if (['below_seller_minimum', 'above_buyer_maximum', 'impossible', 'impossible_timeout'].includes(reason)) {
    return {
      type: 'failed_impossible_price',
      title: 'Сделка не состоялась',
      reason: 'Цена не подошла одной из сторон'
    };
  }

  if (['rejected', 'possible_but_rejected', 'unknown_reject_possible_deal'].includes(reason) || rejectedBy) {
    const reasonText = rejectedBy === currentPlayerId
      ? 'Ты не принял предложение'
      : rejectedBy
        ? 'Партнер не принял предложение'
        : 'Предложение не приняли';

    return {
      type: 'failed_rejected',
      title: 'Сделка не состоялась',
      reason: reasonText
    };
  }

  return {
    type: 'failed_no_match',
    title: 'Раунд завершен',
    reason: 'Сделки не было'
  };
}

function productTradeLabel(productLabel) {
  return productLabel || 'товар';
}

function resultFeedbackForPlayer(pair, me, productLabel = '') {
  const currentPlayerId = me?.playerId;
  if (pair?.deal) {
    const isBuyer = pair.buyer?.id === currentPlayerId;
    const role = isBuyer ? 'buyer' : 'seller';
    const personalLimit = isBuyer ? pair.buyerMax : pair.sellerMin;
    const benefit = isBuyer ? pair.deal.buyerBenefit : pair.deal.sellerBenefit;
    const partnerBenefit = isBuyer ? pair.deal.sellerBenefit : pair.deal.buyerBenefit;
    const type = benefit > 0 ? 'success_profit' : 'success_zero';

    return {
      type,
      dealSuccess: true,
      title: 'Сделка заключена',
      amount: `Ты заработал ${formatProfit(benefit)}`,
      role,
      benefit,
      partnerBenefit,
      price: pair.deal.price,
      actionLine: isBuyer
        ? `Ты купил ${productTradeLabel(productLabel)} за ${formatNumber(pair.deal.price)}`
        : `Ты продал ${productTradeLabel(productLabel)} за ${formatNumber(pair.deal.price)}`,
      privateLabel: isBuyer ? 'Твой максимум' : 'Твой минимум',
      privateValue: personalLimit,
      partnerVisible: pair.openData !== false,
      failureReason: null
    };
  }

  const failure = resultFailureCopy(pair, currentPlayerId);
  return {
    ...failure,
    dealSuccess: false,
    amount: 'Ты заработал 0',
    role: me?.role || 'observer',
    benefit: 0,
    price: null,
    partnerVisible: false,
    failureReason: pair?.noDealReason || failure.type
  };
}

function ResultTransferScene({ feedback }) {
  return (
    <div className={`resultTransferScene ${feedback.role === 'seller' ? 'sellerView' : 'buyerView'}`} aria-hidden="true">
      <div className="transferNode buyerNode">
        <span>Buyer</span>
      </div>
      <div className="transferLane">
        <div className="tradeCardMini">{formatNumber(feedback.price)}</div>
        <div className="productToken" />
        <div className="coinToken coinOne" />
        <div className="coinToken coinTwo" />
        <div className="coinToken coinThree" />
      </div>
      <div className="transferNode sellerNode">
        <span>Seller</span>
      </div>
    </div>
  );
}

function ResultFactGrid({ feedback }) {
  return (
    <div className="resultTiles resultFactGrid">
      <div>
        <span>Цена сделки</span>
        <strong>{formatNumber(feedback.price)}</strong>
      </div>
      <div>
        <span>{feedback.role === 'buyer' ? 'Покупка' : 'Продажа'}</span>
        <strong>{feedback.actionLine}</strong>
      </div>
      <div className={feedback.benefit > 0 ? 'positiveTile' : 'neutralTile'}>
        <span>Твоя выгода</span>
        <strong>{formatProfit(feedback.benefit)}</strong>
      </div>
      <div>
        <span>{feedback.privateLabel}</span>
        <strong>{formatNumber(feedback.privateValue)}</strong>
      </div>
      {feedback.partnerVisible ? (
        <div>
          <span>Выгода партнера</span>
          <strong>{formatProfit(feedback.partnerBenefit)}</strong>
        </div>
      ) : (
        <div>
          <span>Данные партнера</span>
          <strong>Скрыты</strong>
        </div>
      )}
    </div>
  );
}

function DealResultFeedback({ feedback, settled }) {
  return (
    <div className={`resultFeedback ${feedback.type} ${settled ? 'settled' : ''}`}>
      <div className="resultHero">
        <p className="eyebrow successText">{feedback.title}</p>
        <strong className="resultProfit">{feedback.amount}</strong>
        <p>{feedback.actionLine}</p>
      </div>
      <ResultTransferScene feedback={feedback} />
      <ResultFactGrid feedback={feedback} />
      <p className="muted resultFooterText">
        {settled ? 'Ждем следующий раунд.' : 'Фиксируем итог сделки.'}
      </p>
    </div>
  );
}

function NoDealResultFeedback({ feedback, settled }) {
  return (
    <div className={`resultFeedback noDealState ${feedback.type} ${settled ? 'settled' : ''}`}>
      <div className="resultHero">
        <p className="eyebrow">Итог раунда</p>
        <h2>{feedback.title}</h2>
        <strong className="resultProfit neutralProfit">{feedback.amount}</strong>
      </div>
      <div className="noDealResultCard">
        <span>{feedback.reason}</span>
        <p>В следующем раунде можно попробовать другую цену.</p>
      </div>
      <p className="muted resultFooterText">
        {settled ? 'Ждем следующий раунд.' : 'Показываем итог без сделки.'}
      </p>
    </div>
  );
}

function BadgeAwardPlaceholders({ badges = [], visible }) {
  const visibleBadges = badges.filter((badge) => badge.shownToPlayer !== false).slice(0, 2);
  if (!visible || visibleBadges.length === 0) return null;

  return (
    <div className="badgeAwardList" aria-live="polite">
      {visibleBadges.map((badge) => (
        <div className={badge.isNew ? 'badgeAwardCard' : 'badgeAwardCard repeatBadge'} key={`${badge.id}-${badge.roundNumber}-${badge.count}`}>
          <span>{badge.isNew ? 'Новый бейдж' : 'Бейдж снова'}</span>
          <strong>{badge.title}</strong>
          <p>{badge.description}</p>
        </div>
      ))}
    </div>
  );
}

function IncomingOffer({
  offer,
  pair,
  role,
  disabled = false,
  canCounterOffer = false,
  counterOfferChanged = false,
  onAccept,
  onReject,
  onCounterOffer
}) {
  const deal = dealMath(pair, offer.price);
  const privatePreview = pair.openData === false ? privateProfitPreview(pair, role, offer.price) : null;
  const acceptance = offerAcceptanceForRole(pair, role, offer.price);

  return (
    <div className="stack incomingOffer">
      <p className="eyebrow">Твой ход</p>
      <div className="incomingOfferHeader">
        <span>{offer.stage === 'counter_offer' ? 'Встречное предложение' : 'Предложение партнера'}</span>
        <strong>{offer.price} монет</strong>
      </div>
      {pair.openData === false ? <PrivateProfitPreview preview={privatePreview} /> : <BenefitBar deal={deal} />}
      {!acceptance.canAccept && <p className="error">{acceptance.message}</p>}
      <div className="twoButtons">
        <button className="success" disabled={disabled || !acceptance.canAccept} onClick={onAccept}>Принять</button>
        {canCounterOffer ? (
          <button className="primary" disabled={disabled || !counterOfferChanged} onClick={onCounterOffer}>Предложить другую цену</button>
        ) : (
          <button className="danger" disabled={disabled} onClick={onReject}>Отклонить</button>
        )}
      </div>
      {canCounterOffer && (
        <p className="muted">
          {counterOfferChanged
            ? 'Можно отправить встречную цену.'
            : 'Подвинь бегунок или измени число, чтобы отправить другую цену.'}
        </p>
      )}
    </div>
  );
}

function PendingOffer({ offer, pair }) {
  const deal = dealMath(pair, offer.price);

  return (
    <div className="stack">
      <p className="eyebrow">{offer.stage === 'counter_offer' ? 'Встречная цена отправлена' : 'Цена отправлена'}</p>
      <h2>{offer.price} монет</h2>
      {pair.openData === false ? (
        <p className="muted">Партнер видит только свое приватное значение и решает, подходит ли цена.</p>
      ) : (
        <BenefitBar deal={deal} />
      )}
      <p className="muted">{offer.stage === 'counter_offer' ? 'Ждем финальный ответ партнера.' : 'Ждем ответ партнера.'}</p>
    </div>
  );
}

function EmptyOffer({ role, isFirstMover, isOpenFirst = false, firstMoverRole }) {
  return (
    <div className="stack">
      <p className="eyebrow">{isOpenFirst ? 'Открытый ход' : isFirstMover ? 'Первый ход' : 'Ответ'}</p>
      <h2>{isFirstMover ? 'Выбери цену' : `Ждем цену от ${roleLabel(firstMoverRole)}`}</h2>
      <p className="muted">
        {isOpenFirst
          ? 'Можно начать диалог первым или дождаться цены партнера.'
          : isFirstMover
          ? (role === 'buyer' ? 'Ниже цена - больше выгода Buyer.' : 'Выше цена - больше выгода Seller.')
          : 'После предложения можно будет ответить.'}
      </p>
    </div>
  );
}

function resultFeedbackForMarketPlayer(state) {
  const market = state.market;
  const participant = market?.participant;
  const deal = market?.deal;
  const productLabel = state.productPulse?.selectedProduct?.label || '';

  if (participant && deal) {
    const isBuyer = participant.role === 'buyer';
    const benefit = marketProfitForPrice(participant, deal.price);
    const partnerBenefit = isBuyer ? deal.sellerBenefit : deal.buyerBenefit;
    return {
      type: benefit > 0 ? 'success_profit' : 'success_zero',
      dealSuccess: true,
      title: 'Сделка заключена',
      amount: `Ты заработал ${formatProfit(benefit)}`,
      role: participant.role,
      benefit,
      partnerBenefit,
      price: deal.price,
      actionLine: isBuyer
        ? `Ты купил ${productTradeLabel(productLabel)} за ${formatNumber(deal.price)}`
        : `Ты продал ${productTradeLabel(productLabel)} за ${formatNumber(deal.price)}`,
      privateLabel: marketValueLabel(participant.role),
      privateValue: participant.value,
      partnerVisible: false,
      failureReason: null
    };
  }

  return {
    type: 'failed_no_match',
    dealSuccess: false,
    title: 'Сделка не состоялась',
    amount: 'Ты заработал 0',
    role: participant?.role || 'observer',
    benefit: 0,
    price: null,
    partnerVisible: false,
    reason: 'В этом раунде не удалось найти подходящую цену.',
    failureReason: 'market_no_deal'
  };
}

function MarketPlayerResult({ state }) {
  const reducedMotion = useReducedMotion();
  const [settled, setSettled] = useState(reducedMotion);
  const feedback = resultFeedbackForMarketPlayer(state);

  useEffect(() => {
    setSettled(reducedMotion);
    if (reducedMotion) return undefined;
    const timer = setTimeout(() => setSettled(true), 1200);
    return () => clearTimeout(timer);
  }, [state.roundNumber, state.phase, feedback.price, feedback.dealSuccess, reducedMotion]);

  return (
    <Shell className="playerShell resultShell">
      <section
        className={`panel resultPanel ${feedback.dealSuccess ? 'dealResultPanel' : 'noDealResultPanel'} ${reducedMotion ? 'reducedMotion' : ''}`}
        data-feedback-type={feedback.type}
        data-reduced-motion={reducedMotion ? 'true' : 'false'}
        data-deal-success={feedback.dealSuccess ? 'true' : 'false'}
        data-player-surplus={formatNumber(feedback.benefit)}
        data-partner-surplus-visible="false"
        data-failure-reason={feedback.failureReason || ''}
      >
        <p className="eyebrow gameTitle">Digital Market</p>
        <h1>{state.phase === 'game_over' ? 'Сценарий завершен' : 'Итог рынка'}</h1>
        <ProductBadge pulse={state.productPulse} />
        {feedback.dealSuccess ? (
          <DealResultFeedback feedback={feedback} settled={settled} />
        ) : (
          <NoDealResultFeedback feedback={feedback} settled={settled} />
        )}
      </section>
    </Shell>
  );
}

function PlayerResult({ state }) {
  const pair = state.pair || state.round?.result?.pairs?.find((item) => item.id === state.me?.pairId);
  const reducedMotion = useReducedMotion();
  const [settled, setSettled] = useState(reducedMotion);
  const feedback = resultFeedbackForPlayer(pair, state.me, state.productPulse?.selectedProduct?.label || '');
  const badges = state.me?.lastBadges || state.me?.lastResult?.badges || [];

  useEffect(() => {
    setSettled(reducedMotion);
    if (reducedMotion) return undefined;
    const timer = setTimeout(() => setSettled(true), 1800);
    return () => clearTimeout(timer);
  }, [pair?.id, pair?.deal?.price, pair?.noDealReason, state.phase, state.roundNumber, reducedMotion]);

  return (
    <Shell className="playerShell resultShell">
      <section
        className={`panel resultPanel ${feedback.dealSuccess ? 'dealResultPanel' : 'noDealResultPanel'} ${reducedMotion ? 'reducedMotion' : ''}`}
        data-feedback-type={feedback.type}
        data-reduced-motion={reducedMotion ? 'true' : 'false'}
        data-deal-success={feedback.dealSuccess ? 'true' : 'false'}
        data-player-surplus={formatNumber(feedback.benefit)}
        data-partner-surplus-visible={feedback.partnerVisible ? 'true' : 'false'}
        data-failure-reason={feedback.failureReason || ''}
        data-animation-duration-ms={reducedMotion ? '1' : '1800'}
      >
        <p className="eyebrow gameTitle">Buy & Sell</p>
        <h1>{state.phase === 'game_over' ? 'Сценарий завершен' : 'Итоги пары'}</h1>
        <ProductBadge pulse={state.productPulse} />
        {feedback.dealSuccess ? (
          <DealResultFeedback feedback={feedback} settled={settled} />
        ) : (
          <NoDealResultFeedback feedback={feedback} settled={settled} />
        )}
        <BadgeAwardPlaceholders badges={badges} visible={settled} />
      </section>
    </Shell>
  );
}

function TeacherClock({ state }) {
  const now = useNow();
  return <strong>{state.isPaused ? 'Пауза' : formatTimeLeft(state, now)}</strong>;
}

function ScreenControls({ view }) {
  return (
    <div className="screenControls">
      <a className="screenLink" href="/dashboard" target="_blank" rel="noopener noreferrer" title="Открыть в новой вкладке">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M12 17v4M7 21h10"/>
        </svg>
        Общий экран <span aria-hidden="true">↗</span>
      </a>
      <div className="segmented" role="group" aria-label="Что показывать на общем экране">
        {[['join','Лобби'], ['wifi','Wi-Fi'], ['summary','Итоги']].map(([id,label]) => (
          <button key={id} aria-pressed={view === id}
            onClick={() => socket.emit('teacher_dashboard_view', { view: id })}>{label}</button>
        ))}
      </div>
    </div>
  );
}

function LobbyRoster({ state }) {
  const online = state.players.filter(player => player.connected && !player.isBot).length;
  return (
    <section className="panel lobbyRoster">
      <div className="sectionHeader">
        <h2>{state.phase === 'lobby' ? 'Лобби' : 'Игроки и роли'}</h2>
        <div className="screenCounts" role="status">
          {state.playerScreenCount != null && <span title="Каждая открытая вкладка игрока, включая экран входа">Экранов на связи <b>{state.playerScreenCount}</b></span>}
          <span>Игроков на связи <b>{online}</b></span>
        </div>
      </div>
      {state.phase === 'lobby' && state.playerScreenCount > online && (
        <p className="muted">Никнеймы появятся после подтверждения профилей на планшетах.</p>
      )}
      {state.players.length > 0 && <PlayerRoster players={state.players} />}
    </section>
  );
}

function TeacherConfirmation({ action, onClose }) {
  const ref = React.useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="confirmDialog" aria-labelledby="confirm-title" onCancel={onClose}>
      <h2 id="confirm-title">{action.title}</h2>
      <p className="muted">{action.message}</p>
      <div className="confirmActions">
        <button className="ghost" onClick={onClose}>Отмена</button>
        <button className={action.danger ? 'danger' : 'primary'} onClick={() => {
          onClose();
          socket.emit(action.event, action.payload);
        }}>{action.label}</button>
      </div>
    </dialog>
  );
}

function TeacherApp({ state, error, setError }) {
  const [settings, setSettings] = useState(null);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [editingSetting, setEditingSetting] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [aiInsights, setAiInsights] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [teacherTab, setTeacherTab] = useState('game');

  useEffect(() => {
    if (state?.settings) {
      setSettings(state.settings);
      if (!editingSetting) {
        setSettingsDraft(draftFromSettings(state.settings));
      }
    }
  }, [state?.settings]);

  useEffect(() => {
    const handleInsights = (payload) => {
      setAiLoading(false);
      setAiInsights(payload);
    };
    const handleInsightsLoading = () => {
      setAiLoading(true);
    };

    socket.on('ai_insights', handleInsights);
    socket.on('ai_insights_loading', handleInsightsLoading);
    return () => {
      socket.off('ai_insights', handleInsights);
      socket.off('ai_insights_loading', handleInsightsLoading);
    };
  }, []);

  useEffect(() => {
    setAiInsights(null);
    setAiLoading(false);
  }, [state?.sessionId, state?.activeScenarioId]);

  function updateSetting(key, value) {
    const next = { ...(settings || state.settings), [key]: Number(value) };
    setSettings(next);
    setSettingsDraft(draftFromSettings(next));
    socket.emit('teacher_settings', next);
  }

  function requestAiInsights() {
    setAiLoading(true);
    socket.emit('teacher_ai_insights');
  }

  function updateNumberDraft(key, value) {
    const nextValue = cleanIntegerDraft(value);
    setSettingsDraft((draft) => ({
      ...(draft || draftFromSettings(settings || state.settings)),
      [key]: nextValue
    }));
  }

  function commitNumberSetting(key) {
    const currentSettings = settings || state.settings;
    const rawValue = settingsDraft?.[key];
    const nextValue = rawValue === '' || rawValue == null ? currentSettings[key] : Number(rawValue);
    setEditingSetting(null);
    updateSetting(key, nextValue);
  }

  function commitNumberOnEnter(event, key) {
    if (event.key === 'Enter') {
      commitNumberSetting(key);
      event.currentTarget.blur();
    }
  }

  const stage = JSON.stringify([state?.sessionId, state?.activeScenarioId, state?.phase, state?.roundNumber,
    state?.productPulse?.activeStep, state?.marketPulse?.activePhase, state?.marketPulse?.activeStep,
    state?.players?.map(p => p.id), state?.settings]);
  useEffect(() => { setConfirmation(null); }, [stage, teacherTab]);
  function ask(event, payload, title, message, label, danger = false) {
    setConfirmation({ event, payload, title, message, label, danger, stage });
  }

  if (!state || !settings || !settingsDraft) return <p className="teacherScreen">Загружаем игру…</p>;

  const finalRound = state.roundNumber >= settings.roundsTotal;
  const progress = state.progress || {};
  const controls = state.settingsControls || {};
  const roundsTotalOptions = controls.roundsTotalOptions || [1, 2];
  const dealSecondsOptions = controls.dealSecondsOptions || [60, 90, 120, 180];
  const buyerMaxRange = controls.buyerMaxRange || { min: 1, max: 100 };
  const sellerMinRange = controls.sellerMinRange || { min: 0, max: 99 };
  const scenarios = state.scenarios || [];
  const collecting = Boolean(state.productPulse?.activeStep || state.marketPulse?.activeStep);
  const projectingSurvey = collecting || state.productPulse?.dashboardView || state.marketPulse?.dashboardFocus;
  const screenView = state.dashboardView === 'summary' && projectingSurvey ? 'survey' : state.dashboardView;
  const canStart = state.phase === 'lobby' && state.playerCount >= 2 && !collecting;
  const canFinish = state.phase === 'decision';
  const canNext = state.phase === 'result' && !collecting;
  const canSelectScenario = state.phase === 'lobby' || state.phase === 'game_over';
  const bots = state.bots || null;
  const isMarketScenario = Boolean(state.scenario?.market);

  const settingsPanel = (
    <section className="panel">
      <p className="eyebrow">Настройки сценария</p>
      <label>
        Раунды
        <select disabled={state.phase === 'decision'} value={settings.roundsTotal} onChange={(event) => updateSetting('roundsTotal', event.target.value)}>
          {roundsTotalOptions.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </label>
      {isMarketScenario ? (
        <p className="muted scenarioNote">Значения Buyer и Seller берутся из сценарной сетки Digital Market.</p>
      ) : (
        <>
          <label>
            {state.scenario?.openData === false ? 'Максимальная цена' : 'Buyer максимум'}
            <input
              disabled={state.phase === 'decision'}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={settingsDraft.buyerMax}
              onFocus={() => setEditingSetting('buyerMax')}
              onChange={(event) => updateNumberDraft('buyerMax', event.target.value)}
              onBlur={() => commitNumberSetting('buyerMax')}
              onKeyDown={(event) => commitNumberOnEnter(event, 'buyerMax')}
            />
          </label>
          <label>
            {state.scenario?.openData === false ? 'Минимальная цена' : 'Seller минимум'}
            <input
              disabled={state.phase === 'decision'}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={settingsDraft.sellerMin}
              onFocus={() => setEditingSetting('sellerMin')}
              onChange={(event) => updateNumberDraft('sellerMin', event.target.value)}
              onBlur={() => commitNumberSetting('sellerMin')}
              onKeyDown={(event) => commitNumberOnEnter(event, 'sellerMin')}
            />
          </label>
        </>
      )}
      <label>
        Таймер
        <select disabled={state.phase === 'decision'} value={settings.dealSeconds} onChange={(event) => updateSetting('dealSeconds', event.target.value)}>
          {dealSecondsOptions.map((option) => (
            <option key={option} value={option}>{formatSecondsOption(option)}</option>
          ))}
        </select>
      </label>
    </section>
  );

  return (
    <main className="teacherScreen">
      <header className="teacherHeader">
        <div>
          <p className="eyebrow gameTitle">Купи-продай · Сценарий {state.scenario.order}</p>
          <h1>{state.scenario.title.replace(/^.*?\. /, '')}</h1>
        </div>
        <div className="teacherState">
          <span>{phaseLabel(state.phase)}</span>
          {state.roundNumber > 0 && <span>Раунд {state.roundNumber} из {settings.roundsTotal}</span>}
          {state.phase === 'decision' && <TeacherClock state={state} />}
        </div>
      </header>

      <div className="teacherToolbar">
        <nav className="teacherTabs" aria-label="Разделы панели ведущего">
          <button aria-pressed={teacherTab === 'game'} onClick={() => setTeacherTab('game')}>Игра</button>
          <button aria-pressed={teacherTab === 'surveys'} onClick={() => setTeacherTab('surveys')}>Опросы</button>
        </nav>
        <ScreenControls view={screenView} />
      </div>

      {teacherTab === 'game' ? (
      <section className="teacherGrid">
        <div className="teacherMain">
          <section className="panel teacherStats">
            <Stat label="Игроки" value={state.humanPlayerCount} />
            <Stat label="Боты" value={state.botCount} />
            {state.phase === 'lobby'
              ? <Stat label={isMarketScenario ? 'Возможные сделки' : 'Пары'} value={Math.floor(state.playerCount / 2)} />
              : <Stat label="Сделки" value={`${progress.completedPairs}/${progress.totalPairs}`} />}
            <Stat label="Средняя цена" value={progress.averagePrice ?? '—'} />
          </section>

          {state.phase === 'lobby' && <LobbyRoster state={state} />}
          {state.phase !== 'lobby' && <>
            <section className="panel">
              <h2>{isMarketScenario ? 'Заявки и сделки' : 'Сделки по парам'}</h2>
              {isMarketScenario ? <MarketTable market={state.market} /> : <PairTable pairs={state.pairs} />}
            </section>
            <AnalyticsPanel history={state.history} settings={settings} />
            <LobbyRoster state={state} />
          </>}
          {state.phase === 'lobby' && <div className="lobbySetup">
            <BotControlPanel ask={ask} bots={bots} phase={state.phase} />

            {settingsPanel}
          </div>}
        </div>

        <aside className="teacherSide">
          <section className="panel">
            <p className="eyebrow">Управление</p>
            <div className="actionGrid">
              <button className="primary" disabled={!canStart} onClick={() => ask('teacher_start', {}, 'Начать игру?', 'Участники получат роли, начнётся первый раунд и включится таймер.', 'Начать')}>Старт</button>
              <button className={state.isPaused ? 'warning active' : 'warning'} disabled={!canFinish} onClick={() => socket.emit('teacher_set_pause', { paused: !state.isPaused })}>
                {state.isPaused ? 'Продолжить' : 'Пауза'}
              </button>
              <button className="ghost" disabled={!canFinish} onClick={() => ask('teacher_finish_round', {}, 'Завершить раунд?', 'Торги прекратятся. Незакрытые предложения останутся без сделки.', 'Завершить', true)}>Завершить раунд</button>
              <button className="primary" disabled={!canNext} onClick={() => ask('teacher_next_round', {}, finalRound ? 'Завершить игру?' : 'Следующий раунд?', finalRound ? 'Участники увидят финальные результаты.' : 'Участники получат новые условия и запустится таймер.', finalRound ? 'Завершить' : 'Начать раунд')}>
                {state.roundNumber >= settings.roundsTotal ? 'Финал' : 'Следующий раунд'}
              </button>
              <button className="danger wide" onClick={() => ask('teacher_reset', {}, 'Сбросить игру?', 'Начнётся новое занятие. Сохранённые результаты останутся в архиве.', 'Да, сбросить', true)}>Сброс</button>
            </div>
            {collecting && <p className="muted scenarioNote">Сначала закройте текущий шаг во вкладке «Опросы».</p>}
            {error && <p className="error">{error}</p>}
          </section>

          <section className="panel">
            <p className="eyebrow">Сценарий</p>
            <label>
              Режим игры
              <select
                disabled={!canSelectScenario}
                value={state.activeScenarioId}
                onChange={(event) => ask('teacher_scenario', { scenarioId: event.target.value }, 'Сменить сценарий?', 'Откроется лобби со стандартными настройками сценария «' + event.target.selectedOptions[0].text + '».', 'Сменить')}
              >
                {scenarios.map((scenario) => (
                  <option key={scenario.id} value={scenario.id}>{scenarioMenuLabel(scenario)}</option>
                ))}
              </select>
            </label>
            <p className="muted scenarioNote">
              {isMarketScenario
                ? 'Групповой рынок: игроки видят публичные заявки, но скрытые значения других игроков не раскрываются.'
                : state.scenario?.openData === false
                ? 'Закрытые данные: все цены остаются в заданном диапазоне, но приватное значение партнера скрыто.'
                : 'Открытые данные: оба игрока видят весь диапазон сделки.'}
            </p>
          </section>

          {state.phase !== 'lobby' && <>
            <BotControlPanel ask={ask} bots={bots} phase={state.phase} />
            <AiBriefPanel
              insights={aiInsights}
              loading={aiLoading}
              historyCount={(state.history || []).length}
              onGenerate={requestAiInsights}
            />
            {settingsPanel}
          </>}
        </aside>
      </section>
      ) : (
      <section className="teacherSurveyGrid">
        <div className="teacherSurveyMain">
          <ProductPulseTeacherPanel ask={ask} pulse={state.productPulse} phase={state.phase} historyCount={(state.history || []).length} />
          <MarketPulseTeacherPanel ask={ask} pulse={state.marketPulse} phase={state.phase} historyCount={(state.history || []).length} />
        </div>

        <aside className="teacherSide">
          <section className="panel teacherStats surveyStats">
            <Stat label="Игроки" value={state.humanPlayerCount} />
            <Stat label="На связи" value={state.players.filter(p => p.connected && !p.isBot).length} />
            <Stat label="Фаза" value={phaseLabel(state.phase)} />
            <Stat label="Общий экран" value={{ summary: 'Итоги', wifi: 'Wi-Fi', join: 'Лобби', survey: 'Опрос' }[screenView]} />
          </section>

          <section className="panel">
            <div className="sectionHeader">
              <div>
                <p className="eyebrow">Игроки</p>
                <h2>Кто участвует</h2>
              </div>
            </div>
            <PlayerRoster players={state.players} />
          </section>
        </aside>
      </section>
      )}
      {confirmation?.stage === stage &&
        <TeacherConfirmation action={confirmation} onClose={() => setConfirmation(null)} />}
    </main>
  );
}

function AiBriefPanel({ insights, loading, historyCount, onGenerate }) {
  const hasHistory = historyCount > 0;
  const sourceLabel = insights?.source === 'openai' ? 'OpenAI' : 'Локально';
  const statusNote = insights?.status === 'not_configured'
    ? 'ключ не задан'
    : insights?.status === 'fallback'
      ? 'резервный анализ'
      : insights?.status === 'no_data'
        ? 'нет данных'
        : insights?.model || sourceLabel;

  return (
    <section className={`panel aiBriefPanel ${insights?.severity || ''}`}>
      <div className="aiBriefHeader">
        <div>
          <p className="eyebrow">AI-бриф</p>
          <h2>Инсайты ведущего</h2>
        </div>
        <button className="primary" disabled={!hasHistory || loading} onClick={onGenerate}>
          {loading ? 'Анализ...' : insights ? 'Обновить' : 'Сформировать'}
        </button>
      </div>

      {!hasHistory ? (
        <p className="muted">Бриф появится после первого завершенного раунда.</p>
      ) : insights ? (
        <div className="aiBriefContent">
          <div className="aiHeadline">
            <span className={`aiSeverity ${insights.severity}`}>{insightSeverityLabel(insights.severity)}</span>
            <strong>{insights.headline}</strong>
            <small>{insights.automatic ? 'авто' : 'вручную'} · {sourceLabel} · {statusNote}</small>
          </div>

          {insights.configHint && <p className="aiNotice">{insights.configHint}</p>}
          {insights.errorMessage && <p className="aiNotice warningNotice">{insights.errorMessage}</p>}

          <AiBriefList title="Что подсветить" items={insights.observations} />
          <AiBriefList title="Действия" items={insights.teacherActions} />
          <AiBriefList title="Вопросы классу" items={insights.discussionQuestions} />
          <AiBriefList title="Не раскрывать" items={insights.doNotReveal} subdued />
        </div>
      ) : (
        <p className="muted">{loading ? 'Формирую бриф...' : `Готово к анализу ${historyCount} раундов.`}</p>
      )}
    </section>
  );
}

function AiBriefList({ title, items = [], subdued = false }) {
  if (!items.length) return null;

  return (
    <div className={subdued ? 'aiBriefList subdued' : 'aiBriefList'}>
      <span>{title}</span>
      <ul>
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

function ProductPulseTeacherPanel({ ask, pulse, phase, historyCount }) {
  if (!pulse?.enabled && !pulse?.selectedProduct) {
    return (
      <section className="panel productTeacherPanel">
        <div className="sectionHeader">
          <div>
            <p className="eyebrow">Продукт</p>
            <h2>Выбор товара и цены</h2>
          </div>
          <button className="ghost" onClick={() => socket.emit('teacher_product_pulse_settings', { enabled: true })}>Включить</button>
        </div>
        <p className="muted">Выбор продукта отключен для занятия.</p>
      </section>
    );
  }

  const aggregates = pulse.aggregates || {};
  const locked = pulse.lockedSteps || {};
  const activeStep = pulse.activeStep;
  const expected = aggregates.expectedCount || 0;
  const canUseLobby = phase === 'lobby';
  const canStartVote = canUseLobby && !activeStep && !locked[PRODUCT_PULSE_PRODUCT_VOTE];
  const canStartSeller = canUseLobby && !activeStep && Boolean(pulse.selectedProduct) && !locked[PRODUCT_PULSE_SELLER_PRICE];
  const canStartBuyer = canUseLobby && !activeStep && Boolean(pulse.selectedProduct) && locked[PRODUCT_PULSE_SELLER_PRICE] && !locked[PRODUCT_PULSE_BUYER_PRICE];
  const canShowVote = Boolean(locked[PRODUCT_PULSE_PRODUCT_VOTE]);
  const canShowPrice = Boolean(locked[PRODUCT_PULSE_BUYER_PRICE]);
  const selectedProduct = productPulseSelectedProduct(pulse);
  const leaders = pulse.tiebreakProducts?.length
    ? pulse.tiebreakProducts
    : (aggregates.productVoteDistribution || []).filter((item) => item.count === (aggregates.productVoteDistribution?.[0]?.count || 0) && item.count > 0);

  return (
    <section className="panel productTeacherPanel">
      <div className="sectionHeader pulseTeacherHeader">
        <div>
          <p className="eyebrow">Продукт</p>
          <h2>Выбор товара и цены</h2>
        </div>
        <div className="pulseHeaderActions">
          <button className={activeStep === PRODUCT_PULSE_PRODUCT_VOTE ? 'warning active' : 'ghost'} disabled={!canStartVote} onClick={() => ask('teacher_product_vote_start', {}, 'Начать голосование?', 'На экранах игроков появится выбор товара.', 'Начать')}>
            Голосование
          </button>
          <button className={activeStep === PRODUCT_PULSE_SELLER_PRICE ? 'warning active' : 'ghost'} disabled={!canStartSeller} onClick={() => ask('teacher_product_price_start', { step: PRODUCT_PULSE_SELLER_PRICE }, 'Запросить цену продавца?', 'На экранах игроков откроется вопрос о цене.', 'Открыть')}>
            Цена продавца
          </button>
          <button className={activeStep === PRODUCT_PULSE_BUYER_PRICE ? 'warning active' : 'ghost'} disabled={!canStartBuyer} onClick={() => ask('teacher_product_price_start', { step: PRODUCT_PULSE_BUYER_PRICE }, 'Запросить цену покупателя?', 'На экранах игроков откроется вопрос о цене.', 'Открыть')}>
            Цена покупателя
          </button>
          <button className="ghost" disabled={!activeStep} onClick={() => ask('teacher_product_pulse_close', {}, 'Закрыть опрос?', 'Новые ответы больше не будут приниматься.', 'Закрыть опрос')}>
            Закрыть шаг
          </button>
        </div>
      </div>

      <div className="pulseTeacherStats">
        <Stat label="Голоса" value={`${aggregates.voteSubmitted || 0}/${expected}`} />
        <Stat label="Продавцы" value={`${aggregates.sellerPriceSubmitted || 0}/${expected}`} />
        <Stat label="Покупатели" value={`${aggregates.buyerPriceSubmitted || 0}/${expected}`} />
        <Stat label="Продукт" value={pulse.selectedProduct?.label || 'не выбран'} />
      </div>

      {activeStep && (
        <div className="pulseActiveNotice">
          <strong>Открыт шаг: {productPulseStepTitle(activeStep)}</strong>
          <span>Ученики видят текущий вопрос. Общий экран не показывает текущие варианты до закрытия шага.</span>
        </div>
      )}

      {pulse.tiebreakRequired && (
        <div className="productTieBreak">
          <strong>Есть равенство голосов</strong>
          <div>
            {leaders.map((product) => (
              <button key={product.id} className="warning productTieBreakButton" onClick={() => ask('teacher_product_select', { productId: product.id }, 'Утвердить товар?', 'Для занятия будет выбран товар «' + product.label + '».', 'Выбрать')}>
                <ProductImage product={product} className="productTinyImage" />
                <span>Выбрать: {product.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="productSelectedBanner">
        {pulse.selectedProduct && <ProductImage product={selectedProduct} className="productBannerImage" />}
        <span>Продукт занятия</span>
        <strong>{pulse.selectedProduct ? selectedProduct.label : 'Пока не выбран'}</strong>
      </div>

      <div className="pulseSwitchRow">
        <button
          className={pulse.dashboardView === PRODUCT_DASHBOARD_VOTE ? 'warning active' : 'ghost'}
          disabled={!canShowVote}
          onClick={() => socket.emit('teacher_product_dashboard_view', { view: PRODUCT_DASHBOARD_VOTE })}
        >
          Показать выбор товара
        </button>
        <button
          className={pulse.dashboardView === PRODUCT_DASHBOARD_PRICE ? 'warning active' : 'ghost'}
          disabled={!canShowPrice}
          onClick={() => socket.emit('teacher_product_dashboard_view', { view: PRODUCT_DASHBOARD_PRICE })}
        >
          Показать сравнение цен
        </button>
        <button
          className={pulse.enabled ? 'warning active' : 'ghost'}
          onClick={() => socket.emit('teacher_product_pulse_settings', { enabled: !pulse.enabled })}
        >
          {pulse.enabled ? 'Выбор продукта вкл' : 'Выбор продукта выкл'}
        </button>
      </div>

      <div className="productTeacherGrid">
        <ProductVoteDistribution items={aggregates.productVoteDistribution || []} />
        <ProductPriceSnapshot pulse={pulse} historyCount={historyCount} />
      </div>
    </section>
  );
}

function ProductVoteDistribution({ items = [] }) {
  const visible = items.slice(0, 7);
  const max = Math.max(1, visible[0]?.count || 0);
  return (
    <section className="productMiniPanel">
      <div className="miniHeader">
        <span>Голоса за продукт</span>
        <strong>{visible[0]?.count || '-'}</strong>
      </div>
      <div className="pulseMiniBars">
        {visible.map((item) => (
          <div className="pulseMiniBar" key={item.id}>
            <ProductLabel product={item} />
            <div><i style={{ width: `${Math.max(8, (item.count / max) * 100)}%` }} /></div>
            <strong>{item.count}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProductPriceSnapshot({ pulse, historyCount }) {
  const aggregates = pulse.aggregates || {};
  return (
    <section className="productMiniPanel">
      <div className="miniHeader">
        <span>Ожидания цены</span>
        <strong>{aggregates.completedPriceQuestions || 0}</strong>
      </div>
      <div className="productPriceLines">
        <div><span>Продавцы</span><strong>{productStatLine(aggregates.sellerPriceStats)}</strong></div>
        <div><span>Покупатели</span><strong>{productStatLine(aggregates.buyerPriceStats)}</strong></div>
        <div><span>Сделки</span><strong>{historyCount ? productStatLine(aggregates.dealPriceStats) : 'игра еще не завершалась'}</strong></div>
      </div>
    </section>
  );
}

function MarketPulseTeacherPanel({ ask, pulse, phase, historyCount }) {
  if (!pulse?.enabled && !pulse?.hasAnyResponses) {
    return (
      <section className="panel pulseTeacherPanel">
        <div className="sectionHeader">
          <div>
            <p className="eyebrow">Опрос</p>
            <h2>Ассоциации рынка</h2>
          </div>
          <button className="ghost" onClick={() => socket.emit('teacher_market_pulse_settings', { enabled: true })}>Включить</button>
        </div>
        <p className="muted">Опрос отключен для занятия.</p>
      </section>
    );
  }

  const aggregates = pulse.aggregates || {};
  const activePhase = pulse.activePhase;
  const activeStep = pulse.activeStep;
  const canStartPre = phase === 'lobby';
  const canStartPost = ['result', 'game_over'].includes(phase) && historyCount > 0;
  const preLocked = pulse.lockedSteps?.[MARKET_PULSE_PRE] || {};
  const postLocked = pulse.lockedSteps?.[MARKET_PULSE_POST] || {};
  const dashboardFocus = pulse.dashboardFocus || {};
  const expected = aggregates.expectedCount || 0;
  const canStartPreAssociation = canStartPre && !activeStep && !preLocked[MARKET_PULSE_ASSOCIATION];
  const canStartPreEmotion = canStartPre && !activeStep && preLocked[MARKET_PULSE_ASSOCIATION] && !preLocked[MARKET_PULSE_EMOTION];
  const canStartPostAssociation = canStartPost && !activeStep && !postLocked[MARKET_PULSE_ASSOCIATION];
  const canStartPostEmotion = canStartPost && !activeStep && postLocked[MARKET_PULSE_ASSOCIATION] && !postLocked[MARKET_PULSE_EMOTION];

  function startPulse(surveyPhase, pollStep) {
    ask('teacher_market_pulse_start', { surveyPhase, pollStep }, 'Начать мини-опрос?', marketPulseDisplayTitle(surveyPhase, pollStep) + '. Вопрос появится у всех игроков.', 'Начать');
  }

  function isFocused(surveyPhase, pollStep) {
    return dashboardFocus.surveyPhase === surveyPhase && dashboardFocus.pollStep === pollStep;
  }

  return (
    <section className="panel pulseTeacherPanel">
      <div className="sectionHeader pulseTeacherHeader">
        <div>
          <p className="eyebrow">Опрос</p>
          <h2>Ассоциации рынка</h2>
        </div>
        <div className="pulseHeaderActions">
          <button
            className={activePhase === MARKET_PULSE_PRE && activeStep === MARKET_PULSE_ASSOCIATION ? 'warning active' : 'ghost'}
            disabled={!canStartPreAssociation}
            onClick={() => startPulse(MARKET_PULSE_PRE, MARKET_PULSE_ASSOCIATION)}
          >
            До игры: ассоциации
          </button>
          <button
            className={activePhase === MARKET_PULSE_PRE && activeStep === MARKET_PULSE_EMOTION ? 'warning active' : 'ghost'}
            disabled={!canStartPreEmotion}
            onClick={() => startPulse(MARKET_PULSE_PRE, MARKET_PULSE_EMOTION)}
          >
            До игры: чувства
          </button>
          <button
            className={activePhase === MARKET_PULSE_POST && activeStep === MARKET_PULSE_ASSOCIATION ? 'warning active' : 'ghost'}
            disabled={!canStartPostAssociation}
            onClick={() => startPulse(MARKET_PULSE_POST, MARKET_PULSE_ASSOCIATION)}
          >
            После: ассоциации
          </button>
          <button
            className={activePhase === MARKET_PULSE_POST && activeStep === MARKET_PULSE_EMOTION ? 'warning active' : 'ghost'}
            disabled={!canStartPostEmotion}
            onClick={() => startPulse(MARKET_PULSE_POST, MARKET_PULSE_EMOTION)}
          >
            После: чувства
          </button>
          <button className="ghost" disabled={!activeStep} onClick={() => ask('teacher_market_pulse_close', {}, 'Закрыть опрос?', 'Новые ответы больше не будут приниматься.', 'Закрыть опрос')}>
            Закрыть мини-опрос
          </button>
        </div>
      </div>

      <div className="pulseTeacherStats">
        <Stat label="До: ассоциации" value={`${aggregates.preAssociationSubmitted || 0}/${expected}`} />
        <Stat label="До: чувства" value={`${aggregates.preEmotionSubmitted || 0}/${expected}`} />
        <Stat label="После: ассоциации" value={`${aggregates.postAssociationSubmitted || 0}/${expected}`} />
        <Stat label="После: чувства" value={`${aggregates.postEmotionSubmitted || 0}/${expected}`} />
        <Stat label="Свободных" value={aggregates.customAnswersCount || 0} />
        <Stat label="На проверке" value={aggregates.manualReviewCount || 0} />
      </div>

      <div className="pulseSwitchRow">
        <button
          className={pulse.freeTextEnabled ? 'warning active' : 'ghost'}
          onClick={() => socket.emit('teacher_market_pulse_settings', { freeTextEnabled: !pulse.freeTextEnabled })}
        >
          {pulse.freeTextEnabled ? 'Свободный ввод вкл' : 'Свободный ввод выкл'}
        </button>
        <button
          className={pulse.showCustomOnDashboard ? 'warning active' : 'ghost'}
          onClick={() => socket.emit('teacher_market_pulse_settings', { showCustomOnDashboard: !pulse.showCustomOnDashboard })}
        >
          {pulse.showCustomOnDashboard ? 'Свободные на экране' : 'Только готовые варианты'}
        </button>
      </div>

      {activeStep ? (
        <div className="pulseActiveNotice">
          <strong>Открыт мини-опрос: {marketPulseStepName(activeStep)}</strong>
          <span>Ученики видят только свои варианты. Общий экран не показывает текущие выборы до закрытия мини-опроса.</span>
        </div>
      ) : activePhase ? (
        <div className="pulseActiveNotice">
          <strong>Ассоциации зафиксированы</strong>
          <span>Нажмите на закрытый блок ниже, чтобы вывести его на общий экран, или запустите мини-опрос про чувства.</span>
        </div>
      ) : null}

      <div className="pulseTeacherGrid">
        <MarketPulseDistribution
          title="До игры: ассоциации"
          items={aggregates.preAssociationDistribution}
          surveyPhase={MARKET_PULSE_PRE}
          pollStep={MARKET_PULSE_ASSOCIATION}
          canShow={Boolean(preLocked[MARKET_PULSE_ASSOCIATION])}
          active={isFocused(MARKET_PULSE_PRE, MARKET_PULSE_ASSOCIATION)}
        />
        <MarketPulseDistribution
          title="После игры: ассоциации"
          items={aggregates.postAssociationDistribution}
          surveyPhase={MARKET_PULSE_POST}
          pollStep={MARKET_PULSE_ASSOCIATION}
          canShow={Boolean(postLocked[MARKET_PULSE_ASSOCIATION])}
          active={isFocused(MARKET_PULSE_POST, MARKET_PULSE_ASSOCIATION)}
        />
        <MarketPulseDistribution
          title="До игры: чувства"
          items={aggregates.preEmotionDistribution}
          surveyPhase={MARKET_PULSE_PRE}
          pollStep={MARKET_PULSE_EMOTION}
          canShow={Boolean(preLocked[MARKET_PULSE_EMOTION])}
          active={isFocused(MARKET_PULSE_PRE, MARKET_PULSE_EMOTION)}
        />
        <MarketPulseDistribution
          title="После игры: чувства"
          items={aggregates.postEmotionDistribution}
          surveyPhase={MARKET_PULSE_POST}
          pollStep={MARKET_PULSE_EMOTION}
          canShow={Boolean(postLocked[MARKET_PULSE_EMOTION])}
          active={isFocused(MARKET_PULSE_POST, MARKET_PULSE_EMOTION)}
        />
      </div>

      <MarketPulseResponseList responses={pulse.responses || []} />
    </section>
  );
}

function MarketPulseDistribution({ title, items = [], surveyPhase, pollStep, canShow = false, active = false }) {
  const visible = items.slice(0, 6);
  function showOnDashboard() {
    if (!canShow) return;
    socket.emit('teacher_market_pulse_dashboard_focus', { surveyPhase, pollStep });
  }

  return (
    <button
      type="button"
      className={active ? 'pulseDistributionMini active' : 'pulseDistributionMini'}
      disabled={!canShow}
      onClick={showOnDashboard}
    >
      <div className="miniHeader">
        <span>{title}</span>
        <strong>{items.length ? items[0].count : '-'}</strong>
      </div>
      {visible.length ? (
        <div className="pulseMiniBars">
          {visible.map((item) => (
            <div className="pulseMiniBar" key={item.label}>
              <PulseWordLabel item={item} />
              <div>
                <i style={{ width: `${Math.max(8, (item.count / Math.max(1, visible[0].count)) * 100)}%` }} />
              </div>
              <strong>{item.count}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">Ответов пока нет.</p>
      )}
      <small className="pulseDistributionAction">
        {active ? 'На общем экране' : canShow ? 'Показать на общем экране' : 'Доступно после закрытия'}
      </small>
    </button>
  );
}

function PulseWordLabel({ item }) {
  const customCount = item.customCount || item.postCustomCount || 0;
  return (
    <span className="pulseWordLabel">
      <b>{item.label}</b>
      {customCount > 0 && (
        <em className="pulseCustomOriginBadge">
          {customCount > 1 ? `свое ${customCount}` : 'свое'}
        </em>
      )}
    </span>
  );
}

function MarketPulseResponseList({ responses = [] }) {
  if (!responses.length) {
    return <p className="muted">Сырые ответы появятся после отправки учениками.</p>;
  }

  return (
    <div className="pulseResponseList">
      {responses.slice().reverse().map((response) => (
        <article className="pulseResponseCard" key={`${response.surveyPhase}-${response.playerId}`}>
          <header>
            <div>
              <strong>{response.playerLabel}</strong>
              <span>{response.surveyPhaseLabel}</span>
            </div>
            <small>{new Date(response.submittedAtTimestamp).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</small>
          </header>
          <div className="pulseResponseAnswers">
            <div>
              <span>Ассоциации</span>
              <strong>{response.associationSelectedLabels.length ? response.associationSelectedLabels.join(', ') : '-'}</strong>
            </div>
            <div>
              <span>Чувство</span>
              <strong>{response.emotionSelectedLabel || '-'}</strong>
            </div>
          </div>
          <MarketPulseCustomReview response={response} field="association" title="Свое слово" custom={response.associationCustom} />
          <MarketPulseCustomReview response={response} field="emotion" title="Свое чувство" custom={response.emotionCustom} />
        </article>
      ))}
    </div>
  );
}

function MarketPulseCustomReview({ response, field, title, custom }) {
  const [draft, setDraft] = useState(custom?.publicText || custom?.raw || '');

  useEffect(() => {
    setDraft(custom?.publicText || custom?.raw || '');
  }, [custom?.publicText, custom?.raw]);

  if (!custom?.raw) return null;

  function sendOverride(status, publicText = draft) {
    socket.emit('teacher_market_pulse_override', {
      surveyPhase: response.surveyPhase,
      playerId: response.playerId,
      field,
      status,
      publicText
    });
  }

  function toggleDiscussion() {
    socket.emit('teacher_market_pulse_discussion', {
      surveyPhase: response.surveyPhase,
      playerId: response.playerId,
      field,
      selected: !custom.selectedForDiscussion
    });
  }

  return (
    <div className="pulseCustomReview">
      <div className="pulseCustomHeader">
        <span>{title}</span>
        <b className={`customStatus ${customStatusClass(custom.status, custom.aiUnavailable)}`}>
          {customStatusLabel(custom.status, custom.aiUnavailable)}
        </b>
      </div>
      <div className="pulseCustomText">
        <span>Сырой текст</span>
        <strong>{custom.raw}</strong>
      </div>
      <label>
        Публичная форма
        <input value={draft} maxLength={40} onChange={(event) => setDraft(event.target.value)} />
      </label>
      {custom.reason && <p className="muted">{custom.reason}</p>}
      <div className="pulseModerationActions">
        <button className="success" onClick={() => sendOverride(custom.raw === draft ? 'approved' : 'normalized')}>Показать</button>
        <button className="ghost" onClick={() => sendOverride('normalized')}>Переименовать</button>
        <button className="danger" onClick={() => sendOverride('hidden', '')}>Скрыть</button>
        <button className={custom.selectedForDiscussion ? 'warning active' : 'ghost'} onClick={toggleDiscussion}>
          {custom.selectedForDiscussion ? 'В обсуждении' : 'Обсудить'}
        </button>
      </div>
    </div>
  );
}

function BotControlPanel({ ask, bots, phase }) {
  const [pairs, setPairs] = useState(bots?.targetPairs || 10);

  useEffect(() => {
    if (bots?.targetPairs) setPairs(bots.targetPairs);
  }, [bots?.targetPairs]);

  if (!bots) return null;

  const maxPairs = bots.maxPairs || 30;
  const pairOptions = [1, 2, 3, 5, 10, 15, 20, 30]
    .filter((option) => option <= maxPairs);
  const normalizedPairs = Math.max(1, Math.min(maxPairs, Number(pairs) || 10));
  const canEditBots = phase === 'lobby';
  const hasBots = bots.botCount > 0;
  const hasMatchFill = (bots.matchFillBotCount || 0) > 0;
  const matchFillBotName = bots.matchFillBotName || 'Бот';

  return (
    <section className="panel botPanel">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Боты</p>
          <h2>Тренировка с ботами</h2>
        </div>
      </div>

      {hasMatchFill && (
        <div className="botNotice">
          <strong>{matchFillBotName} добавлен</strong>
          <p>Бот составит пару игроку и будет отвечать автоматически.</p>
        </div>
      )}

      <div className="botMetrics">
        <Stat label="Всего ботов" value={bots.botCount} />
        <Stat label="Авто-боты" value={bots.matchFillBotCount || 0} />
        <Stat label="Тестовые" value={bots.testBotCount || 0} />
        <Stat label="Ходы" value={bots.pendingActions || 0} />
      </div>

      <label>
        Пары для тренировки
        <select disabled={!canEditBots} value={normalizedPairs} onChange={(event) => setPairs(Number(event.target.value))}>
          {pairOptions.map((option) => (
            <option key={option} value={option}>{option} {option === 1 ? 'пара' : option < 5 ? 'пары' : 'пар'}</option>
          ))}
        </select>
      </label>

      <div className="actionGrid botActions">
        <button className="primary" disabled={!canEditBots} onClick={() => ask('teacher_bots_add', { pairs: normalizedPairs }, 'Добавить ботов?', 'В лобби будет до ' + normalizedPairs * 2 + ' тестовых ботов. Они начнут торговать автоматически.', 'Добавить')}>
          Добавить {normalizedPairs * 2}
        </button>
        <button className="ghost" disabled={!canEditBots || !bots.testBotCount} onClick={() => ask('teacher_bots_clear', {}, 'Убрать ботов?', 'Тестовые боты покинут лобби.', 'Убрать', true)}>
          Убрать
        </button>
        <button
          className={bots.enabled ? 'warning active' : 'ghost'}
          disabled={!hasBots}
          onClick={() => socket.emit('teacher_bots_toggle', { enabled: !bots.enabled })}
        >
          {bots.enabled ? 'Автосделки вкл' : 'Автосделки'}
        </button>
        <button
          className={bots.autoAdvance ? 'warning active' : 'ghost'}
          disabled={!hasBots}
          onClick={() => socket.emit('teacher_bots_auto_advance', { enabled: !bots.autoAdvance })}
        >
          {bots.autoAdvance ? 'Автораунды вкл' : 'Автораунды'}
        </button>
      </div>

      <div className="botLastAction">
        <span>Последний ход</span>
        <strong>{formatBotAction(bots.lastAction)}</strong>
      </div>
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function AnalyticsPanel({ history = [], settings, compact = false }) {
  const rows = buildRoundAnalytics(history);

  if (!rows.length) {
    return (
      <section className={compact ? 'analyticsPanel dashboardAnalytics' : 'panel analyticsPanel'}>
        <div className="sectionHeader">
          <div>
            <p className="eyebrow">Аналитика</p>
            <h2>Динамика появится после раунда</h2>
          </div>
        </div>
        <p className="muted">После завершения раунда здесь будут видны сделки, отказы, средняя цена и распределение выгоды.</p>
      </section>
    );
  }

  const first = rows[0];
  const last = rows[rows.length - 1];
  const dealRateDelta = last.dealRate - first.dealRate;
  const priceDelta = Number.isFinite(last.averagePrice) && Number.isFinite(first.averagePrice)
    ? last.averagePrice - first.averagePrice
    : null;

  return (
    <section className={compact ? 'analyticsPanel dashboardAnalytics' : 'panel analyticsPanel'}>
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Аналитика</p>
          <h2>Динамика по раундам</h2>
        </div>
      </div>

      <div className="analyticsStats">
        <Stat label="Раундов" value={rows.length} />
        <Stat label="Последний раунд" value={`${last.completedPairs}/${last.totalPairs}`} />
        <Stat label="Средняя цена" value={formatNumber(last.averagePrice)} />
        <Stat label="Сделки" value={formatSignedPercent(dealRateDelta)} />
        {!compact && <Stat label="Цена" value={Number.isFinite(priceDelta) ? `${priceDelta > 0 ? '+' : ''}${formatNumber(priceDelta)}` : '-'} />}
      </div>

      <div className="analyticsGrid">
        <RoundOutcomeChart rows={rows} />
        <PriceTrend rows={rows} settings={settings} />
        {!compact && <BenefitTrend rows={rows} />}
      </div>

      {!compact && <DecisionTable decisions={buildDecisionRows(history)} />}
    </section>
  );
}

function RoundOutcomeChart({ rows }) {
  return (
    <div className="analyticsBlock">
      <div className="miniHeader">
        <span>Сделки / нет сделки</span>
        <strong>{formatPercent(rows[rows.length - 1]?.dealRate)}</strong>
      </div>
      <div className="roundBars" aria-label="Доля сделок по раундам">
        {rows.map((row) => {
          const successHeight = Math.max(4, Math.round(row.dealRate * 100));
          const failHeight = Math.max(0, 100 - successHeight);
          return (
            <div className="roundColumn" key={row.roundNumber}>
              <div className="stackedRoundBar">
                <div className="roundBarFail" style={{ height: `${failHeight}%` }} />
                <div className="roundBarSuccess" style={{ height: `${successHeight}%` }} />
              </div>
              <span>R{row.roundNumber}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PriceTrend({ rows, settings }) {
  const min = settings?.sellerMin ?? 0;
  const max = settings?.buyerMax ?? 10;
  const range = Math.max(1, max - min);

  return (
    <div className="analyticsBlock">
      <div className="miniHeader">
        <span>Средняя цена</span>
        <strong>{formatNumber(rows[rows.length - 1]?.averagePrice)}</strong>
      </div>
      <div className="priceTrend">
        {rows.map((row) => {
          const price = Number.isFinite(row.averagePrice) ? row.averagePrice : row.averageOfferPrice;
          const width = Number.isFinite(price)
            ? Math.max(4, Math.min(100, ((price - min) / range) * 100))
            : 0;
          return (
            <div className="priceRow" key={row.roundNumber}>
              <span>R{row.roundNumber}</span>
              <div className="priceRail">
                <div className="priceFill" style={{ width: `${width}%` }} />
              </div>
              <strong>{formatNumber(price)}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BenefitTrend({ rows }) {
  return (
    <div className="analyticsBlock">
      <div className="miniHeader">
        <span>Средняя выгода</span>
        <strong>Buyer / Seller</strong>
      </div>
      <div className="benefitTrend">
        {rows.map((row) => {
          const buyer = Math.max(0, row.averageBuyerBenefit || 0);
          const seller = Math.max(0, row.averageSellerBenefit || 0);
          const total = Math.max(1, buyer + seller);
          return (
            <div className="benefitRound" key={row.roundNumber}>
              <span>R{row.roundNumber}</span>
              <div className="benefitSplit">
                <div className="benefitBuyerPart" style={{ width: `${(buyer / total) * 100}%` }} />
                <div className="benefitSellerPart" style={{ width: `${(seller / total) * 100}%` }} />
              </div>
              <strong>{formatNumber(buyer)} / {formatNumber(seller)}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DecisionTable({ decisions }) {
  if (!decisions.length) return null;

  return (
    <div className="tableWrap decisionTable">
      <table>
        <thead>
          <tr>
            <th>Раунд</th>
            <th>Пара</th>
            <th>Buyer</th>
            <th>Seller</th>
            <th>Цена</th>
            <th>Итог</th>
            <th>Решение</th>
          </tr>
        </thead>
        <tbody>
          {decisions.map((decision) => (
            <tr key={decision.id}>
              <td>{decision.roundNumber}</td>
              <td>{decision.pairNumber}</td>
              <td>{decision.buyerName}</td>
              <td>{decision.sellerName}</td>
              <td>{formatNumber(decision.price)}</td>
              <td>
                <span className={decision.deal ? 'decisionTag deal' : 'decisionTag noDeal'}>
                  {decision.result}
                </span>
              </td>
              <td>{decision.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PairTable({ pairs = [] }) {
  if (!pairs.length) {
    return <p className="muted">Пары появятся после старта сценария.</p>;
  }

  return (
    <div className="tableWrap pairsTable">
      <table>
        <thead>
          <tr>
            <th>Пара</th>
            <th>Buyer</th>
            <th>Seller</th>
            <th>Первый ход</th>
            <th>Цена</th>
            <th>Buyer</th>
            <th>Seller</th>
            <th>Статус</th>
          </tr>
        </thead>
        <tbody>
          {pairs.map((pair) => (
            <tr key={pair.id}>
              <td>{pair.number}</td>
              <td>{playerDisplayName(pair.buyer)}</td>
              <td>{playerDisplayName(pair.seller)}</td>
              <td>{roleLabel(pair.firstMoverRole)}</td>
              <td>{pair.deal?.price ?? pair.currentOffer?.price ?? pair.firstOffer?.price ?? '-'}</td>
              <td>{pair.deal?.buyerBenefit ?? '-'}</td>
              <td>{pair.deal?.sellerBenefit ?? '-'}</td>
              <td><StatusBadge pair={pair} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarketTable({ market }) {
  if (!market) return <p className="muted">Рынок появится после старта сценария.</p>;

  const offers = [
    ...(market.bids || []).map((offer) => ({ ...offer, label: 'Bid' })),
    ...(market.asks || []).map((offer) => ({ ...offer, label: 'Ask' }))
  ].sort((left, right) => right.price - left.price);
  const deals = market.deals || [];

  return (
    <div className="marketTeacherGrid">
      <div className="marketTeacherStats">
        <div>
          <span>Сделки</span>
          <strong>{market.completedDeals}/{market.possibleDeals}</strong>
        </div>
        <div>
          <span>Средняя цена</span>
          <strong>{market.averagePrice ?? '-'}</strong>
        </div>
        <div>
          <span>Эффективность</span>
          <strong>{formatPercent(market.marketEfficiency)}</strong>
        </div>
        <div>
          <span>Без сделки</span>
          <strong>{market.buyersWithoutDeal + market.sellersWithoutDeal}</strong>
        </div>
      </div>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Тип</th>
              <th>Игрок</th>
              <th>Цена</th>
              <th>Статус</th>
            </tr>
          </thead>
          <tbody>
            {offers.length ? offers.map((offer) => (
              <tr key={offer.id}>
                <td>{offer.label}</td>
                <td>{offer.playerName}</td>
                <td>{offer.price}</td>
                <td>Активна</td>
              </tr>
            )) : (
              <tr>
                <td colSpan="4">Активных заявок пока нет.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Buyer</th>
              <th>Seller</th>
              <th>Цена</th>
              <th>Выгода</th>
            </tr>
          </thead>
          <tbody>
            {deals.length ? deals.slice().reverse().map((deal) => (
              <tr key={deal.id}>
                <td>{deal.number}</td>
                <td>{deal.buyer?.name || '-'}</td>
                <td>{deal.seller?.name || '-'}</td>
                <td>{deal.price}</td>
                <td>{deal.buyerBenefit}/{deal.sellerBenefit}</td>
              </tr>
            )) : (
              <tr>
                <td colSpan="5">Сделок пока нет.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatusBadge({ pair }) {
  const label = {
    waiting_offer: 'Ждут цену',
    offer_pending: 'Есть предложение',
    deal: 'Сделка',
    no_deal: 'Нет сделки'
  }[pair.status] || pair.status;

  return <span className={`statusBadge ${pair.status}`}>{label}</span>;
}

function PlayerRoster({ players = [] }) {
  if (!players.length) return <p className="muted">Ученики еще не подключились.</p>;

  return (
    <div className="rosterGrid">
      {players.map((player) => (
        <div
          key={player.id}
          className={[
            'rosterItem',
            player.connected ? '' : 'disconnected',
            player.role,
            player.isBot ? 'bot' : ''
          ].filter(Boolean).join(' ')}
        >
          <strong>{playerDisplayName(player)}</strong>
          <span>
            {!player.connected ? 'Нет связи · ' : player.isBot && player.role ? 'Бот · ' : ''}
            {player.isBot && !player.role ? 'Бот' : roleLabel(player.role)}
            {player.marketValue != null ? ` · ${player.marketValue}` : ''}
            {player.botRemovalPending ? ' · уйдет после раунда' : ''}
          </span>
        </div>
      ))}
    </div>
  );
}

function DashboardKpi({ label, value, note }) {
  return (
    <div className="dashboardKpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

function DashboardResults({ state }) {
  const analytics = buildSessionAnalytics(state.history, state.players);
  const leader = analytics.leader;

  return (
    <main className="dashboardScreen dashboardResultsScreen">
      <section className="dashboardSummary richDashboard">
        <header className="dashboardHero">
          <div>
            <p className="eyebrow gameTitle">{state.scenario?.shortTitle || 'Buy & Sell'}</p>
            <h1>Итоги сессии</h1>
            <p className="dashboardSubline">
              {analytics.rounds.length} раундов · {analytics.players.length} игроков · {analytics.completedDeals}/{analytics.totalPairs} сделок
            </p>
          </div>
          <div className="winnerPanel">
            <span>Общий победитель</span>
            <strong>{leader?.name || '-'}</strong>
            <small>{formatNumber(leader?.totalProfit)} прибыли</small>
          </div>
        </header>

        <section className="dashboardKpiGrid">
          <DashboardKpi label="Объём торгов" value={formatCompactNumber(analytics.tradingVolume)} note="сумма цен сделок" />
          <DashboardKpi label="Реализовано выгоды" value={formatPercent(analytics.marketEfficiency)} note={`${formatNumber(analytics.realizedSurplus)}/${formatNumber(analytics.possibleSurplus)}`} />
          <DashboardKpi label="Доля сделок" value={formatPercent(analytics.dealRate)} note={`${analytics.completedDeals} из ${analytics.totalPairs}`} />
          <DashboardKpi label="Средняя прибыль" value={formatNumber(analytics.averageProfit)} note={`медиана ${formatNumber(analytics.medianProfit)}`} />
          <DashboardKpi label="Разрыв лидера" value={formatNumber(analytics.leaderGap)} note="1 место против последнего" />
        </section>

        <section className="dashboardPrimaryGrid">
          <ProfitLeaderboard players={analytics.players} />
          <ProfitDistribution players={analytics.players} />
        </section>

        <CapitalChart players={analytics.players} rounds={analytics.rounds} />

        <section className="dashboardSecondaryGrid">
          <DealHighlights highlights={analytics.highlights} />
          <MarketHealth analytics={analytics} />
        </section>

        <RoundWinners rounds={analytics.rounds} />

        <section className="dashboardBlock">
          <div className="sectionHeader">
            <div>
              <p className="eyebrow">Рынок по раундам</p>
              <h2>Сделки и средняя цена</h2>
            </div>
          </div>
          <AnalyticsPanel history={state.history} settings={state.settings} compact />
        </section>

        <section className="dashboardBlock">
          <div className="sectionHeader">
            <div>
              <p className="eyebrow">Последний раунд</p>
              <h2>{state.scenario?.market ? 'Рынок и статусы' : 'Пары и статусы'}</h2>
            </div>
          </div>
          {state.scenario?.market ? <MarketTable market={state.market} /> : <PairTable pairs={state.pairs} />}
        </section>
      </section>
    </main>
  );
}

function ProfitLeaderboard({ players }) {
  const topPlayers = players.slice(0, 8);
  const maxProfit = Math.max(1, ...topPlayers.map((player) => player.totalProfit));

  return (
    <section className="dashboardBlock leaderboardBlock">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Рейтинг</p>
          <h2>Топ игроков по прибыли</h2>
        </div>
      </div>
      <div className="leaderboardRows">
        {topPlayers.map((player, index) => (
          <div className="leaderboardRow" key={player.id}>
            <span className="rankBadge">{index + 1}</span>
            <div className="leaderboardPlayer">
              <strong>{player.name}</strong>
              <span>{player.deals} сделок · Buyer {formatNumber(player.buyerProfit)} · Seller {formatNumber(player.sellerProfit)}</span>
              <div className="leaderboardRail">
                <div className="leaderboardFill" style={{ width: `${Math.max(4, (player.totalProfit / maxProfit) * 100)}%` }} />
              </div>
            </div>
            <strong className="profitValue">{formatNumber(player.totalProfit)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProfitDistribution({ players }) {
  const maxProfit = Math.max(1, ...players.map((player) => player.totalProfit));

  return (
    <section className="dashboardBlock distributionBlock">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Распределение</p>
          <h2>Прибыль всех игроков</h2>
        </div>
      </div>
      <div className="distributionRows">
        {players.map((player) => (
          <div className="distributionRow" key={player.id}>
            <span>{player.name}</span>
            <div className="distributionRail">
              <div className="distributionFill" style={{ width: `${Math.max(3, (player.totalProfit / maxProfit) * 100)}%` }} />
            </div>
            <strong>{formatNumber(player.totalProfit)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function CapitalChart({ players, rounds }) {
  const chartPlayers = players.slice(0, 5);
  const maxProfit = Math.max(1, ...chartPlayers.flatMap((player) => player.cumulativeByRound.map((point) => point.cumulative)));
  const colors = ['#38bdf8', '#f59e0b', '#22c55e', '#f87171', '#a78bfa'];

  function pointsFor(player) {
    const points = player.cumulativeByRound.length ? player.cumulativeByRound : [{ roundNumber: 1, cumulative: 0 }];
    return points.map((point, index) => {
      const x = points.length > 1 ? 8 + (index / (points.length - 1)) * 84 : 50;
      const y = 92 - (point.cumulative / maxProfit) * 76;
      return `${x},${y}`;
    }).join(' ');
  }

  return (
    <section className="dashboardBlock capitalBlock">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Динамика капитала</p>
          <h2>Накопленная прибыль лидеров</h2>
        </div>
        <strong className="chartMax">max {formatNumber(maxProfit)}</strong>
      </div>
      <div className="capitalChartWrap">
        <svg className="capitalChart" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Динамика капитала игроков по раундам">
          {[16, 35, 54, 73, 92].map((y) => <line key={y} x1="8" x2="96" y1={y} y2={y} className="chartGridLine" />)}
          {rounds.map((round, index) => {
            const x = rounds.length > 1 ? 8 + (index / (rounds.length - 1)) * 84 : 50;
            return <line key={round.roundNumber} x1={x} x2={x} y1="12" y2="94" className="chartRoundLine" />;
          })}
          {chartPlayers.map((player, index) => (
            <polyline
              key={player.id}
              points={pointsFor(player)}
              fill="none"
              stroke={colors[index % colors.length]}
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <div className="chartLegend">
          {chartPlayers.map((player, index) => (
            <span key={player.id}>
              <i style={{ background: colors[index % colors.length] }} />
              {player.name}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function DealHighlights({ highlights }) {
  return (
    <section className="dashboardBlock dealHighlights">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Сделки</p>
          <h2>Лучшие и самые спорные</h2>
        </div>
      </div>
      <div className="highlightGrid">
        <DealHighlight title="Выгодная покупка" deal={highlights.bestBuyer} value={highlights.bestBuyer?.buyerBenefit} person={highlights.bestBuyer?.buyer?.name} />
        <DealHighlight title="Выгодная продажа" deal={highlights.bestSeller} value={highlights.bestSeller?.sellerBenefit} person={highlights.bestSeller?.seller?.name} />
        <DealHighlight title="Самая равная" deal={highlights.mostEqual} value={highlights.mostEqual ? `${highlights.mostEqual.buyerBenefit}/${highlights.mostEqual.sellerBenefit}` : null} />
        <DealHighlight title="Самый перекос" deal={highlights.mostUnequal} value={highlights.mostUnequal?.gap} />
      </div>
    </section>
  );
}

function DealHighlight({ title, deal, value, person }) {
  const displayValue = typeof value === 'string' ? value : formatNumber(value);

  return (
    <div className="dealHighlight">
      <span>{title}</span>
      <strong>{displayValue}</strong>
      <small>
        {deal
          ? `${person ? `${person} · ` : ''}R${deal.roundNumber}, пара ${deal.pairNumber}, цена ${formatNumber(deal.price)}`
          : 'Нет данных'}
      </small>
    </div>
  );
}

function MarketHealth({ analytics }) {
  const roleTotal = Math.max(1, analytics.buyerProfit + analytics.sellerProfit);
  const buyerWidth = (analytics.buyerProfit / roleTotal) * 100;

  return (
    <section className="dashboardBlock marketHealth">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Качество рынка</p>
          <h2>Ликвидность и баланс ролей</h2>
        </div>
      </div>
      <div className="roleSplitBar">
        <div className="benefitBuyerPart" style={{ width: `${buyerWidth}%` }} />
        <div className="benefitSellerPart" style={{ width: `${100 - buyerWidth}%` }} />
      </div>
      <div className="marketMetricList">
        <div><span>Buyer прибыль</span><strong>{formatNumber(analytics.buyerProfit)}</strong></div>
        <div><span>Seller прибыль</span><strong>{formatNumber(analytics.sellerProfit)}</strong></div>
        <div><span>Отказы</span><strong>{analytics.rejectedDeals}</strong></div>
        <div><span>Сделок на игрока</span><strong>{formatNumber(analytics.averageDealsPerPlayer)}</strong></div>
      </div>
    </section>
  );
}

function RoundWinners({ rounds }) {
  return (
    <section className="dashboardBlock roundWinnersBlock">
      <div className="sectionHeader">
        <div>
          <p className="eyebrow">Раунды</p>
          <h2>Победители и объём</h2>
        </div>
      </div>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Раунд</th>
              <th>Победитель</th>
              <th>Прибыль</th>
              <th>Сделки</th>
              <th>Объём</th>
              <th>Эффективность</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((round) => (
              <tr key={round.roundNumber}>
                <td>R{round.roundNumber}</td>
                <td>{round.winner?.player?.name || '-'}</td>
                <td>{formatNumber(round.winner?.profit)}</td>
                <td>{round.completedDeals}/{round.totalPairs}</td>
                <td>{formatNumber(round.tradingVolume)}</td>
                <td>{formatPercent(round.possibleSurplus > 0 ? round.realizedSurplus / round.possibleSurplus : 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MarketPulseDashboard({ pulse }) {
  const aggregates = pulse?.aggregates || {};
  const activePhase = pulse?.activePhase;
  const activeStep = pulse?.activeStep;
  const dashboardFocus = pulse?.dashboardFocus || null;
  const expected = aggregates.expectedCount || 0;
  const focusedItems = dashboardFocus
    ? marketPulseDistributionFor(aggregates, dashboardFocus.surveyPhase, dashboardFocus.pollStep)
    : [];
  const focusedSubmitted = dashboardFocus
    ? marketPulseSubmittedFor(aggregates, dashboardFocus.surveyPhase, dashboardFocus.pollStep)
    : 0;
  const activeSubmitted = activePhase && activeStep
    ? marketPulseSubmittedFor(aggregates, activePhase, activeStep)
    : 0;
  const submitted = dashboardFocus ? focusedSubmitted : activeSubmitted;
  const title = dashboardFocus
    ? marketPulseDisplayTitle(dashboardFocus.surveyPhase, dashboardFocus.pollStep)
    : activeStep
      ? 'Идет мини-опрос'
      : 'Опрос не выбран';

  return (
    <main className="dashboardScreen pulseDashboardScreen">
      <section className="pulseDashboard">
        <header className="pulseDashboardHeader">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>{title}</h1>
          </div>
          <div className="dashboardMetric">
            <span>Ответы</span>
            <strong>{submitted}/{expected}</strong>
          </div>
        </header>

        {dashboardFocus ? (
          <div className="pulseCompareGrid single">
            <PulseBigDistribution
              title={marketPulseDisplayTitle(dashboardFocus.surveyPhase, dashboardFocus.pollStep)}
              items={focusedItems}
              accent
            />
          </div>
        ) : (
          <section className="pulseDashboardWaiting">
            <p className="eyebrow">{activeStep ? marketPulseDisplayTitle(activePhase, activeStep) : 'Витрина'}</p>
            <h2>{activeStep ? 'Голоса собираются без показа вариантов' : 'Ведущий выберет блок во вкладке «Опросы»'}</h2>
            <p>
              {activeStep
                ? 'Игроки видят только свой выбор. Результаты появятся здесь после закрытия мини-опроса и выбора блока ведущим.'
                : 'Откройте Teacher, вкладку «Опросы», и нажмите на закрытый блок: до игры ассоциации, до игры чувства, после игры ассоциации или после игры чувства.'}
            </p>
          </section>
        )}
      </section>
    </main>
  );
}

function ProductPulseDashboard({ pulse }) {
  const aggregates = pulse?.aggregates || {};
  const selectedProduct = productPulseSelectedProduct(pulse);
  const expected = aggregates.expectedCount || 0;
  const submitted = productPulseSubmittedCount(pulse);
  const isVoteView = pulse?.dashboardView === PRODUCT_DASHBOARD_VOTE;
  const isPriceView = pulse?.dashboardView === PRODUCT_DASHBOARD_PRICE;
  const title = isPriceView
    ? 'Как рынок изменил цену?'
    : isVoteView
      ? `Продукт занятия: ${selectedProduct.label}`
      : pulse?.activeStep
        ? productPulseStepTitle(pulse.activeStep)
        : 'Продукт занятия';

  return (
    <main className="dashboardScreen pulseDashboardScreen">
      <section className="pulseDashboard productDashboard">
        <header className="pulseDashboardHeader">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>{title}</h1>
          </div>
          <div className="dashboardMetric">
            <span>Ответы</span>
            <strong>{submitted}/{expected}</strong>
          </div>
        </header>

        {isVoteView ? (
          <div className="productDashboardGrid">
            <section className="pulseBigDistribution accent">
              <h2>Голоса класса</h2>
              <div className="pulseBigBars">
                {(aggregates.productVoteDistribution || []).slice(0, 7).map((item) => (
                  <div className="pulseBigBar" key={item.id}>
                    <ProductLabel product={item} />
                    <div>
                      <i style={{ width: `${Math.max(10, (item.count / Math.max(1, aggregates.productVoteDistribution?.[0]?.count || 0)) * 100)}%` }} />
                    </div>
                    <strong>{item.count}</strong>
                  </div>
                ))}
              </div>
            </section>
            <section className="productWinnerPanel">
              <p className="eyebrow">Сегодня торгуем</p>
              <ProductImage product={selectedProduct} className="productWinnerImage" />
              <strong>{selectedProduct.label}</strong>
              <span>Выбранный товар будет использоваться в вопросах цены и обсуждении сделок.</span>
            </section>
          </div>
        ) : isPriceView ? (
          <div className="productDashboardGrid prices">
            <section className="productPriceBigPanel">
              <p className="eyebrow">Стартовые ожидания класса</p>
              <ProductImage product={selectedProduct} className="productPriceHeroImage" />
              <h2>{selectedProduct.label}</h2>
              <div className="productPriceMetricGrid">
                <div>
                  <span>Продавцы хотели продавать</span>
                  <strong>{productStatLine(aggregates.sellerPriceStats)}</strong>
                </div>
                <div>
                  <span>Покупатели хотели покупать</span>
                  <strong>{productStatLine(aggregates.buyerPriceStats)}</strong>
                </div>
                <div>
                  <span>Разрыв ожиданий</span>
                  <strong>{formatNumber(aggregates.initialBuyerSellerGap)}</strong>
                </div>
              </div>
            </section>
            <section className="productPriceBigPanel market">
              <p className="eyebrow">После рынка</p>
              <h2>Фактические цены</h2>
              <div className="productPriceMetricGrid">
                <div>
                  <span>Цена сделок</span>
                  <strong>{productStatLine(aggregates.dealPriceStats)}</strong>
                </div>
                <div>
                  <span>Диапазон сделок</span>
                  <strong>
                    {aggregates.dealPriceStats?.count
                      ? `${aggregates.dealPriceStats.min}-${aggregates.dealPriceStats.max}`
                      : '-'}
                  </strong>
                </div>
                <div>
                  <span>Сделок</span>
                  <strong>{aggregates.dealPriceStats?.count || 0}</strong>
                </div>
              </div>
            </section>
          </div>
        ) : (
          <section className="pulseDashboardWaiting">
            <p className="eyebrow">{pulse?.activeStep ? productPulseStepTitle(pulse.activeStep) : 'Витрина'}</p>
            <h2>{pulse?.activeStep ? 'Ответы собираются без показа вариантов' : 'Ведущий выберет экран продукта во вкладке «Опросы»'}</h2>
            <p>
              {pulse?.activeStep
                ? 'Результаты появятся здесь после закрытия шага и выбора блока ведущим.'
                : 'Можно показать выбор товара или финальное сравнение цен после двух стартовых вопросов.'}
            </p>
          </section>
        )}
      </section>
    </main>
  );
}

function PulseBigDistribution({ title, items = [], accent = false }) {
  const visible = items.slice(0, 8);
  const max = Math.max(1, visible[0]?.count || 0);

  return (
    <section className={accent ? 'pulseBigDistribution accent' : 'pulseBigDistribution'}>
      <h2>{title}</h2>
      {visible.length ? (
        <div className="pulseBigBars">
          {visible.map((item) => (
            <div className="pulseBigBar" key={item.label}>
              <PulseWordLabel item={item} />
              <div>
                <i style={{ width: `${Math.max(10, (item.count / max) * 100)}%` }} />
              </div>
              <strong>{item.count}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="dashboardLead">Ответы появятся здесь без имен игроков.</p>
      )}
    </section>
  );
}

function PulseDeltaPanel({ items = [] }) {
  const visible = items.slice(0, 5);
  return (
    <section className="pulseDeltaPanel">
      <p className="eyebrow">Выросло после игры</p>
      {visible.length ? (
        <div className="pulseDeltaList">
          {visible.map((item) => (
            <div key={item.label}>
              <strong>
                {item.label}
                {item.customCount > 0 && <em className="pulseCustomOriginBadge">{item.customCount > 1 ? `свое ${item.customCount}` : 'свое'}</em>}
              </strong>
              <span>+{item.delta}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="dashboardLead">Сравнение появится после финального опроса.</p>
      )}
    </section>
  );
}

function DashboardApp({ state }) {
  useEffect(() => {
    const join=()=>socket.emit('join_dashboard');
    socket.on('connect',join);socket.connect();
    return ()=>{socket.off('connect',join);socket.disconnect();};
  }, []);

  const isMarketScenario = Boolean(state?.scenario?.market);

  if (state?.dashboardView === 'wifi') {
    return (
      <main className="dashboardScreen">
        <section className="dashboardJoin">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>Подключение к Wi-Fi</h1>
          </div>
          <div className="dashboardQrCard">
            <img src="/media/qr_wifi.jpeg" alt="QR-код Wi-Fi" />
          </div>
        </section>
      </main>
    );
  }

  const lobbyPairCount = state
    ? state.phase === 'lobby'
      ? Math.floor(state.playerCount / 2)
      : state.progress?.totalPairs ?? Math.floor(state.playerCount / 2)
    : '-';

  if (
    state?.dashboardView === 'summary'
    && (state.productPulse?.activeStep || (state.productPulse?.dashboardView && !state.marketPulse?.activeStep))
    && ['lobby', 'result', 'game_over'].includes(state.phase)
  ) {
    return <ProductPulseDashboard pulse={state.productPulse} />;
  }

  if (state?.dashboardView === 'summary' && (state.marketPulse?.activeStep || state.marketPulse?.dashboardFocus) && ['lobby', 'result', 'game_over'].includes(state.phase)) {
    return <MarketPulseDashboard pulse={state.marketPulse} />;
  }

  if (!state || state.dashboardView === 'join' || state.phase === 'lobby') {
    return (
      <main className="dashboardScreen">
        <section className="dashboardJoin">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>Ожидаем старт</h1>
            <p className="dashboardLead">Подтвердите профиль на планшете, чтобы войти в игру.</p>
          </div>
          <div className="dashboardLobbyStats">
            <div>
              <span>Игроки</span>
              <strong>{state?.playerCount ?? '-'}</strong>
            </div>
            <div>
              <span>Подключены</span>
              <strong>{state?.connectedCount ?? '-'}</strong>
            </div>
            <div>
              <span>{isMarketScenario ? 'Сделки' : 'Пары'}</span>
              <strong>{lobbyPairCount}</strong>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if ((state.history || []).length > 0) {
    return <DashboardResults state={state} />;
  }

  return (
    <main className="dashboardScreen">
      <section className="dashboardSummary">
        <div className="dashboardTopline">
          <div>
            <p className="eyebrow gameTitle">{state.scenario?.shortTitle || 'Buy & Sell'}</p>
            <h1>{isMarketScenario ? 'Digital Market' : 'Buyer and Seller'}</h1>
          </div>
          <div className="dashboardMetric">
            <span>Сделки</span>
            <strong>{state.progress.completedPairs}/{state.progress.totalPairs}</strong>
          </div>
          <div className="dashboardMetric">
            <span>Средняя цена</span>
            <strong>{state.progress.averagePrice ?? '-'}</strong>
          </div>
        </div>
        <AnalyticsPanel history={state.history} settings={state.settings} compact />
        {isMarketScenario ? <MarketTable market={state.market} /> : <PairTable pairs={state.pairs} />}
      </section>
    </main>
  );
}

function LoadingScreen() {
  return (
    <Shell>
      <section className="panel narrow centeredPanel">
        <p className="eyebrow gameTitle">Buy & Sell</p>
        <h1>Загрузка</h1>
      </section>
    </Shell>
  );
}

function Shell({ children, className = '' }) {
  return <main className={['shell', className].filter(Boolean).join(' ')}>{children}</main>;
}

createRoot(document.getElementById('root')).render(<App />);
