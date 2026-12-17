import { responseSettings, teacherModel } from './openAiModels.js';

const IMPOSSIBLE_REASONS = new Set([
  'impossible',
  'below_seller_minimum',
  'above_buyer_maximum',
  'impossible_timeout'
]);

const INSIGHT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'headline',
    'severity',
    'observations',
    'teacherActions',
    'discussionQuestions',
    'doNotReveal'
  ],
  properties: {
    headline: { type: 'string', maxLength: 110 },
    severity: { type: 'string', enum: ['good', 'watch', 'critical'] },
    observations: {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: { type: 'string', maxLength: 150 }
    },
    teacherActions: {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: { type: 'string', maxLength: 150 }
    },
    discussionQuestions: {
      type: 'array',
      minItems: 1,
      maxItems: 1,
      items: { type: 'string', maxLength: 140 }
    },
    doNotReveal: {
      type: 'array',
      minItems: 1,
      maxItems: 1,
      items: { type: 'string', maxLength: 150 }
    }
  }
};

const INSIGHT_LIMITS = {
  headlineLength: 110,
  observations: 2,
  teacherActions: 2,
  discussionQuestions: 1,
  doNotReveal: 1
};

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function roundNumber(value, digits = 1) {
  const number = numberOrNull(value);
  if (number == null) return null;
  const multiplier = 10 ** digits;
  return Math.round(number * multiplier) / multiplier;
}

function median(values = []) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function offerPrice(pair = {}) {
  return pair.firstOffer?.price ?? pair.deal?.price ?? pair.currentOffer?.price ?? null;
}

function createPlayerMetric(player = {}) {
  return {
    id: player.id || player.name || 'unknown-player',
    name: player.name || 'Игрок',
    isBot: Boolean(player.isBot),
    totalProfit: 0,
    buyerProfit: 0,
    sellerProfit: 0,
    deals: 0,
    roundWins: 0,
    roundProfits: {}
  };
}

function compactDeal(deal) {
  if (!deal) return null;
  return {
    roundNumber: deal.roundNumber,
    pairNumber: deal.pairNumber,
    price: deal.price,
    buyerName: deal.buyer?.name || null,
    sellerName: deal.seller?.name || null,
    buyerBenefit: deal.buyerBenefit,
    sellerBenefit: deal.sellerBenefit,
    totalProfit: deal.totalProfit,
    gap: deal.gap
  };
}

function normalizeInsightPayload(payload, extra = {}) {
  const fallback = buildEmptyInsight();
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    ...extra,
    headline: String(payload?.headline || fallback.headline).slice(0, INSIGHT_LIMITS.headlineLength),
    severity: ['good', 'watch', 'critical'].includes(payload?.severity) ? payload.severity : fallback.severity,
    observations: normalizeStringList(payload?.observations, fallback.observations, INSIGHT_LIMITS.observations),
    teacherActions: normalizeStringList(payload?.teacherActions, fallback.teacherActions, INSIGHT_LIMITS.teacherActions),
    discussionQuestions: normalizeStringList(
      payload?.discussionQuestions,
      fallback.discussionQuestions,
      INSIGHT_LIMITS.discussionQuestions
    ),
    doNotReveal: normalizeStringList(payload?.doNotReveal, fallback.doNotReveal, INSIGHT_LIMITS.doNotReveal)
  };
}

function normalizeStringList(value, fallback, limit) {
  const source = Array.isArray(value) && value.length ? value : fallback;
  return source
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function highlightBy(deals, selector, order = 'desc') {
  return [...deals].sort((a, b) => (
    order === 'asc' ? selector(a) - selector(b) : selector(b) - selector(a)
  ))[0] || null;
}

function compactStringList(value, limit = 4) {
  return (Array.isArray(value) ? value : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function normalizeAiBriefConfig(config) {
  if (!config || typeof config !== 'object') return null;
  const normalized = {
    insights: compactStringList(config.insights, 4),
    teacherActions: compactStringList(config.teacherActions, 3),
    discussionQuestions: compactStringList(config.discussionQuestions, 2),
    doNotReveal: compactStringList(config.doNotReveal, 2)
  };

  return Object.values(normalized).some((items) => items.length) ? normalized : null;
}

export function buildInsightSnapshot(state = {}) {
  const playerMap = new Map();
  const rounds = [];
  const deals = [];
  let tradingVolume = 0;
  let realizedSurplus = 0;
  let possibleSurplus = 0;
  let totalPairs = 0;
  let completedDeals = 0;
  let rejectedDeals = 0;
  let possibleButRejected = 0;
  let impossibleOffers = 0;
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

  for (const player of state.players || []) {
    getPlayer(player);
  }

  for (const round of state.history || []) {
    const roundNumberValue = round.roundNumber;
    const roundPairs = round.pairs || [];
    const roundProfits = new Map();
    let roundVolume = 0;
    let roundCompletedDeals = 0;
    let roundPossibleSurplus = 0;
    let roundRealizedSurplus = 0;
    let roundRejectedDeals = 0;
    let roundImpossibleOffers = 0;
    let roundPossibleButRejected = 0;

    for (const pair of roundPairs) {
      const buyer = getPlayer(pair.buyer);
      const seller = getPlayer(pair.seller);
      const pairSurplus = Math.max(0, Number(pair.totalSurplus ?? pair.deal?.totalSurplus ?? 0));
      const pairOfferPrice = offerPrice(pair);

      totalPairs += 1;
      possibleSurplus += pairSurplus;
      roundPossibleSurplus += pairSurplus;

      if (!pair.deal) {
        if (pair.noDealReason === 'rejected') {
          rejectedDeals += 1;
          roundRejectedDeals += 1;
        }
        if (pair.noDealReason === 'possible_but_rejected') {
          possibleButRejected += 1;
          roundPossibleButRejected += 1;
        }
        if (IMPOSSIBLE_REASONS.has(pair.noDealReason)) {
          impossibleOffers += 1;
          roundImpossibleOffers += 1;
        }
        if (!Number.isFinite(pairOfferPrice)) noOfferPairs += 1;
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
      buyer.roundProfits[roundNumberValue] = (buyer.roundProfits[roundNumberValue] || 0) + buyerBenefit;

      seller.totalProfit += sellerBenefit;
      seller.sellerProfit += sellerBenefit;
      seller.deals += 1;
      seller.roundProfits[roundNumberValue] = (seller.roundProfits[roundNumberValue] || 0) + sellerBenefit;

      roundProfits.set(buyer.id, (roundProfits.get(buyer.id) || 0) + buyerBenefit);
      roundProfits.set(seller.id, (roundProfits.get(seller.id) || 0) + sellerBenefit);

      deals.push({
        roundNumber: roundNumberValue,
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

    if (!roundPairs.length) {
      totalPairs += Number(round.totalPairs || 0);
      completedDeals += Number(round.completedPairs || 0);
      possibleButRejected += Number(round.possibleButRejected || 0);
      impossibleOffers += Number(round.impossibleOffers || 0);
      roundCompletedDeals = Number(round.completedPairs || 0);
      roundPossibleButRejected = Number(round.possibleButRejected || 0);
      roundImpossibleOffers = Number(round.impossibleOffers || 0);
    }

    const winner = [...roundProfits.entries()]
      .map(([playerId, profit]) => ({ player: playerMap.get(playerId), profit }))
      .filter((entry) => entry.player)
      .sort((a, b) => b.profit - a.profit || a.player.name.localeCompare(b.player.name, 'ru'))[0] || null;
    if (winner?.player) winner.player.roundWins += 1;

    const roundTotalPairs = roundPairs.length || round.totalPairs || 0;
    rounds.push({
      roundNumber: roundNumberValue,
      totalPairs: roundTotalPairs,
      completedDeals: roundCompletedDeals,
      dealRate: roundTotalPairs > 0 ? roundCompletedDeals / roundTotalPairs : 0,
      tradingVolume: roundVolume,
      possibleSurplus: roundPossibleSurplus,
      realizedSurplus: roundRealizedSurplus,
      marketEfficiency: roundPossibleSurplus > 0 ? roundRealizedSurplus / roundPossibleSurplus : 0,
      averagePrice: numberOrNull(round.averagePrice),
      averageBuyerBenefit: numberOrNull(round.averageBuyerBenefit),
      averageSellerBenefit: numberOrNull(round.averageSellerBenefit),
      rejectedDeals: roundRejectedDeals,
      possibleButRejected: roundPossibleButRejected,
      impossibleOffers: roundImpossibleOffers,
      winner: winner
        ? { name: winner.player.name, profit: winner.profit, isBot: winner.player.isBot }
        : null
    });
  }

  const players = [...playerMap.values()]
    .map((player) => {
      let cumulative = 0;
      const cumulativeByRound = rounds.map((round) => {
        const profit = player.roundProfits[round.roundNumber] || 0;
        cumulative += profit;
        return { roundNumber: round.roundNumber, profit, cumulative };
      });
      return { ...player, cumulativeByRound };
    })
    .sort((a, b) => b.totalProfit - a.totalProfit || b.deals - a.deals || a.name.localeCompare(b.name, 'ru'));

  const profits = players.map((player) => player.totalProfit);
  const leader = players[0] || null;
  const lastPlayer = players[players.length - 1] || null;
  const roleTotal = buyerProfit + sellerProfit;

  return {
    session: {
      scenarioTitle: state.scenario?.title || state.shortTitle || 'Buy & Sell',
      scenarioShortTitle: state.scenario?.shortTitle || state.shortTitle || 'Buy & Sell',
      openData: state.scenario?.openData !== false,
      scoring: state.scenario?.scoring || null,
      phase: state.phase,
      roundNumber: state.roundNumber || 0,
      settings: state.settings || {},
      playersTotal: players.length,
      botsTotal: players.filter((player) => player.isBot).length,
      roundsPlayed: rounds.length,
      aiBrief: normalizeAiBriefConfig(state.aiBrief || state.scenario?.aiBrief)
    },
    summary: {
      roundsPlayed: rounds.length,
      playersTotal: players.length,
      botsTotal: players.filter((player) => player.isBot).length,
      totalPairs,
      completedDeals,
      dealRate: totalPairs > 0 ? roundNumber(completedDeals / totalPairs, 3) : 0,
      tradingVolume: roundNumber(tradingVolume),
      possibleSurplus: roundNumber(possibleSurplus),
      realizedSurplus: roundNumber(realizedSurplus),
      marketEfficiency: possibleSurplus > 0 ? roundNumber(realizedSurplus / possibleSurplus, 3) : 0,
      averageProfit: players.length ? roundNumber(realizedSurplus / players.length) : null,
      medianProfit: roundNumber(median(profits)),
      leaderGap: leader && lastPlayer ? roundNumber(leader.totalProfit - lastPlayer.totalProfit) : null,
      averageDealsPerPlayer: players.length ? roundNumber(completedDeals * 2 / players.length) : 0,
      buyerProfit: roundNumber(buyerProfit),
      sellerProfit: roundNumber(sellerProfit),
      buyerProfitShare: roleTotal > 0 ? roundNumber(buyerProfit / roleTotal, 3) : 0,
      sellerProfitShare: roleTotal > 0 ? roundNumber(sellerProfit / roleTotal, 3) : 0,
      rejectedDeals,
      possibleButRejected,
      impossibleOffers,
      noOfferPairs
    },
    players: players.slice(0, 20).map((player) => ({
      name: player.name,
      isBot: player.isBot,
      totalProfit: roundNumber(player.totalProfit),
      buyerProfit: roundNumber(player.buyerProfit),
      sellerProfit: roundNumber(player.sellerProfit),
      deals: player.deals,
      roundWins: player.roundWins,
      cumulativeByRound: player.cumulativeByRound
    })),
    rounds,
    highlights: {
      bestBuyer: compactDeal(highlightBy(deals, (deal) => deal.buyerBenefit)),
      bestSeller: compactDeal(highlightBy(deals, (deal) => deal.sellerBenefit)),
      mostEqual: compactDeal(highlightBy(deals, (deal) => deal.gap, 'asc')),
      mostUnequal: compactDeal(highlightBy(deals, (deal) => deal.gap))
    }
  };
}

function buildEmptyInsight() {
  return {
    headline: 'Данных пока недостаточно для анализа.',
    severity: 'watch',
    observations: [
      'Завершите хотя бы один раунд, чтобы появились сделки, отказы и прибыль игроков.',
      'AI-бриф использует только историю завершенных раундов, поэтому активный раунд не раскрывается заранее.'
    ],
    teacherActions: [
      'Запустите раунд с игроками или ботами.',
      'После последнего раунда дождитесь автоматического брифа.'
    ],
    discussionQuestions: [
      'Какая цена кажется честной для обеих сторон?',
      'Когда выгоднее отказаться от сделки?'
    ],
    doNotReveal: [
      'Не показывайте приватные ограничения игроков до завершения обсуждения.'
    ]
  };
}

export function buildLocalInsights(snapshot) {
  const summary = snapshot.summary || {};
  const rounds = snapshot.rounds || [];
  const players = snapshot.players || [];
  const leader = players[0] || null;
  const aiBrief = snapshot.session?.aiBrief || {};

  if (!summary.roundsPlayed) {
    return normalizeInsightPayload(buildEmptyInsight(), {
      source: 'local',
      status: 'no_data',
      metrics: summary
    });
  }

  const dealRatePercent = Math.round((summary.dealRate || 0) * 100);
  const efficiencyPercent = Math.round((summary.marketEfficiency || 0) * 100);
  const buyerSharePercent = Math.round((summary.buyerProfitShare || 0) * 100);
  const sellerSharePercent = Math.round((summary.sellerProfitShare || 0) * 100);
  const lastRound = rounds[rounds.length - 1] || null;
  const firstRound = rounds[0] || null;
  const dealRateDelta = lastRound && firstRound ? Math.round((lastRound.dealRate - firstRound.dealRate) * 100) : 0;
  const severity = summary.dealRate < 0.5 || summary.marketEfficiency < 0.45 ? 'critical'
    : summary.possibleButRejected + summary.impossibleOffers > Math.max(1, summary.completedDeals * 0.35) ? 'watch'
      : 'good';
  const roleSkew = Math.abs((summary.buyerProfitShare || 0.5) - 0.5);
  const scenarioObservation = aiBrief.insights?.[0]
    ? `Фокус сценария: ${aiBrief.insights[0]}`
    : null;

  const observations = [
    `Сделки закрылись в ${dealRatePercent}% пар, реализованная выгода рынка — ${efficiencyPercent}%.`,
    scenarioObservation || (leader && snapshot.session?.scoring !== 'no_ranking'
      ? `Лидер: ${leader.name}, прибыль ${leader.totalProfit}, сделок ${leader.deals}.`
      : `Прибыль ролей: Buyer ${buyerSharePercent}%, Seller ${sellerSharePercent}%.`),
    `Прибыль ролей: Buyer ${buyerSharePercent}%, Seller ${sellerSharePercent}%.`,
    dealRateDelta === 0
      ? 'Доля сделок по раундам пока стабильна.'
      : `Доля сделок изменилась на ${dealRateDelta > 0 ? '+' : ''}${dealRateDelta} п.п. от первого к последнему раунду.`
  ];

  if (summary.possibleButRejected > 0) {
    observations.push(`Есть ${summary.possibleButRejected} возможных сделок, которые были отклонены.`);
  } else if (summary.impossibleOffers > 0) {
    observations.push(`Есть ${summary.impossibleOffers} предложений вне скрытых ограничений партнера.`);
  }

  const teacherActions = [
    aiBrief.teacherActions?.[0] || (summary.dealRate < 0.6
      ? 'Разберите 1-2 пары без сделки: была ли цена невозможной или просто неубедительной.'
      : 'Покажите, какие цены чаще приводили к сделке, и попросите игроков объяснить паттерн.'),
    aiBrief.teacherActions?.[1] || (roleSkew > 0.18
      ? 'Обсудите перекос выгоды между ролями и как менялась бы стратегия при смене роли.'
      : 'Подчеркните, что выгода распределилась сравнительно ровно между ролями.')
  ];

  const discussionQuestions = [
    aiBrief.discussionQuestions?.[0] || (snapshot.session?.openData
      ? 'Как открытые данные влияют на честность и скорость сделки?'
      : 'Как скрытые данные меняют риск первого предложения?')
  ];

  const doNotReveal = [
    aiBrief.doNotReveal?.[0] || (snapshot.session?.openData
      ? 'Не называйте решения отдельных детей как ошибки; обсуждайте пары и стратегии.'
      : 'Не раскрывайте приватные значения конкретных игроков до педагогического разбора.')
  ];

  return normalizeInsightPayload({
    headline: severity === 'critical'
      ? 'Рынок работает напряженно: сделок мало или выгода сильно теряется.'
      : severity === 'watch'
        ? 'Есть полезные точки для разбора: часть выгоды теряется на отказах и рисковых ценах.'
        : 'Сессия выглядит здоровой: сделки идут, выгода распределяется читаемо.',
    severity,
    observations,
    teacherActions,
    discussionQuestions,
    doNotReveal
  }, {
    source: 'local',
    status: 'fallback',
    metrics: summary
  });
}

function extractOutputText(response) {
  if (typeof response?.output_text === 'string') return response.output_text;

  const chunks = [];
  function walk(value) {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (typeof value !== 'object') return;
    if (value.type === 'output_text' && typeof value.text === 'string') {
      chunks.push(value.text);
    }
    if (value.content) walk(value.content);
    if (value.output) walk(value.output);
  }

  walk(response?.output);
  return chunks.join('\n').trim();
}

function parseJsonObject(text) {
  if (!text) throw new Error('OpenAI returned an empty response');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error('OpenAI response was not valid JSON');
  }
}

async function requestOpenAiInsights(snapshot, { apiKey, model, timeoutMs, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl('https://api.openai.com/v1/responses', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        ...responseSettings(model),
        store: false,
        max_output_tokens: 700,
        input: [
          {
            role: 'system',
            content: [
              {
                type: 'input_text',
                text: [
                  'Ты аналитик для ведущего учебной игры Buy & Sell.',
                  'Пиши кратко по-русски, на языке фасилитатора.',
                  'Верни очень короткий бриф: 1 короткий headline, 1-2 наблюдения, 1-2 действия, 1 вопрос классу и 1 пункт "не раскрывать".',
                  'Не выдумывай данные: опирайся только на JSON с метриками.',
                  'Если в JSON есть session.aiBrief, следуй его фокусам insights, teacherActions, discussionQuestions и doNotReveal.',
                  'Не раскрывай приватные значения конкретных игроков в советах для класса.',
                  snapshot.session?.coins===100 ? 'Это раздел 100 монет. Следуй правилам session.rules. Используй только агрегаты. Не приписывай мотивы. Отдельно учитывай незавершённые ходы и ботов.' :
                  'Сфокусируйся на качестве сессии: прибыль, ликвидность, баланс ролей, отказы, стратегия.'
                ].join(' ')
              }
            ]
          },
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                // Names remain available for local results only.
                text: JSON.stringify(snapshot, (key, value) =>
                  ['name', 'buyerName', 'sellerName'].includes(key) ? undefined : value)
              }
            ]
          }
        ],
        text: {
          format: {
            type: 'json_schema',
            name: 'buy_sell_teacher_insights',
            strict: true,
            schema: INSIGHT_SCHEMA
          },
          verbosity: 'low'
        }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || (data.status && data.status !== 'completed')) {
      throw new Error('OpenAI analysis unavailable');
    }

    return normalizeInsightPayload(parseJsonObject(extractOutputText(data)), {
      source: 'openai',
      status: 'ready',
      model: data.model || model,
      metrics: snapshot.summary
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateAiInsights(state, options = {}) {
  const division = state.scenario?.division;
  const stats = state.intro?.[state.activeScenarioId];
  const veto = state.activeScenarioId==='ultimatum';
  const focus = veto ? 'Получатель может отказаться. Сравни отказы и принятые доли.' : 'Получатель не может отказаться. Обсуди добровольный раздел.';
  const snapshot = division ? {
    session:{game:state.scenario.shortTitle, rules:focus, coins:100},
    summary:{roundsPlayed:stats?.rounds || 0,...stats}
  } : buildInsightSnapshot(state);
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const model = options.model || teacherModel();
  const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS || options.timeoutMs || 15000);
  const localInsight = division ? {
    source:'local', severity:'watch', headline:state.scenario.shortTitle+' · раздел 100 монет',
    observations:[
      stats?.count ? 'Предложений: '+stats.count+'. Средняя доля партнёра — '+stats.mean+' из 100.' : 'Пока нет предложений.',
      veto ? 'Отказов: '+(stats?.refused||0)+'. Из-за них потеряно '+100*(stats?.refused||0)+' монет.' : 'Получатель не мог повлиять на решение.'
    ],
    teacherActions:[stats?.botPairs?'Включены пары с ботами ('+stats.botPairs+'). Отделите их при обсуждении решений детей.':'Сравните разные причины одного и того же раздела.'],
    discussionQuestions:[veto?'Как риск отказа изменил твоё предложение?':'Почему люди делятся, если можно оставить всё себе?'],
    doNotReveal:['Имена и индивидуальные решения участников.']
  } : buildLocalInsights(snapshot);

  if (!apiKey) {
    return {
      ...localInsight,
      status: snapshot.summary.roundsPlayed ? 'not_configured' : 'no_data',
      configHint: 'Для анализа через OpenAI задайте OPENAI_API_KEY в DecisionLab/.secrets/openai.env и перезапустите игру.'
    };
  }

  try {
    return await requestOpenAiInsights(snapshot, {
      apiKey,
      model,
      timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 15000,
      fetchImpl: options.fetchImpl
    });
  } catch {
    return {
      ...localInsight,
      status: 'fallback',
      model,
      errorMessage: 'Не удалось получить анализ OpenAI. Показан локальный разбор.'
    };
  }
}

export { INSIGHT_SCHEMA };
