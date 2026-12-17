import { tradingSchedule } from './rotation.js';
import { reviewSlide, reviewPlayers } from './review.js';
import { divisionSettings, experiments, divisionStats } from './intro.js';
import { summarizeLessonRound, lessonComparison } from './lesson.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const scenarioConfigs = {
  'scenario-1': require('../../../data/level-1.json'),
  'scenario-2': require('../../../data/level-2.json'),
  'scenario-3': require('../../../data/level-3.json'),
  'scenario-4': require('../../../data/level-4.json'),
  'digital-market': require('../../../data/digital-market.json')
};
const marketPulseConfig = require('../../../data/market-association-pulse.json');
const productPulseConfig = require('../../../data/product-vote-price-pulse.json');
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
  LESSON: 'lesson',
  COMPARISON: 'comparison',
  EXPERIMENTS: 'experiments',
  SUMMARY: 'summary'
};

const MARKET_PULSE_PHASES = {
  PRE_GAME: 'pre_game',
  POST_GAME: 'post_game'
};

const MARKET_PULSE_STEPS = {
  ASSOCIATION: 'association',
  EMOTION: 'emotion'
};

const MARKET_PULSE_STATUSES = {
  NOT_STARTED: 'not_started',
  PRE_GAME_ACTIVE: 'pre_game_active',
  POST_GAME_ACTIVE: 'post_game_active',
  ASSOCIATION_POLL_ACTIVE: 'association_poll_active',
  ASSOCIATION_ANALYSIS: 'association_analysis',
  EMOTION_POLL_WAITING: 'emotion_poll_waiting',
  EMOTION_POLL_ACTIVE: 'emotion_poll_active',
  DISABLED: 'disabled'
};

const MARKET_PULSE_CUSTOM_STATUSES = new Set([
  'none',
  'free_text_pending',
  'approved',
  'normalized',
  'hidden',
  'needs_facilitator_review'
]);

const MARKET_PULSE_PUBLIC_CUSTOM_STATUSES = new Set(['approved', 'normalized']);

const PRODUCT_PULSE_STEPS = {
  PRODUCT_VOTE: 'product_vote',
  SELLER_PRICE: 'seller_price',
  BUYER_PRICE: 'buyer_price'
};

const PRODUCT_PULSE_DASHBOARD_VIEWS = {
  PRODUCT_VOTE: 'product_vote',
  PRICE_COMPARISON: 'price_comparison'
};

const BOT_TYPES = {
  MATCH_FILL: 'match_fill_bot',
  TEST: 'test_bot',
  DEMO: 'demo_bot'
};

const BOT_PROFILES = {
  FAIR_MIDPOINT: 'fair_midpoint',
  AI_PARTNER: 'ai_partner_v1',
  RANDOM_VALID: 'random_valid',
  SCRIPTED: 'scripted',
  PASSIVE: 'passive'
};

const BOT_NAME_POOL_VERSION = 'cyprus-1';
const BOT_NAME_BASE_POOL = [
  'Akamas', 'Troodos', 'Paphos', 'Larnaca', 'Limassol', 'Nicosia',
  'Lefkara', 'Omodos', 'Pissouri', 'Kourion', 'Kition', 'Polis',
  'Latchi', 'Nissi', 'Protaras', 'Platres', 'Avakas', 'Kolossi',
  'Zygi', 'Maroni', 'Kiti', 'Peyia', 'Tala', 'Souni'
];
const BOT_NAME_VARIANTS = ['Sun', 'Sky', 'Bay', 'Pine', 'Fig', 'Sea', 'Wave', 'Palm', 'Reef', 'Sand'];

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
  ...experiments,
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
    division: Boolean(scenario.division),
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
  if (Object.hasOwn(experiments,scenarioKey)) return normalizeSettingsConfig(divisionSettings(scenarioKey));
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

function cleanSurveyText(value, maxLength = 80) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\p{C}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function normalizeMarketPulseOption(option) {
  return {
    id: cleanSurveyText(option?.id, 48),
    label: cleanSurveyText(option?.label, 48)
  };
}

function normalizeMarketPulseConfig(raw = {}) {
  const associationOptions = (Array.isArray(raw.associationOptions) ? raw.associationOptions : [])
    .map(normalizeMarketPulseOption)
    .filter((option) => option.id && option.label);
  const emotionOptions = (Array.isArray(raw.emotionOptions) ? raw.emotionOptions : [])
    .map(normalizeMarketPulseOption)
    .filter((option) => option.id && option.label);

  return {
    title: cleanSurveyText(raw.title || 'Market Association Pulse', 80),
    maxAssociationSelections: clampNumber(raw.maxAssociationSelections ?? 3, 1, 5),
    customTextMaxLength: clampNumber(raw.customTextMaxLength ?? 80, 20, 120),
    associationOptions,
    emotionOptions
  };
}

const MARKET_PULSE_CONFIG = normalizeMarketPulseConfig(marketPulseConfig);
const MARKET_PULSE_ASSOCIATION_IDS = new Set(MARKET_PULSE_CONFIG.associationOptions.map((option) => option.id));
const MARKET_PULSE_EMOTION_IDS = new Set(MARKET_PULSE_CONFIG.emotionOptions.map((option) => option.id));
const MARKET_PULSE_ASSOCIATION_LABELS = new Map(MARKET_PULSE_CONFIG.associationOptions.map((option) => [option.id, option.label]));
const MARKET_PULSE_EMOTION_LABELS = new Map(MARKET_PULSE_CONFIG.emotionOptions.map((option) => [option.id, option.label]));

function normalizeProductOption(option) {
  const label = cleanSurveyText(option?.label, 64);
  return {
    id: cleanSurveyText(option?.id, 48),
    label,
    unit: cleanSurveyText(option?.unit, 32),
    imageUrl: cleanSurveyText(option?.imageUrl, 180),
    imageAlt: cleanSurveyText(option?.imageAlt || label, 80)
  };
}

function normalizeProductPulseConfig(raw = {}) {
  const products = (Array.isArray(raw.products) ? raw.products : [])
    .map(normalizeProductOption)
    .filter((option) => option.id && option.label);
  const fallbackProducts = products.length
    ? products
    : [{ id: 'default-product', label: 'товар' }];
  const minSelections = clampNumber(raw.minSelections ?? 2, 1, Math.min(3, fallbackProducts.length));
  const maxSelections = clampNumber(raw.maxSelections ?? 3, minSelections, Math.max(minSelections, fallbackProducts.length));
  const sellerPriceMin = clampNumber(raw.sellerPriceMin ?? 50, 0, 1000);
  const sellerPriceMax = clampNumber(raw.sellerPriceMax ?? 100, sellerPriceMin, 1000);
  const buyerPriceMin = clampNumber(raw.buyerPriceMin ?? 50, 0, 1000);
  const buyerPriceMax = clampNumber(raw.buyerPriceMax ?? 100, buyerPriceMin, 1000);
  const defaultProductId = fallbackProducts.some((product) => product.id === raw.defaultProductId)
    ? raw.defaultProductId
    : fallbackProducts[0].id;

  return {
    title: cleanSurveyText(raw.title || 'Product Vote and Price Pulse', 80),
    minSelections,
    maxSelections,
    sellerReferenceCost: clampNumber(raw.sellerReferenceCost ?? sellerPriceMin, sellerPriceMin, sellerPriceMax),
    sellerPriceMin,
    sellerPriceMax,
    buyerReferenceBudget: clampNumber(raw.buyerReferenceBudget ?? buyerPriceMax, buyerPriceMin, buyerPriceMax),
    buyerPriceMin,
    buyerPriceMax,
    defaultProductId,
    products: fallbackProducts
  };
}

const PRODUCT_PULSE_CONFIG = normalizeProductPulseConfig(productPulseConfig);
const PRODUCT_PULSE_PRODUCT_IDS = new Set(PRODUCT_PULSE_CONFIG.products.map((product) => product.id));
const PRODUCT_PULSE_PRODUCT_LABELS = new Map(PRODUCT_PULSE_CONFIG.products.map((product) => [product.id, product.label]));
const PRODUCT_PULSE_PRODUCTS_BY_ID = new Map(PRODUCT_PULSE_CONFIG.products.map((product) => [product.id, product]));

function createInitialMarketPulseState() {
  return {
    enabled: true,
    freeTextEnabled: true,
    showCustomOnDashboard: true,
    activePhase: null,
    activeStep: null,
    startedAt: null,
    dashboardFocus: null,
    lockedSteps: {
      [MARKET_PULSE_PHASES.PRE_GAME]: {
        [MARKET_PULSE_STEPS.ASSOCIATION]: false,
        [MARKET_PULSE_STEPS.EMOTION]: false
      },
      [MARKET_PULSE_PHASES.POST_GAME]: {
        [MARKET_PULSE_STEPS.ASSOCIATION]: false,
        [MARKET_PULSE_STEPS.EMOTION]: false
      }
    },
    responses: {
      [MARKET_PULSE_PHASES.PRE_GAME]: {},
      [MARKET_PULSE_PHASES.POST_GAME]: {}
    }
  };
}

function createInitialProductPulseState() {
  return {
    enabled: true,
    activeStep: null,
    startedAt: null,
    dashboardView: null,
    selectedProductId: PRODUCT_PULSE_CONFIG.defaultProductId,
    selectedProductLabel: PRODUCT_PULSE_PRODUCT_LABELS.get(PRODUCT_PULSE_CONFIG.defaultProductId),
    tiebreakRequired: false,
    tiebreakProductIds: [],
    tiebreakMethod: 'none',
    lockedSteps: {
      [PRODUCT_PULSE_STEPS.PRODUCT_VOTE]: false,
      [PRODUCT_PULSE_STEPS.SELLER_PRICE]: false,
      [PRODUCT_PULSE_STEPS.BUYER_PRICE]: false
    },
    responses: {}
  };
}

function marketPulseStatus(pulse) {
  if (!pulse?.enabled) return MARKET_PULSE_STATUSES.DISABLED;
  if (pulse.activeStep === MARKET_PULSE_STEPS.ASSOCIATION) return MARKET_PULSE_STATUSES.ASSOCIATION_POLL_ACTIVE;
  if (pulse.activeStep === MARKET_PULSE_STEPS.EMOTION) return MARKET_PULSE_STATUSES.EMOTION_POLL_ACTIVE;
  if (pulse.activePhase && pulse.lockedSteps?.[pulse.activePhase]?.association && !pulse.lockedSteps?.[pulse.activePhase]?.emotion) {
    return MARKET_PULSE_STATUSES.ASSOCIATION_ANALYSIS;
  }
  if (pulse.activePhase === MARKET_PULSE_PHASES.PRE_GAME) return MARKET_PULSE_STATUSES.PRE_GAME_ACTIVE;
  if (pulse.activePhase === MARKET_PULSE_PHASES.POST_GAME) return MARKET_PULSE_STATUSES.POST_GAME_ACTIVE;
  return MARKET_PULSE_STATUSES.NOT_STARTED;
}

function marketPulsePhaseLabel(phase) {
  if (phase === MARKET_PULSE_PHASES.PRE_GAME) return 'до игры';
  if (phase === MARKET_PULSE_PHASES.POST_GAME) return 'после игры';
  return 'опрос';
}

function normalizeMarketPulseStep(step) {
  const value = cleanSurveyText(step, 32);
  return Object.values(MARKET_PULSE_STEPS).includes(value) ? value : MARKET_PULSE_STEPS.ASSOCIATION;
}

function marketPulseStepLabel(step) {
  if (step === MARKET_PULSE_STEPS.EMOTION) return 'настроение';
  return 'ассоциации';
}

function marketPulseStepCompleted(response, step) {
  if (!response) return false;
  return step === MARKET_PULSE_STEPS.EMOTION
    ? Boolean(response.emotionCompleted)
    : Boolean(response.associationCompleted);
}

function marketPulseStepSubmittedAt(response, step) {
  if (!response) return null;
  return step === MARKET_PULSE_STEPS.EMOTION
    ? response.emotionSubmittedAtTimestamp || null
    : response.associationSubmittedAtTimestamp || null;
}

function normalizeAssociationSelection(value) {
  const ids = Array.isArray(value) ? value : [];
  const unique = [];
  for (const id of ids) {
    const normalizedId = cleanSurveyText(id, 48);
    if (!MARKET_PULSE_ASSOCIATION_IDS.has(normalizedId) || unique.includes(normalizedId)) continue;
    unique.push(normalizedId);
    if (unique.length >= MARKET_PULSE_CONFIG.maxAssociationSelections) break;
  }
  return unique;
}

function normalizeEmotionSelection(value) {
  const id = cleanSurveyText(value, 48);
  return MARKET_PULSE_EMOTION_IDS.has(id) ? id : null;
}

function normalizeMarketPulseCustomStatus(status) {
  const value = cleanSurveyText(status, 40);
  return MARKET_PULSE_CUSTOM_STATUSES.has(value) ? value : 'needs_facilitator_review';
}

function normalizeModerationStatus(status) {
  const value = cleanSurveyText(status, 40);
  if (value === 'approved' || value === 'free_text_approved') return 'approved';
  if (value === 'normalized' || value === 'free_text_normalized') return 'normalized';
  if (value === 'hidden' || value === 'free_text_hidden') return 'hidden';
  if (value === 'free_text_pending') return 'free_text_pending';
  if (value === 'none') return 'none';
  return 'needs_facilitator_review';
}

function customFieldPrefix(field) {
  return field === 'emotion' ? 'emotion' : 'association';
}

function customRawKey(field) {
  return `${customFieldPrefix(field)}CustomRaw`;
}

function customPublicKey(field) {
  return `${customFieldPrefix(field)}CustomPublic`;
}

function customStatusKey(field) {
  return `${customFieldPrefix(field)}CustomStatus`;
}

function customReasonKey(field) {
  return `${customFieldPrefix(field)}CustomModerationReason`;
}

function customAiUnavailableKey(field) {
  return `${customFieldPrefix(field)}CustomAiUnavailable`;
}

function selectedForDiscussionKey(field) {
  return `${customFieldPrefix(field)}SelectedForDiscussion`;
}

function discussionUsedKey(field) {
  return `${customFieldPrefix(field)}DiscussionUsed`;
}

function shouldShowCustomResponse(response, field, pulse) {
  if (!pulse?.showCustomOnDashboard) return false;
  const publicText = response?.[customPublicKey(field)];
  const status = response?.[customStatusKey(field)];
  return Boolean(publicText && MARKET_PULSE_PUBLIC_CUSTOM_STATUSES.has(status));
}

function addDistributionCount(map, label, source = 'option') {
  const normalizedLabel = cleanSurveyText(label, 48);
  if (!normalizedLabel) return;
  const item = map.get(normalizedLabel) || {
    label: normalizedLabel,
    count: 0,
    optionCount: 0,
    customCount: 0
  };
  item.count += 1;
  if (source === 'custom') {
    item.customCount += 1;
  } else {
    item.optionCount += 1;
  }
  map.set(normalizedLabel, item);
}

function distributionArray(map) {
  return [...map.values()]
    .map((item) => ({
      ...item,
      hasCustom: item.customCount > 0
    }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'ru'));
}

function distributionMapFromResponses(responses = [], field, pulse) {
  const map = new Map();
  for (const response of responses) {
    if (field === 'association') {
      if (!response.associationCompleted) continue;
      for (const id of response.associationSelectedIds || []) {
        addDistributionCount(map, MARKET_PULSE_ASSOCIATION_LABELS.get(id) || id, 'option');
      }
    } else if (response.emotionCompleted && response.emotionSelectedId) {
      addDistributionCount(map, MARKET_PULSE_EMOTION_LABELS.get(response.emotionSelectedId) || response.emotionSelectedId, 'option');
    } else if (field === 'emotion' && !response.emotionCompleted) {
      continue;
    }

    if (shouldShowCustomResponse(response, field, pulse)) {
      addDistributionCount(map, response[customPublicKey(field)], 'custom');
    }
  }
  return map;
}

function distributionDelta(preMap, postMap) {
  const labels = new Set([...preMap.keys(), ...postMap.keys()]);
  return [...labels]
    .map((label) => {
      const preItem = preMap.get(label);
      const postItem = postMap.get(label);
      const pre = preItem?.count || 0;
      const post = postItem?.count || 0;
      const customCount = (preItem?.customCount || 0) + (postItem?.customCount || 0);
      return {
        label,
        pre,
        post,
        delta: post - pre,
        preCustomCount: preItem?.customCount || 0,
        postCustomCount: postItem?.customCount || 0,
        customCount,
        hasCustom: customCount > 0
      };
    })
    .sort((left, right) => Math.abs(right.delta) - Math.abs(left.delta) || right.post - left.post || left.label.localeCompare(right.label, 'ru'));
}

function marketPulseResponsesForPhase(pulse, phase) {
  return Object.values(pulse?.responses?.[phase] || {});
}

function marketPulseAggregates(pulse, expectedCount = 0) {
  const preResponses = marketPulseResponsesForPhase(pulse, MARKET_PULSE_PHASES.PRE_GAME);
  const postResponses = marketPulseResponsesForPhase(pulse, MARKET_PULSE_PHASES.POST_GAME);
  const preAssociationMap = distributionMapFromResponses(preResponses, 'association', pulse);
  const postAssociationMap = distributionMapFromResponses(postResponses, 'association', pulse);
  const preEmotionMap = distributionMapFromResponses(preResponses, 'emotion', pulse);
  const postEmotionMap = distributionMapFromResponses(postResponses, 'emotion', pulse);
  const allResponses = [...preResponses, ...postResponses];
  const customAnswers = allResponses.flatMap((response) => [
    response.associationCustomRaw ? response.associationCustomStatus : null,
    response.emotionCustomRaw ? response.emotionCustomStatus : null
  ]).filter(Boolean);

  return {
    expectedCount,
    preGameSubmitted: preResponses.filter((response) => response.associationCompleted || response.emotionCompleted).length,
    postGameSubmitted: postResponses.filter((response) => response.associationCompleted || response.emotionCompleted).length,
    preAssociationSubmitted: preResponses.filter((response) => response.associationCompleted).length,
    postAssociationSubmitted: postResponses.filter((response) => response.associationCompleted).length,
    preEmotionSubmitted: preResponses.filter((response) => response.emotionCompleted).length,
    postEmotionSubmitted: postResponses.filter((response) => response.emotionCompleted).length,
    totalResponses: allResponses.length,
    customAnswersCount: customAnswers.length,
    hiddenCustomAnswersCount: customAnswers.filter((status) => status === 'hidden').length,
    manualReviewCount: customAnswers.filter((status) => status === 'needs_facilitator_review').length,
    preAssociationDistribution: distributionArray(preAssociationMap),
    postAssociationDistribution: distributionArray(postAssociationMap),
    associationDelta: distributionDelta(preAssociationMap, postAssociationMap),
    preEmotionDistribution: distributionArray(preEmotionMap),
    postEmotionDistribution: distributionArray(postEmotionMap),
    emotionDelta: distributionDelta(preEmotionMap, postEmotionMap),
    newTopAssociationsAfterGame: distributionDelta(preAssociationMap, postAssociationMap)
      .filter((item) => item.delta > 0)
      .slice(0, 5),
    associationsThatDecreasedAfterGame: distributionDelta(preAssociationMap, postAssociationMap)
      .filter((item) => item.delta < 0)
      .slice(0, 5)
  };
}

function hideActiveMarketPulseDistributionForAudience(aggregates, pulse) {
  if (!pulse?.activePhase || !pulse?.activeStep) return aggregates;

  const safeAggregates = { ...aggregates };
  const phasePrefix = pulse.activePhase === MARKET_PULSE_PHASES.POST_GAME ? 'post' : 'pre';
  const stepPrefix = pulse.activeStep === MARKET_PULSE_STEPS.EMOTION ? 'Emotion' : 'Association';
  safeAggregates[`${phasePrefix}${stepPrefix}Distribution`] = [];

  if (pulse.activeStep === MARKET_PULSE_STEPS.ASSOCIATION) {
    safeAggregates.associationDelta = [];
    safeAggregates.newTopAssociationsAfterGame = [];
    safeAggregates.associationsThatDecreasedAfterGame = [];
  }
  if (pulse.activeStep === MARKET_PULSE_STEPS.EMOTION) {
    safeAggregates.emotionDelta = [];
  }

  return safeAggregates;
}

function medianNumber(values = []) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Number(((sorted[middle - 1] + sorted[middle]) / 2).toFixed(1));
}

function averageNumber(values = []) {
  const numbers = values.filter(Number.isFinite);
  return numbers.length
    ? Number((numbers.reduce((sum, value) => sum + value, 0) / numbers.length).toFixed(1))
    : null;
}

function productPulseResponseList(pulse) {
  return Object.values(pulse?.responses || {});
}

function selectedProductFromPulse(pulse) {
  const selectedId = pulse?.selectedProductId || null;
  const product = selectedId ? PRODUCT_PULSE_PRODUCTS_BY_ID.get(selectedId) : null;
  if (selectedId && product) return { ...product };

  const defaultId = PRODUCT_PULSE_CONFIG.defaultProductId;
  const defaultProduct = PRODUCT_PULSE_PRODUCTS_BY_ID.get(defaultId);
  if (defaultProduct) return { ...defaultProduct, fallback: true };
  return {
    id: defaultId,
    label: PRODUCT_PULSE_PRODUCT_LABELS.get(defaultId) || 'товар',
    fallback: true
  };
}

function productVoteDistribution(pulse) {
  const counts = new Map(PRODUCT_PULSE_CONFIG.products.map((product) => [product.id, 0]));
  for (const response of productPulseResponseList(pulse)) {
    for (const productId of response.selectedProductIds || []) {
      if (counts.has(productId)) counts.set(productId, counts.get(productId) + 1);
    }
  }
  return PRODUCT_PULSE_CONFIG.products
    .map((product) => ({
      id: product.id,
      label: product.label,
      imageUrl: product.imageUrl,
      imageAlt: product.imageAlt,
      count: counts.get(product.id) || 0
    }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, 'ru'));
}

function dealPricesFromHistory(history = []) {
  const prices = [];
  for (const round of history) {
    for (const pair of round.pairs || []) {
      const price = pair.deal?.price;
      if (Number.isFinite(price)) prices.push(price);
    }
  }
  return prices;
}

function marketOfferPricesFromHistory(history = [], type) {
  const role = type === 'bid' ? 'buyer' : 'seller';
  const prices = [];
  for (const round of history) {
    for (const offer of round.market?.offers || []) {
      if (offer.role === role && Number.isFinite(offer.price)) prices.push(offer.price);
    }
  }
  return prices;
}

function productPulsePriceStats(values = []) {
  const numbers = values.filter(Number.isFinite);
  return {
    count: numbers.length,
    average: averageNumber(numbers),
    median: medianNumber(numbers),
    min: numbers.length ? Math.min(...numbers) : null,
    max: numbers.length ? Math.max(...numbers) : null
  };
}

function productPulseAggregates(pulse, expectedCount = 0, history = []) {
  const responses = productPulseResponseList(pulse);
  const distribution = productVoteDistribution(pulse);
  const topCount = distribution[0]?.count || 0;
  const sellerPrices = responses.map((response) => response.sellerInitialAskPrice).filter(Number.isFinite);
  const buyerPrices = responses.map((response) => response.buyerInitialBidPrice).filter(Number.isFinite);
  const dealPrices = dealPricesFromHistory(history);
  const bidPrices = marketOfferPricesFromHistory(history, 'bid');
  const askPrices = marketOfferPricesFromHistory(history, 'ask');
  const sellerStats = productPulsePriceStats(sellerPrices);
  const buyerStats = productPulsePriceStats(buyerPrices);

  return {
    expectedCount,
    voteSubmitted: responses.filter((response) => response.voteSubmittedAt).length,
    sellerPriceSubmitted: sellerPrices.length,
    buyerPriceSubmitted: buyerPrices.length,
    completedPriceQuestions: responses.filter((response) => (
      Number.isFinite(response.sellerInitialAskPrice)
      && Number.isFinite(response.buyerInitialBidPrice)
    )).length,
    productVoteDistribution: distribution,
    winningProductShare: expectedCount > 0 ? topCount / expectedCount : 0,
    sellerPriceStats: sellerStats,
    buyerPriceStats: buyerStats,
    initialBuyerSellerGap: sellerStats.average !== null && buyerStats.average !== null
      ? Number((sellerStats.average - buyerStats.average).toFixed(1))
      : null,
    dealPriceStats: productPulsePriceStats(dealPrices),
    marketBidStats: productPulsePriceStats(bidPrices),
    marketAskStats: productPulsePriceStats(askPrices)
  };
}

function publicMarketPulseConfig() {
  return {
    title: MARKET_PULSE_CONFIG.title,
    maxAssociationSelections: MARKET_PULSE_CONFIG.maxAssociationSelections,
    customTextMaxLength: MARKET_PULSE_CONFIG.customTextMaxLength,
    associationOptions: MARKET_PULSE_CONFIG.associationOptions,
    emotionOptions: MARKET_PULSE_CONFIG.emotionOptions
  };
}

function publicProductPulseConfig() {
  return {
    title: PRODUCT_PULSE_CONFIG.title,
    minSelections: PRODUCT_PULSE_CONFIG.minSelections,
    maxSelections: PRODUCT_PULSE_CONFIG.maxSelections,
    sellerReferenceCost: PRODUCT_PULSE_CONFIG.sellerReferenceCost,
    sellerPriceMin: PRODUCT_PULSE_CONFIG.sellerPriceMin,
    sellerPriceMax: PRODUCT_PULSE_CONFIG.sellerPriceMax,
    buyerReferenceBudget: PRODUCT_PULSE_CONFIG.buyerReferenceBudget,
    buyerPriceMin: PRODUCT_PULSE_CONFIG.buyerPriceMin,
    buyerPriceMax: PRODUCT_PULSE_CONFIG.buyerPriceMax,
    products: PRODUCT_PULSE_CONFIG.products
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

function botDisplayNameFromBase(base) {
  return `${base}Bot`;
}

// Use short place names first. Later batches get AkamasSun, TroodosSun, etc.
// The sequence is independent of player IDs, which may be reused after clearing the lobby.
function botNameBaseAt(index) {
  let base = BOT_NAME_BASE_POOL[index % BOT_NAME_BASE_POOL.length];
  let variant = Math.floor(index / BOT_NAME_BASE_POOL.length);
  while (variant > 0) {
    variant -= 1;
    base += BOT_NAME_VARIANTS[variant % BOT_NAME_VARIANTS.length];
    variant = Math.floor(variant / BOT_NAME_VARIANTS.length);
  }
  return base;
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
    lessonRounds: {},
    includeIntroBots: true,
    settingsConfig,
    settings,
    players: {},
    playerOrder: [],
    tradeSchedule: null,
    usedBotNameBases: [],
    aiPartnerEnabled: false,
    roundNumber: 0,
    round: null,
    history: [],
    isPaused: false,
    timerEndsAt: null,
    pausedRemainingMs: null,
    marketPulse: createInitialMarketPulseState(),
    productPulse: createInitialProductPulseState()
  };
}

function makePlayer(name, playerId, {
  isBot = false,
  botType = null,
  botProfile = null,
  botGenerationReason = null,
  botNameBase = null
} = {}) {
  const displayName = cleanPlayerName(name);
  return {
    id: playerId || crypto.randomUUID(),
    name: displayName,
    connected: true,
    isBot,
    botNameBase,
    botDisplayName: isBot ? displayName : null,
    botNamePoolVersion: isBot ? BOT_NAME_POOL_VERSION : null,
    botType: isBot ? (botType || BOT_TYPES.TEST) : null,
    botProfile: isBot ? (botProfile || BOT_PROFILES.FAIR_MIDPOINT) : null,
    botGenerationReason: isBot ? (botGenerationReason || 'facilitator_manual') : null,
    botRemovalReason: null,
    botRemovalPending: false,
    botCreatedAt: isBot ? Date.now() : null,
    botRemovedAt: null,
    role: null,
    pairId: null,
    lastResult: null,
    walletBalance: 0,
    history: []
  };
}

function resetRoundPlayer(player) {
  player.role = null;
  player.pairId = null;
  player.lastResult = null;
}

function resetPlayerSessionProgress(player) {
  player.history = [];
  player.lastResult = null;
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
  if (scenario.division && !previousRound) return createSequentialPairPlans(shuffleItems(orderedPlayers, random), 1);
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

function publicPlayerIdentity(player, fallbackName = 'Игрок') {
  if (!player) return null;
  return {
    id: player.id,
    name: player.name || fallbackName,
    connected: player.connected,
    isBot: Boolean(player.isBot),
    botNameBase: player.botNameBase || null,
    botDisplayName: player.botDisplayName || null,
    botNamePoolVersion: player.botNamePoolVersion || null,
    botType: player.botType || null,
    botProfile: player.botProfile || null,
    botGenerationReason: player.botGenerationReason || null,
    botRemovalReason: player.botRemovalReason || null,
    botRemovalPending: Boolean(player.botRemovalPending),
    virtualLabel: player.isBot ? (player.botDisplayName || player.name) : null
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
    buyer: publicPlayerIdentity(buyer, 'Buyer'),
    seller: publicPlayerIdentity(seller, 'Seller'),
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
    buyer: publicPlayerIdentity(players[deal.buyerId], 'Buyer'),
    seller: publicPlayerIdentity(players[deal.sellerId], 'Seller'),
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

function createRoundFromPlayers(players, playerOrder, roundNumber, settings, now, scenario, random, previousRound = null, scheduledPairs = null) {
  const orderedPlayers = playerOrder
    .map((playerId) => players[playerId])
    .filter(Boolean);
  const pairs = [];
  const unpairedPlayerIds = [];

  for (const player of orderedPlayers) {
    resetRoundPlayer(player);
  }

  const plans = scheduledPairs
    ? scheduledPairs.map(({ buyerId, sellerId }) => ({ buyer: players[buyerId], seller: players[sellerId] }))
    : createPairPlans(orderedPlayers, roundNumber, scenario, random, previousRound);
  for (const plan of plans) {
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
  const allOffers = (round.offers || [])
    .filter((offer) => ['active', 'accepted', 'closed', 'expired', 'replaced'].includes(offer.status))
    .map((offer) => publicMarketOffer(offer, players));
  const marketForResult = {
    ...market,
    offers: allOffers,
    bids: allOffers.filter((offer) => offer.role === 'buyer').sort((left, right) => right.price - left.price),
    asks: allOffers.filter((offer) => offer.role === 'seller').sort((left, right) => left.price - right.price)
  };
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
    market: marketForResult,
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

  function matchFillBot() {
    return Object.values(state.players).find((player) => player.botType === BOT_TYPES.MATCH_FILL) || null;
  }

  function classroomHumanCount() {
    return Object.values(state.players).filter((player) => !player.isBot).length;
  }

  function nextAvailableBotNameBase() {
    const taken = new Set(Object.values(state.players).map(player => normalizePlayerName(player.name)));
    const reserved = new Set(state.usedBotNameBases);
    for (let index = 0; ; index++) {
      const base = botNameBaseAt(index);
      if (reserved.has(base) || taken.has(normalizePlayerName(botDisplayNameFromBase(base)))) continue;
      return base;
    }
  }

  function setAiPartner(enabled) {
    if (state.phase !== PHASES.LOBBY) return { error: 'Управление ботом можно менять только в лобби.' };
    if (typeof enabled !== 'boolean') return { error: 'Выберите режим управления ботом.' };
    state.aiPartnerEnabled = enabled;
    const bot = matchFillBot();
    if (bot) bot.botProfile = enabled ? BOT_PROFILES.AI_PARTNER : BOT_PROFILES.FAIR_MIDPOINT;
    return { ok: true };
  }

  function syncMatchFillBot() {
    if (state.phase !== PHASES.LOBBY || state.playerOrder.length % 2 === 0) return;
    const bot = matchFillBot();
    if (bot) {
      delete state.players[bot.id];
      state.playerOrder = state.playerOrder.filter(id => id !== bot.id);
      return;
    }
    addOrReconnectPlayer({
      isBot: true,
      botType: BOT_TYPES.MATCH_FILL,
      botProfile: state.aiPartnerEnabled ? BOT_PROFILES.AI_PARTNER : BOT_PROFILES.FAIR_MIDPOINT,
      botGenerationReason: 'odd_player_count'
    });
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

  function addOrReconnectPlayer({
    name,
    playerId,
    isBot = false,
    botType = null,
    botProfile = null,
    botGenerationReason = null
  } = {}) {
    if (playerId && state.players[playerId]) {
      const existing = state.players[playerId];
      existing.connected = true;
      if (isBot && botType) existing.botType = botType;
      if (isBot && botProfile) existing.botProfile = botProfile;
      return { player: existing, reconnected: true };
    }

    if (state.phase !== PHASES.LOBBY) {
      return { error: 'Игра уже началась. Попросите ведущего сбросить сессию.' };
    }

    const botNameBase = isBot ? nextAvailableBotNameBase() : null;
    const cleanName = isBot ? botDisplayNameFromBase(botNameBase) : cleanPlayerName(name);
    if (!cleanName) return { error: 'Введите имя.' };
    const normalizedName = normalizePlayerName(cleanName);
    const duplicate = Object.values(state.players).some((player) => normalizePlayerName(player.name) === normalizedName);
    if (duplicate) return { error: 'Такое имя уже есть в игре.' };

    const player = makePlayer(cleanName, playerId, {
      isBot,
      botType: isBot ? (botType || BOT_TYPES.TEST) : null,
      botProfile: isBot ? (botProfile || BOT_PROFILES.RANDOM_VALID) : null,
      botGenerationReason: isBot ? (botGenerationReason || 'facilitator_manual') : null,
      botNameBase
    });
    state.players[player.id] = player;
    state.playerOrder.push(player.id);
    // Training bots arrive in pairs. Don't replace the partner halfway through a batch.
    if (player.isBot) state.usedBotNameBases.push(player.botNameBase);
    else syncMatchFillBot();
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
    syncMatchFillBot();
    return { ok: true, removedPlayerIds, removedCount: removedPlayerIds.length };
  }

  function markDisconnected(playerId) {
    if (state.players[playerId]) {
      state.players[playerId].connected = false;
    }
  }

  function humanPlayerCount() {
    return Object.values(state.players).filter((player) => !player.isBot).length;
  }

  function marketPulseResponseForPlayer(playerId, phase) {
    return state.marketPulse.responses?.[phase]?.[playerId] || null;
  }

  function productPulseResponseForPlayer(playerId) {
    return state.productPulse.responses?.[playerId] || null;
  }

  function ensureProductPulseResponse(playerId) {
    if (!state.productPulse.responses[playerId]) {
      state.productPulse.responses[playerId] = { playerId };
    }
    return state.productPulse.responses[playerId];
  }

  function updateSelectedProduct(productId, method = 'facilitator_choice') {
    if (!PRODUCT_PULSE_PRODUCT_IDS.has(productId)) return { error: 'Неизвестный продукт.' };
    state.marketPulse.dashboardFocus = null;
    state.productPulse.selectedProductId = productId;
    state.productPulse.selectedProductLabel = PRODUCT_PULSE_PRODUCT_LABELS.get(productId);
    state.productPulse.tiebreakRequired = false;
    state.productPulse.tiebreakProductIds = [];
    state.productPulse.tiebreakMethod = method;
    state.productPulse.dashboardView = PRODUCT_PULSE_DASHBOARD_VIEWS.PRODUCT_VOTE;
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    return { ok: true, selectedProduct: selectedProductFromPulse(state.productPulse) };
  }

  function startProductPulseStep(step) {
    if (!state.productPulse.enabled) return { error: 'Выбор продукта отключен для занятия.' };
    if (!Object.values(PRODUCT_PULSE_STEPS).includes(step)) return { error: 'Неизвестный шаг выбора продукта.' };
    if (state.phase !== PHASES.LOBBY) return { error: 'Выбор продукта и стартовые цены запускаются только в лобби.' };
    if (state.productPulse.activeStep) return { error: 'Сначала закройте текущий шаг выбора продукта.' };
    if (state.marketPulse.activeStep) return { error: 'Сначала закройте текущий мини-опрос.' };
    if (state.productPulse.lockedSteps?.[step]) return { error: 'Этот шаг уже закрыт.' };
    if (step === PRODUCT_PULSE_STEPS.PRODUCT_VOTE && state.productPulse.lockedSteps[PRODUCT_PULSE_STEPS.SELLER_PRICE]) {
      return { error: 'Цены уже собраны для текущего товара.' };
    }
    if (step !== PRODUCT_PULSE_STEPS.PRODUCT_VOTE && (!state.productPulse.selectedProductId || state.productPulse.tiebreakRequired)) {
      return { error: 'Сначала выберите продукт занятия.' };
    }
    if (
      step === PRODUCT_PULSE_STEPS.BUYER_PRICE
      && !state.productPulse.lockedSteps?.[PRODUCT_PULSE_STEPS.SELLER_PRICE]
    ) {
      return { error: 'Сначала закройте вопрос продавца.' };
    }

    state.productPulse.activeStep = step;
    state.marketPulse.dashboardFocus = null;
    state.productPulse.startedAt = now();
    state.productPulse.dashboardView = null;
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    return { ok: true, activeStep: step };
  }

  function startProductVote() {
    return startProductPulseStep(PRODUCT_PULSE_STEPS.PRODUCT_VOTE);
  }

  function startProductPriceQuestion(step = PRODUCT_PULSE_STEPS.SELLER_PRICE) {
    const normalizedStep = step === PRODUCT_PULSE_STEPS.BUYER_PRICE
      ? PRODUCT_PULSE_STEPS.BUYER_PRICE
      : PRODUCT_PULSE_STEPS.SELLER_PRICE;
    return startProductPulseStep(normalizedStep);
  }

  function submitProductPulseResponse(playerId, payload = {}) {
    const step = state.productPulse.activeStep;
    const player = state.players[playerId];
    if (!player) return { error: 'Игрок не найден.' };
    if (!state.productPulse.enabled || !step) return { error: 'Этот шаг сейчас закрыт.' };

    const response = ensureProductPulseResponse(playerId);
    const submittedAt = now();
    if (step === PRODUCT_PULSE_STEPS.PRODUCT_VOTE) {
      if (response.voteSubmittedAt) return { error: 'Голос уже сохранен.' };
      const selectedIds = [...new Set(Array.isArray(payload.selectedProductIds) ? payload.selectedProductIds : [])]
        .filter((productId) => PRODUCT_PULSE_PRODUCT_IDS.has(productId))
        .slice(0, PRODUCT_PULSE_CONFIG.maxSelections);
      if (selectedIds.length < PRODUCT_PULSE_CONFIG.minSelections) {
        return { error: `Выберите минимум ${PRODUCT_PULSE_CONFIG.minSelections} продукта.` };
      }
      response.selectedProductIds = selectedIds;
      response.voteSubmittedAt = submittedAt;
      return { ok: true, response, step };
    }

    const price = Number(payload.price);
    if (!Number.isFinite(price)) return { error: 'Введите цену числом.' };
    if (step === PRODUCT_PULSE_STEPS.SELLER_PRICE) {
      if (Number.isFinite(response.sellerInitialAskPrice)) return { error: 'Цена продавца уже сохранена.' };
      const normalizedPrice = clampNumber(price, PRODUCT_PULSE_CONFIG.sellerPriceMin, PRODUCT_PULSE_CONFIG.sellerPriceMax);
      if (price < PRODUCT_PULSE_CONFIG.sellerPriceMin || price > PRODUCT_PULSE_CONFIG.sellerPriceMax) {
        return { error: `Выберите цену от ${PRODUCT_PULSE_CONFIG.sellerPriceMin} до ${PRODUCT_PULSE_CONFIG.sellerPriceMax} монет.` };
      }
      response.sellerInitialAskPrice = normalizedPrice;
      response.sellerInitialAskSubmittedAt = submittedAt;
      return { ok: true, response, step };
    }

    if (Number.isFinite(response.buyerInitialBidPrice)) return { error: 'Цена покупателя уже сохранена.' };
    const normalizedPrice = clampNumber(price, PRODUCT_PULSE_CONFIG.buyerPriceMin, PRODUCT_PULSE_CONFIG.buyerPriceMax);
    if (price < PRODUCT_PULSE_CONFIG.buyerPriceMin || price > PRODUCT_PULSE_CONFIG.buyerPriceMax) {
      return { error: `Выберите цену от ${PRODUCT_PULSE_CONFIG.buyerPriceMin} до ${PRODUCT_PULSE_CONFIG.buyerPriceMax} монет.` };
    }
    response.buyerInitialBidPrice = normalizedPrice;
    response.buyerInitialBidSubmittedAt = submittedAt;
    return { ok: true, response, step };
  }

  function closeProductPulseStep() {
    const step = state.productPulse.activeStep;
    if (!step) return { error: 'Нет активного шага выбора продукта.' };
    state.productPulse.lockedSteps[step] = true;
    state.productPulse.activeStep = null;
    state.productPulse.startedAt = null;

    if (step === PRODUCT_PULSE_STEPS.PRODUCT_VOTE) {
      const distribution = productVoteDistribution(state.productPulse).filter((item) => item.count > 0);
      const topCount = distribution[0]?.count || 0;
      const leaders = distribution.filter((item) => item.count === topCount);
      state.productPulse.dashboardView = PRODUCT_PULSE_DASHBOARD_VIEWS.PRODUCT_VOTE;
      state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
      if (!leaders.length) {
        return updateSelectedProduct(PRODUCT_PULSE_CONFIG.defaultProductId, 'none');
      }
      if (leaders.length === 1) {
        return updateSelectedProduct(leaders[0].id, 'none');
      }
      state.productPulse.tiebreakRequired = true;
      state.productPulse.tiebreakProductIds = leaders.map((item) => item.id);
      state.productPulse.tiebreakMethod = 'facilitator_choice';
      return { ok: true, closedStep: step, tiebreakRequired: true, leaders };
    }

    if (
      step === PRODUCT_PULSE_STEPS.BUYER_PRICE
      || state.productPulse.lockedSteps[PRODUCT_PULSE_STEPS.BUYER_PRICE]
    ) {
      state.productPulse.dashboardView = PRODUCT_PULSE_DASHBOARD_VIEWS.PRICE_COMPARISON;
      state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    }
    return { ok: true, closedStep: step };
  }

  function selectProductPulseProduct(productId) {
    if (!state.productPulse.enabled) return { error: 'Выбор продукта отключен для занятия.' };
    if (state.phase !== PHASES.LOBBY || state.productPulse.activeStep || state.productPulse.lockedSteps[PRODUCT_PULSE_STEPS.SELLER_PRICE]) {
      return { error: 'Товар можно выбрать в лобби до опроса о ценах.' };
    }
    return updateSelectedProduct(productId, 'facilitator_choice');
  }

  function updateProductPulseDashboardView(view) {
    if (!Object.values(PRODUCT_PULSE_DASHBOARD_VIEWS).includes(view)) return { error: 'Неизвестный экран продукта.' };
    if (view === PRODUCT_PULSE_DASHBOARD_VIEWS.PRODUCT_VOTE && !state.productPulse.lockedSteps[PRODUCT_PULSE_STEPS.PRODUCT_VOTE]) {
      return { error: 'Сначала закройте голосование за продукт.' };
    }
    if (view === PRODUCT_PULSE_DASHBOARD_VIEWS.PRICE_COMPARISON && !state.productPulse.lockedSteps[PRODUCT_PULSE_STEPS.BUYER_PRICE]) {
      return { error: 'Сначала закройте оба ценовых вопроса.' };
    }
    state.marketPulse.dashboardFocus = null;
    state.productPulse.dashboardView = view;
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    return { ok: true, dashboardView: view };
  }

  function updateProductPulseSettings(patch = {}) {
    if (typeof patch.enabled === 'boolean') {
      state.productPulse.enabled = patch.enabled;
      if (!patch.enabled) {
        state.productPulse.activeStep = null;
        state.productPulse.startedAt = null;
        state.productPulse.dashboardView = null;
        updateSelectedProduct(PRODUCT_PULSE_CONFIG.defaultProductId, 'none');
      }
    }
    return publicProductPulseForTeacher();
  }

  function startMarketPulse(phase, pollStep = MARKET_PULSE_STEPS.ASSOCIATION) {
    if (!state.marketPulse.enabled) return { error: 'Опрос отключен для занятия.' };
    if (!Object.values(MARKET_PULSE_PHASES).includes(phase)) return { error: 'Неизвестная фаза опроса.' };
    const step = normalizeMarketPulseStep(pollStep);
    if (state.productPulse.activeStep) {
      return { error: 'Сначала закройте текущий шаг выбора продукта.' };
    }
    if (phase === MARKET_PULSE_PHASES.PRE_GAME && state.phase !== PHASES.LOBBY) {
      return { error: 'Входной опрос можно запускать только в лобби.' };
    }
    if (phase === MARKET_PULSE_PHASES.POST_GAME && ![PHASES.RESULT, PHASES.GAME_OVER].includes(state.phase)) {
      return { error: 'Финальный опрос запускается после завершенного раунда.' };
    }
    if (state.marketPulse.activeStep) {
      return { error: 'Сначала закройте текущий мини-опрос.' };
    }
    if (state.marketPulse.lockedSteps?.[phase]?.[step]) {
      return { error: 'Этот мини-опрос уже закрыт.' };
    }
    if (
      step === MARKET_PULSE_STEPS.EMOTION
      && !state.marketPulse.lockedSteps?.[phase]?.[MARKET_PULSE_STEPS.ASSOCIATION]
    ) {
      return { error: 'Сначала закройте мини-опрос про ассоциации.' };
    }

    state.marketPulse.activePhase = phase;
    state.productPulse.dashboardView = null;
    state.marketPulse.activeStep = step;
    state.marketPulse.startedAt = now();
    state.marketPulse.dashboardFocus = null;
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    return {
      ok: true,
      activePhase: phase,
      activeStep: step,
      status: marketPulseStatus(state.marketPulse)
    };
  }

  function closeMarketPulse() {
    const closedPhase = state.marketPulse.activePhase;
    const closedStep = state.marketPulse.activeStep;
    if (closedPhase && closedStep) {
      state.marketPulse.lockedSteps[closedPhase][closedStep] = true;
    }
    state.marketPulse.activeStep = null;
    if (closedStep === MARKET_PULSE_STEPS.EMOTION || !closedPhase) {
      state.marketPulse.activePhase = null;
    }
    state.marketPulse.startedAt = null;
    return {
      ok: true,
      closedPhase,
      closedStep,
      status: marketPulseStatus(state.marketPulse)
    };
  }

  function updateMarketPulseSettings(patch = {}) {
    if (typeof patch.enabled === 'boolean') {
      state.marketPulse.enabled = patch.enabled;
      if (!patch.enabled) {
        state.marketPulse.activePhase = null;
        state.marketPulse.activeStep = null;
        state.marketPulse.startedAt = null;
        state.marketPulse.dashboardFocus = null;
      }
    }
    if (typeof patch.freeTextEnabled === 'boolean') {
      state.marketPulse.freeTextEnabled = patch.freeTextEnabled;
    }
    if (typeof patch.showCustomOnDashboard === 'boolean') {
      state.marketPulse.showCustomOnDashboard = patch.showCustomOnDashboard;
    }
    return publicMarketPulseForTeacher();
  }

  function updateMarketPulseDashboardFocus(payload = {}) {
    const surveyPhase = payload.surveyPhase;
    const pollStep = normalizeMarketPulseStep(payload.pollStep);
    if (!Object.values(MARKET_PULSE_PHASES).includes(surveyPhase)) return { error: 'Неизвестная фаза опроса.' };
    const isActiveStep = state.marketPulse.activePhase === surveyPhase && state.marketPulse.activeStep === pollStep;
    const isLocked = Boolean(state.marketPulse.lockedSteps?.[surveyPhase]?.[pollStep]);
    if (isActiveStep || !isLocked) {
      return { error: 'Этот блок можно показать после закрытия мини-опроса.' };
    }

    state.productPulse.dashboardView = null;
    state.marketPulse.dashboardFocus = {
      surveyPhase,
      pollStep,
      updatedAt: now()
    };
    state.dashboardView = DASHBOARD_VIEWS.SUMMARY;
    return { ok: true, dashboardFocus: state.marketPulse.dashboardFocus };
  }

  function createMarketPulseResponse(playerId, payload = {}) {
    const phase = state.marketPulse.activePhase;
    const step = state.marketPulse.activeStep;
    const player = state.players[playerId];
    if (!player) return { error: 'Игрок не найден.' };
    if (!state.marketPulse.enabled || !phase || !step) return { error: 'Опрос сейчас закрыт.' };
    if (payload.surveyPhase && payload.surveyPhase !== phase) return { error: 'Эта фаза опроса уже закрыта.' };
    if (payload.pollStep && normalizeMarketPulseStep(payload.pollStep) !== step) {
      return { error: 'Этот мини-опрос уже закрыт.' };
    }

    const previous = marketPulseResponseForPlayer(playerId, phase);
    if (marketPulseStepCompleted(previous, step)) {
      return { error: 'Ответ уже сохранен.' };
    }

    const associationSelectedIds = step === MARKET_PULSE_STEPS.ASSOCIATION
      ? normalizeAssociationSelection(payload.associationSelectedIds)
      : (previous?.associationSelectedIds || []);
    const emotionSelectedId = step === MARKET_PULSE_STEPS.EMOTION
      ? normalizeEmotionSelection(payload.emotionSelectedId)
      : (previous?.emotionSelectedId || null);
    const customLimit = MARKET_PULSE_CONFIG.customTextMaxLength;
    const associationCustomRaw = step === MARKET_PULSE_STEPS.ASSOCIATION && state.marketPulse.freeTextEnabled
      ? cleanSurveyText(payload.associationCustomText, customLimit)
      : (previous?.associationCustomRaw || '');
    const emotionCustomRaw = step === MARKET_PULSE_STEPS.EMOTION && state.marketPulse.freeTextEnabled
      ? cleanSurveyText(payload.emotionCustomText, customLimit)
      : (previous?.emotionCustomRaw || '');

    if (step === MARKET_PULSE_STEPS.ASSOCIATION && associationSelectedIds.length === 0 && !associationCustomRaw) {
      return { error: 'Выбери хотя бы одну ассоциацию или напиши свое слово.' };
    }
    if (step === MARKET_PULSE_STEPS.EMOTION && !emotionSelectedId && !emotionCustomRaw) {
      return { error: 'Выбери чувство или напиши свое.' };
    }

    const submittedAt = now();
    const response = {
      surveyId: previous?.surveyId || `${state.sessionId}:${phase}:${playerId}`,
      surveyPhase: phase,
      sessionId: state.sessionId,
      playerId,
      playerName: player.name,
      ageGroup: previous?.ageGroup || 'unknown',
      startedAtTimestamp: previous?.startedAtTimestamp || state.marketPulse.startedAt || submittedAt,
      submittedAtTimestamp: submittedAt,
      pollStep: step,
      pollSequenceIndex: step === MARKET_PULSE_STEPS.EMOTION ? 2 : 1,
      completed: step === MARKET_PULSE_STEPS.EMOTION ? Boolean(previous?.associationCompleted) : Boolean(previous?.emotionCompleted),
      associationCompleted: step === MARKET_PULSE_STEPS.ASSOCIATION ? true : Boolean(previous?.associationCompleted),
      associationStartedAtTimestamp: previous?.associationStartedAtTimestamp || (step === MARKET_PULSE_STEPS.ASSOCIATION ? state.marketPulse.startedAt || submittedAt : null),
      associationSubmittedAtTimestamp: step === MARKET_PULSE_STEPS.ASSOCIATION ? submittedAt : previous?.associationSubmittedAtTimestamp || null,
      associationSelectedIds,
      associationCustomRaw,
      associationCustomPublic: step === MARKET_PULSE_STEPS.ASSOCIATION
        ? (associationCustomRaw ? '' : '')
        : previous?.associationCustomPublic || '',
      associationCustomStatus: step === MARKET_PULSE_STEPS.ASSOCIATION
        ? (associationCustomRaw ? 'free_text_pending' : 'none')
        : previous?.associationCustomStatus || 'none',
      associationCustomModerationReason: step === MARKET_PULSE_STEPS.ASSOCIATION
        ? (associationCustomRaw ? 'Ответ отправлен на проверку.' : '')
        : previous?.associationCustomModerationReason || '',
      associationCustomAiUnavailable: step === MARKET_PULSE_STEPS.ASSOCIATION
        ? false
        : Boolean(previous?.associationCustomAiUnavailable),
      emotionCompleted: step === MARKET_PULSE_STEPS.EMOTION ? true : Boolean(previous?.emotionCompleted),
      emotionStartedAtTimestamp: previous?.emotionStartedAtTimestamp || (step === MARKET_PULSE_STEPS.EMOTION ? state.marketPulse.startedAt || submittedAt : null),
      emotionSubmittedAtTimestamp: step === MARKET_PULSE_STEPS.EMOTION ? submittedAt : previous?.emotionSubmittedAtTimestamp || null,
      emotionSelectedId,
      emotionCustomRaw,
      emotionCustomPublic: step === MARKET_PULSE_STEPS.EMOTION
        ? (emotionCustomRaw ? '' : '')
        : previous?.emotionCustomPublic || '',
      emotionCustomStatus: step === MARKET_PULSE_STEPS.EMOTION
        ? (emotionCustomRaw ? 'free_text_pending' : 'none')
        : previous?.emotionCustomStatus || 'none',
      emotionCustomModerationReason: step === MARKET_PULSE_STEPS.EMOTION
        ? (emotionCustomRaw ? 'Ответ отправлен на проверку.' : '')
        : previous?.emotionCustomModerationReason || '',
      emotionCustomAiUnavailable: step === MARKET_PULSE_STEPS.EMOTION
        ? false
        : Boolean(previous?.emotionCustomAiUnavailable),
      aiModelVersion: previous?.aiModelVersion || null,
      aiModerationLatencyMs: previous?.aiModerationLatencyMs || 0,
      facilitatorOverrides: previous?.facilitatorOverrides || {
        association: null,
        emotion: null
      },
      associationSelectedForDiscussion: previous?.associationSelectedForDiscussion || false,
      emotionSelectedForDiscussion: previous?.emotionSelectedForDiscussion || false,
      associationDiscussionUsed: previous?.associationDiscussionUsed || false,
      emotionDiscussionUsed: previous?.emotionDiscussionUsed || false,
      shownOnPublicScreen: false
    };

    state.marketPulse.responses[phase][playerId] = response;

    const pendingModeration = [];
    if (step === MARKET_PULSE_STEPS.ASSOCIATION && associationCustomRaw) {
      pendingModeration.push({ surveyPhase: phase, field: 'association', rawText: associationCustomRaw });
    }
    if (step === MARKET_PULSE_STEPS.EMOTION && emotionCustomRaw) {
      pendingModeration.push({ surveyPhase: phase, field: 'emotion', rawText: emotionCustomRaw });
    }

    return {
      ok: true,
      response,
      pendingModeration
    };
  }

  function submitMarketPulseResponse(playerId, payload = {}) {
    return createMarketPulseResponse(playerId, payload);
  }

  function applyMarketPulseModeration(playerId, surveyPhase, field, moderation = {}) {
    if (!Object.values(MARKET_PULSE_PHASES).includes(surveyPhase)) return { error: 'Неизвестная фаза опроса.' };
    const response = marketPulseResponseForPlayer(playerId, surveyPhase);
    if (!response) return { error: 'Ответ не найден.' };
    const normalizedField = customFieldPrefix(field);
    const rawKey = customRawKey(normalizedField);
    const rawText = response[rawKey];
    if (!rawText) return { ok: true, skipped: true };
    if (moderation.rawText && moderation.rawText !== rawText) return { ok: true, skipped: true, stale: true };

    const status = normalizeModerationStatus(moderation.status);
    const publicText = MARKET_PULSE_PUBLIC_CUSTOM_STATUSES.has(status)
      ? cleanSurveyText(moderation.publicText || rawText, 40)
      : '';
    response[customStatusKey(normalizedField)] = normalizeMarketPulseCustomStatus(status);
    response[customPublicKey(normalizedField)] = publicText;
    response[customReasonKey(normalizedField)] = cleanSurveyText(
      moderation.reason || (status === 'hidden' ? 'Ответ скрыт для общего экрана.' : 'Проверено.'),
      140
    );
    response[customAiUnavailableKey(normalizedField)] = Boolean(moderation.aiUnavailable);
    response.aiModelVersion = moderation.model || response.aiModelVersion;
    response.aiModerationLatencyMs = Number(response.aiModerationLatencyMs || 0) + Math.max(0, Number(moderation.latencyMs || 0));

    return { ok: true, response };
  }

  function overrideMarketPulseResponse(payload = {}) {
    const surveyPhase = payload.surveyPhase;
    const field = customFieldPrefix(payload.field);
    const playerId = payload.playerId;
    if (!Object.values(MARKET_PULSE_PHASES).includes(surveyPhase)) return { error: 'Неизвестная фаза опроса.' };
    const response = marketPulseResponseForPlayer(playerId, surveyPhase);
    if (!response) return { error: 'Ответ не найден.' };

    const requestedStatus = normalizeModerationStatus(payload.status);
    const nextStatus = requestedStatus === 'free_text_pending' || requestedStatus === 'none'
      ? 'needs_facilitator_review'
      : requestedStatus;
    const rawText = response[customRawKey(field)] || '';
    const publicText = MARKET_PULSE_PUBLIC_CUSTOM_STATUSES.has(nextStatus)
      ? cleanSurveyText(payload.publicText || response[customPublicKey(field)] || rawText, 40)
      : '';

    response[customStatusKey(field)] = nextStatus;
    response[customPublicKey(field)] = publicText;
    response[customReasonKey(field)] = cleanSurveyText(payload.reason || 'Решение ведущего.', 140);
    response[customAiUnavailableKey(field)] = false;
    response.facilitatorOverrides[field] = {
      status: nextStatus,
      publicText,
      updatedAt: now()
    };

    return { ok: true, response };
  }

  function updateMarketPulseDiscussion(payload = {}) {
    const surveyPhase = payload.surveyPhase;
    const field = customFieldPrefix(payload.field);
    const playerId = payload.playerId;
    if (!Object.values(MARKET_PULSE_PHASES).includes(surveyPhase)) return { error: 'Неизвестная фаза опроса.' };
    const response = marketPulseResponseForPlayer(playerId, surveyPhase);
    if (!response) return { error: 'Ответ не найден.' };

    response[selectedForDiscussionKey(field)] = Boolean(payload.selected);
    if (typeof payload.discussionUsed === 'boolean') {
      response[discussionUsedKey(field)] = payload.discussionUsed;
    }
    return { ok: true, response };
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

  function personalResultForPair(pair, playerId, roundNumber) {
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
      roundNumber,
      pairNumber: pair.number,
      pairId: pair.id,
      price: pair.deal?.price ?? null,
      benefit,
      partnerBenefit,
      dealSuccess: Boolean(pair.deal),
      noDealReason: pair.noDealReason || null
    };
  }

  function recordRoundResultsForPlayers(roundResult) {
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
          noDealReason: deal ? null : 'market_no_deal'
        });
      }
      return;
    }

    for (const pair of roundResult.pairs || []) {
      for (const playerId of [pair.buyer?.id, pair.seller?.id].filter(Boolean)) {
        const personalResult = personalResultForPair(pair, playerId, roundResult.roundNumber);
        if (personalResult) recordPlayerRoundResult(personalResult);
      }
    }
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
    state.tradeSchedule = null;
    state.isPaused = false;
    state.timerEndsAt = null;
    state.pausedRemainingMs = null;
    for (const player of Object.values(state.players)) {
      resetRoundPlayer(player);
      resetPlayerSessionProgress(player);
    }
    syncMatchFillBot();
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

  function updateDashboardView(view, chart = 1) {
    if (!Object.values(DASHBOARD_VIEWS).includes(view)) return state.dashboardView;
    const discussion = [DASHBOARD_VIEWS.LESSON, DASHBOARD_VIEWS.COMPARISON, DASHBOARD_VIEWS.EXPERIMENTS].includes(view);
    if (discussion && (state.phase === PHASES.DECISION || state.productPulse.activeStep || state.marketPulse.activeStep)) return state.dashboardView;
    if (view === DASHBOARD_VIEWS.LESSON) {
      if (!state.history.length) return state.dashboardView;
      const selection = chart === 1 ? {kind:'overview'} : chart;
      if (activeScenario().division) {
        if (chart !== 1) return state.dashboardView;
      } else {
        const slide = reviewSlide(state.history,activeScenario().order,selection);
        if (!slide) return state.dashboardView;
        state.reviewSelection = {kind:slide.kind, page:slide.page};
      }
    }
    if (view === DASHBOARD_VIEWS.COMPARISON && !Object.keys(lessonState().comparison).length) return state.dashboardView;
    if (view === DASHBOARD_VIEWS.EXPERIMENTS) {
      if (!Number.isInteger(chart) || chart < 1 || chart > 6 || !Object.keys(lessonState().intro).length) return state.dashboardView;
      state.introChart = chart;
    }
    if (discussion || view === DASHBOARD_VIEWS.SUMMARY) {
      state.productPulse.dashboardView = null;
      state.marketPulse.dashboardFocus = null;
    }
    state.dashboardView = view;
    return state.dashboardView;
  }

  function updateDashboardAnalyticsView(view) {
    state.dashboardAnalyticsView = view === 'advanced' ? 'advanced' : 'simple';
    return state.dashboardAnalyticsView;
  }

  function start() {
    if (state.phase !== PHASES.LOBBY) return { error: 'Сценарий уже запущен.' };
    syncMatchFillBot();
    if (state.playerOrder.length % 2 !== 0) return { error: 'Не удалось подобрать бота для пары.' };
    if (state.playerOrder.length < 2) return { error: 'Для сценария нужна хотя бы одна пара игроков.' };
    if (state.productPulse.activeStep) return { error: 'Сначала закройте текущий шаг выбора продукта.' };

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
    if (scenario.shufflePairs && !scenario.division) {
      state.tradeSchedule = tradingSchedule(
        shuffleItems(state.round.pairs, random),
        Math.max(...state.settingsConfig.options.roundsTotal)
      );
    }
    state.phase = PHASES.DECISION;
    if (state.marketPulse.activePhase === MARKET_PULSE_PHASES.PRE_GAME) {
      state.marketPulse.activePhase = null;
      state.marketPulse.activeStep = null;
      state.marketPulse.startedAt = null;
    }
    updateDashboardView(DASHBOARD_VIEWS.SUMMARY);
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

    if (scenario.division && (!Number.isInteger(price) || price < 0 || price > 100)) {
      return { error: 'Выберите целое число монет от 0 до 100.' };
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
    if (scenario.key === 'dictator') {
      pair.deal = { price:normalizedPrice, proposedBy:playerId, acceptedBy:null, finishedAt:now() };
      pair.status = 'deal';
      pair.currentOffer = null;
      if (allPairsSettled(state.round)) finishRound('all_pairs_done');
      return {ok:true, pairId:pair.id, deal:computeDeal(pair,normalizedPrice)};
    }
    pair.status = 'offer_pending';

    return {
      ok: true,
      offer: publicOffer(offer, state.players),
      dealPreview: computeDeal(pair, normalizedPrice)
    };
  }

  // The balance spans trading scenarios. Only a confirmed trade changes it.
  function creditBenefits({ buyerId, sellerId }, { buyerBenefit, sellerBenefit }) {
    if (activeScenario().division) return;
    state.players[buyerId].walletBalance += buyerBenefit;
    state.players[sellerId].walletBalance += sellerBenefit;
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
    creditBenefits(pair, deal);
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
    const settledDeal = publicMarketDeal(deal, state.players);
    creditBenefits(deal, settledDeal);

    let finished = null;
    const possibleDeals = marketPossibleStats(state.round).possibleDeals;
    if (state.round.deals.length >= possibleDeals) {
      finished = finishRound('all_market_done');
    }

    return {
      ok: true,
      deal: settledDeal,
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
    recordRoundResultsForPlayers(result);
    state.round.result = result;
    state.history.push(result);
    state.lessonRounds ??= {};
    const order = activeScenario().order;
    // A replay replaces the previous run only when its first round is recorded.
    if (state.roundNumber === 1 || !state.lessonRounds[order]) state.lessonRounds[order] = [];
    state.lessonRounds[order].push(summarizeLessonRound(result, state.round.startedAt));
    // Commit the last result and the scenario completion in the same snapshot.
    state.phase = state.roundNumber >= state.settings.roundsTotal ? PHASES.GAME_OVER : PHASES.RESULT;
    state.timerEndsAt = null;
    state.isPaused = false;
    state.pausedRemainingMs = null;
    return { ok: true, result };
  }

  function nextRound() {
    if (state.phase !== PHASES.RESULT) return { error: 'Сначала завершите текущий раунд.' };
    updateDashboardView(DASHBOARD_VIEWS.SUMMARY);
    if (state.roundNumber >= state.settings.roundsTotal) {
      state.phase = PHASES.GAME_OVER;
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
          previousRound,
          state.tradeSchedule?.[state.roundNumber - 1]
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
          botNameBase: player.botNameBase || null,
          botDisplayName: player.botDisplayName || null,
          botNamePoolVersion: player.botNamePoolVersion || null,
          botType: player.botType || null,
          botProfile: player.botProfile || null,
          botGenerationReason: player.botGenerationReason || null,
          botRemovalReason: player.botRemovalReason || null,
          botRemovalPending: Boolean(player.botRemovalPending),
          virtualLabel: player.isBot ? (player.botDisplayName || player.name) : null,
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

  function selectedAssociationLabels(ids = []) {
    return ids.map((id) => MARKET_PULSE_ASSOCIATION_LABELS.get(id) || id).filter(Boolean);
  }

  function selectedEmotionLabel(id) {
    return id ? MARKET_PULSE_EMOTION_LABELS.get(id) || id : null;
  }

  function publicCustomField(response, field) {
    const prefix = customFieldPrefix(field);
    return {
      raw: response[customRawKey(prefix)] || '',
      publicText: response[customPublicKey(prefix)] || '',
      status: response[customStatusKey(prefix)] || 'none',
      reason: response[customReasonKey(prefix)] || '',
      aiUnavailable: Boolean(response[customAiUnavailableKey(prefix)]),
      selectedForDiscussion: Boolean(response[selectedForDiscussionKey(prefix)]),
      discussionUsed: Boolean(response[discussionUsedKey(prefix)]),
      facilitatorOverride: response.facilitatorOverrides?.[prefix] || null
    };
  }

  function publicMarketPulseResponseForTeacher(response, index) {
    return {
      surveyId: response.surveyId,
      surveyPhase: response.surveyPhase,
      surveyPhaseLabel: marketPulsePhaseLabel(response.surveyPhase),
      sessionId: response.sessionId,
      playerId: response.playerId,
      playerLabel: `Игрок ${index + 1}`,
      playerName: response.playerName,
      ageGroup: response.ageGroup,
      startedAtTimestamp: response.startedAtTimestamp,
      submittedAtTimestamp: response.submittedAtTimestamp,
      completed: response.completed,
      pollStep: response.pollStep,
      pollSequenceIndex: response.pollSequenceIndex,
      associationCompleted: Boolean(response.associationCompleted),
      associationSubmittedAtTimestamp: response.associationSubmittedAtTimestamp || null,
      associationSelectedIds: response.associationSelectedIds,
      associationSelectedLabels: selectedAssociationLabels(response.associationSelectedIds),
      associationCustom: publicCustomField(response, 'association'),
      emotionCompleted: Boolean(response.emotionCompleted),
      emotionSubmittedAtTimestamp: response.emotionSubmittedAtTimestamp || null,
      emotionSelectedId: response.emotionSelectedId,
      emotionSelectedLabel: selectedEmotionLabel(response.emotionSelectedId),
      emotionCustom: publicCustomField(response, 'emotion'),
      aiModelVersion: response.aiModelVersion,
      aiModerationLatencyMs: response.aiModerationLatencyMs,
      shownOnPublicScreen: Boolean(
        shouldShowCustomResponse(response, 'association', state.marketPulse)
        || shouldShowCustomResponse(response, 'emotion', state.marketPulse)
      )
    };
  }

  function publicMarketPulseResponseForPlayer(response) {
    if (!response) return null;
    return {
      surveyPhase: response.surveyPhase,
      completed: response.completed,
      pollStep: response.pollStep,
      submittedAtTimestamp: response.submittedAtTimestamp,
      associationCompleted: Boolean(response.associationCompleted),
      associationSubmittedAtTimestamp: response.associationSubmittedAtTimestamp || null,
      associationSelectedIds: response.associationSelectedIds,
      associationCustomStatus: response.associationCustomStatus,
      emotionCompleted: Boolean(response.emotionCompleted),
      emotionSubmittedAtTimestamp: response.emotionSubmittedAtTimestamp || null,
      emotionSelectedId: response.emotionSelectedId,
      emotionCustomStatus: response.emotionCustomStatus
    };
  }

  function publicMarketPulseBase() {
    const aggregates = marketPulseAggregates(state.marketPulse, humanPlayerCount());
    return {
      enabled: state.marketPulse.enabled,
      freeTextEnabled: state.marketPulse.freeTextEnabled,
      showCustomOnDashboard: state.marketPulse.showCustomOnDashboard,
      activePhase: state.marketPulse.activePhase,
      activeStep: state.marketPulse.activeStep,
      dashboardFocus: state.marketPulse.dashboardFocus,
      activeStatus: marketPulseStatus(state.marketPulse),
      startedAt: state.marketPulse.startedAt,
      lockedSteps: state.marketPulse.lockedSteps,
      config: publicMarketPulseConfig(),
      aggregates,
      hasAnyResponses: aggregates.totalResponses > 0,
      phases: MARKET_PULSE_PHASES,
      steps: MARKET_PULSE_STEPS,
      statuses: MARKET_PULSE_STATUSES
    };
  }

  function publicMarketPulseForTeacher() {
    const responses = [
      ...marketPulseResponsesForPhase(state.marketPulse, MARKET_PULSE_PHASES.PRE_GAME),
      ...marketPulseResponsesForPhase(state.marketPulse, MARKET_PULSE_PHASES.POST_GAME)
    ].sort((left, right) => left.submittedAtTimestamp - right.submittedAtTimestamp);
    return {
      ...publicMarketPulseBase(),
      responses: responses.map(publicMarketPulseResponseForTeacher)
    };
  }

  function publicMarketPulseForDashboard() {
    const pulse = publicMarketPulseBase();
    return {
      ...pulse,
      aggregates: hideActiveMarketPulseDistributionForAudience(pulse.aggregates, state.marketPulse)
    };
  }

  function publicMarketPulseForPlayer(playerId) {
    const preResponse = marketPulseResponseForPlayer(playerId, MARKET_PULSE_PHASES.PRE_GAME);
    const postResponse = marketPulseResponseForPlayer(playerId, MARKET_PULSE_PHASES.POST_GAME);
    const currentResponse = state.marketPulse.activePhase
      ? marketPulseResponseForPlayer(playerId, state.marketPulse.activePhase)
      : null;
    const activeStep = state.marketPulse.activeStep;
    const pulse = publicMarketPulseBase();
    return {
      ...pulse,
      aggregates: hideActiveMarketPulseDistributionForAudience(pulse.aggregates, state.marketPulse),
      currentResponse: publicMarketPulseResponseForPlayer(currentResponse),
      submissions: {
        [MARKET_PULSE_PHASES.PRE_GAME]: publicMarketPulseResponseForPlayer(preResponse),
        [MARKET_PULSE_PHASES.POST_GAME]: publicMarketPulseResponseForPlayer(postResponse)
      },
      submitted: Boolean(activeStep && marketPulseStepCompleted(currentResponse, activeStep))
    };
  }

  function publicProductPulseResponseForTeacher(response, index) {
    return {
      playerId: response.playerId,
      playerLabel: `Игрок ${index + 1}`,
      playerName: state.players[response.playerId]?.name || 'Игрок',
      selectedProductIds: response.selectedProductIds || [],
      selectedProductLabels: (response.selectedProductIds || []).map((id) => PRODUCT_PULSE_PRODUCT_LABELS.get(id) || id),
      voteSubmittedAt: response.voteSubmittedAt || null,
      sellerInitialAskPrice: response.sellerInitialAskPrice ?? null,
      sellerInitialAskSubmittedAt: response.sellerInitialAskSubmittedAt || null,
      buyerInitialBidPrice: response.buyerInitialBidPrice ?? null,
      buyerInitialBidSubmittedAt: response.buyerInitialBidSubmittedAt || null
    };
  }

  function publicProductPulseResponseForPlayer(response) {
    if (!response) return null;
    return {
      selectedProductIds: response.selectedProductIds || [],
      voteSubmittedAt: response.voteSubmittedAt || null,
      sellerInitialAskPrice: response.sellerInitialAskPrice ?? null,
      sellerInitialAskSubmittedAt: response.sellerInitialAskSubmittedAt || null,
      buyerInitialBidPrice: response.buyerInitialBidPrice ?? null,
      buyerInitialBidSubmittedAt: response.buyerInitialBidSubmittedAt || null
    };
  }

  function publicProductPulseBase() {
    const aggregates = productPulseAggregates(state.productPulse, humanPlayerCount(), activeScenario().division ? [] : state.history);
    const selectedProduct = selectedProductFromPulse(state.productPulse);
    return {
      enabled: state.productPulse.enabled,
      activeStep: state.productPulse.activeStep,
      startedAt: state.productPulse.startedAt,
      dashboardView: state.productPulse.dashboardView,
      selectedProduct: state.productPulse.selectedProductId ? selectedProduct : null,
      defaultProduct: selectedProduct,
      tiebreakRequired: state.productPulse.tiebreakRequired,
      tiebreakProducts: (state.productPulse.tiebreakProductIds || []).map((id) => ({
        ...(PRODUCT_PULSE_PRODUCTS_BY_ID.get(id) || { id, label: PRODUCT_PULSE_PRODUCT_LABELS.get(id) || id })
      })),
      tiebreakMethod: state.productPulse.tiebreakMethod,
      lockedSteps: state.productPulse.lockedSteps,
      config: publicProductPulseConfig(),
      aggregates,
      hasAnyResponses: aggregates.voteSubmitted > 0 || aggregates.sellerPriceSubmitted > 0 || aggregates.buyerPriceSubmitted > 0,
      steps: PRODUCT_PULSE_STEPS,
      dashboardViews: PRODUCT_PULSE_DASHBOARD_VIEWS
    };
  }

  function publicProductPulseForTeacher() {
    const responses = productPulseResponseList(state.productPulse)
      .sort((left, right) => (left.voteSubmittedAt || 0) - (right.voteSubmittedAt || 0));
    return {
      ...publicProductPulseBase(),
      responses: responses.map(publicProductPulseResponseForTeacher)
    };
  }

  function publicProductPulseForDashboard() {
    const pulse = publicProductPulseBase();
    if (state.productPulse.activeStep === PRODUCT_PULSE_STEPS.PRODUCT_VOTE) {
      return {
        ...pulse,
        aggregates: {
          ...pulse.aggregates,
          productVoteDistribution: []
        }
      };
    }
    if (
      state.productPulse.activeStep === PRODUCT_PULSE_STEPS.SELLER_PRICE
      || state.productPulse.activeStep === PRODUCT_PULSE_STEPS.BUYER_PRICE
    ) {
      return {
        ...pulse,
        aggregates: {
          ...pulse.aggregates,
          sellerPriceStats: productPulsePriceStats([]),
          buyerPriceStats: productPulsePriceStats([]),
          initialBuyerSellerGap: null
        }
      };
    }
    return pulse;
  }

  function publicProductPulseForPlayer(playerId) {
    const response = productPulseResponseForPlayer(playerId);
    const activeStep = state.productPulse.activeStep;
    const pulse = publicProductPulseBase();
    let aggregates;
    if (state.dashboardView === DASHBOARD_VIEWS.SUMMARY && state.phase !== PHASES.DECISION &&
        !activeStep && !state.marketPulse.activeStep) {
      const {expectedCount, voteSubmitted, productVoteDistribution, completedPriceQuestions,
        sellerPriceStats, buyerPriceStats, initialBuyerSellerGap, dealPriceStats} = pulse.aggregates;
      if (pulse.dashboardView === PRODUCT_PULSE_DASHBOARD_VIEWS.PRODUCT_VOTE) {
        aggregates = {expectedCount, voteSubmitted, productVoteDistribution};
      } else if (pulse.dashboardView === PRODUCT_PULSE_DASHBOARD_VIEWS.PRICE_COMPARISON) {
        aggregates = {expectedCount, completedPriceQuestions, sellerPriceStats, buyerPriceStats,
          initialBuyerSellerGap, dealPriceStats};
      }
    }
    return {
      ...pulse,
      aggregates,
      currentResponse: publicProductPulseResponseForPlayer(response),
      submitted: Boolean(
        activeStep === PRODUCT_PULSE_STEPS.PRODUCT_VOTE
          ? response?.voteSubmittedAt
          : activeStep === PRODUCT_PULSE_STEPS.SELLER_PRICE
            ? Number.isFinite(response?.sellerInitialAskPrice)
            : activeStep === PRODUCT_PULSE_STEPS.BUYER_PRICE
              ? Number.isFinite(response?.buyerInitialBidPrice)
              : false
      )
    };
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
      ...(state.dashboardView === DASHBOARD_VIEWS.LESSON && !scenario.division && state.reviewSelection
        ? {review:reviewSlide(state.history, scenario.order, state.reviewSelection)} : {}),
      dashboardAnalyticsView: state.dashboardAnalyticsView,
      dashboardViews: DASHBOARD_VIEWS,
      sessionId: state.sessionId,
      roundNumber: state.roundNumber,
      settings: state.settings,
      settingsControls: publicSettingsControls(state.settingsConfig),
      playerCount: state.playerOrder.length,
      humanPlayerCount: classroomHumanCount(),
      botCount: Object.values(state.players).filter((player) => player.isBot).length,
      matchFillBotActive: Boolean(matchFillBot()),
      aiPartnerEnabled: state.aiPartnerEnabled && !scenario.division,
      matchFillBotName: matchFillBot()?.botDisplayName || matchFillBot()?.name || null,
      connectedCount: Object.values(state.players).filter((player) => player.connected).length,
      isPaused: state.isPaused,
      timerEndsAt: state.timerEndsAt,
      pausedRemainingMs: state.pausedRemainingMs,
      progress: getRoundProgress(),
      history: state.history,
      marketPulse: publicMarketPulseBase(),
      productPulse: publicProductPulseBase()
    };
  }

  function setIntroBots(enabled) {
    if (typeof enabled !== 'boolean') return {error:'Укажите, учитывать ли пары с ботами.'};
    state.includeIntroBots = enabled;
    return {ok:true};
  }

  function lessonState() {
    const rounds = state.lessonRounds || {};
    const intro = {};
    for (const {key,order} of Object.values(experiments)) {
      if (rounds[order]) intro[key]=divisionStats(rounds[order], state.includeIntroBots !== false);
    }
    return {
      discussionRounds: state.history.length ? rounds[activeScenario().order] || [] : [],
      intro,
      introChart: state.introChart ?? 1,
      includeIntroBots: state.includeIntroBots !== false,
      comparison: lessonComparison(Object.fromEntries(Object.entries(rounds).filter(([id])=>Number(id)>=1)))
    };
  }

  function publicStateForTeacher() {
    const scenario = activeScenario();
    const market = summarizeMarket(state.round, state.players);
    return {
      ...basePublicState(),
      ...lessonState(),
      reviewRoster: reviewPlayers(state.history),
      marketPulse: publicMarketPulseForTeacher(),
      productPulse: publicProductPulseForTeacher(),
      players: publicPlayers().map(player => ({
        ...player,
        walletBalance: state.players[player.id].walletBalance
      })),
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
    if (activeScenario().division) {
      const base = basePublicState();
      return {...base, history:[], players:[], pairs:[], ...lessonState(), discussionRounds:[],
        progress:{totalPairs:base.progress.totalPairs,settledPairs:base.progress.settledPairs},
        marketPulse:publicMarketPulseForDashboard(), productPulse:publicProductPulseForDashboard()};
    }
    const market = summarizeMarket(state.round, state.players);
    return {
      ...basePublicState(),
      ...lessonState(),
      marketPulse: publicMarketPulseForDashboard(),
      productPulse: publicProductPulseForDashboard(),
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

  // Send only the material currently on the projector. Division games never
  // expose individual offers, even after the last round.
  function discussionForPlayer() {
    if (state.phase === PHASES.DECISION || state.productPulse.activeStep || state.marketPulse.activeStep) return {};
    const scenario = activeScenario();
    switch (state.dashboardView) {
      case DASHBOARD_VIEWS.LESSON: {
        const {intro, discussionRounds, includeIntroBots} = lessonState();
        if (scenario.division) return {intro: {[scenario.key]: intro[scenario.key]}, includeIntroBots};
        return {discussionRounds: discussionRounds.map(round => round.pairs ? {
          ...round, pairs: round.pairs.map(({number, group, buyer, seller, outcome, possible}) =>
            ({number, group, buyer, seller, outcome, possible}))
        } : round)};
      }
      case DASHBOARD_VIEWS.EXPERIMENTS: {
        const {intro, introChart, includeIntroBots} = lessonState();
        return {intro, introChart, includeIntroBots};
      }
      case DASHBOARD_VIEWS.COMPARISON:
        return {comparison: lessonState().comparison};
      case DASHBOARD_VIEWS.SUMMARY:
        if (!scenario.training && !scenario.division && state.round?.result &&
            state.dashboardAnalyticsView === 'advanced' && !state.productPulse.dashboardView && !state.marketPulse.dashboardFocus) {
          return {players: publicPlayers().map(({id, name, isBot}) => ({id, name, isBot}))};
        }
    }
    return {};
  }

  function publicStateForPlayer(playerId) {
    const player = state.players[playerId] || null;
    const pair = getPairByPlayer(state.round, playerId);
    const partnerId = getPartnerId(pair, playerId);
    const partner = partnerId ? state.players[partnerId] : null;
    const market = publicMarketForPlayer(state.round, playerId, state.players);
    if (activeScenario().division) {
      return {
        ...basePublicState(), ...discussionForPlayer(), progress:{}, history:[], marketPulse:publicMarketPulseForPlayer(playerId),
        productPulse:publicProductPulseForPlayer(playerId),
        me:player ? {playerId, name:player.name, role:player.role, connected:player.connected,
          botPartner:Boolean(partner?.isBot)} : null,
        pair:pair ? {status:pair.status, noDealReason:pair.noDealReason,
          share:pair.offers[0]?.price ?? null} : null
      };
    }

    return {
      ...basePublicState(), ...discussionForPlayer(),
      marketPulse: publicMarketPulseForPlayer(playerId),
      productPulse: publicProductPulseForPlayer(playerId),
      me: player
        ? {
            playerId: player.id,
            name: player.name,
            walletBalance: player.walletBalance,
            connected: player.connected,
            role: player.role,
            pairId: player.pairId,
            pairNumber: pair?.number || null,
            partner: partner
              ? {
                  id: partner.id,
                  name: partner.name,
                  role: partner.role,
                  connected: partner.connected,
                  isBot: Boolean(partner.isBot),
                  botNameBase: partner.botNameBase || null,
                  botDisplayName: partner.botDisplayName || null,
                  botNamePoolVersion: partner.botNamePoolVersion || null,
                  botType: partner.botType || null,
                  virtualLabel: partner.isBot ? (partner.botDisplayName || partner.name) : null
                }
              : null,
            lastResult: player.lastResult,
            history: player.history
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
    snapshot: () => structuredClone(state),
    restore: (snapshot) => {
      state = structuredClone(snapshot);
      for (const player of Object.values(state.players)) player.walletBalance ??= 0;
      syncMatchFillBot();
    },
    acceptOffer,
    acceptMarketOffer,
    addOrReconnectPlayer,
    setAiPartner,
    applyMarketPulseModeration,
    closeMarketPulse,
    finishRound,
    logContext,
    markDisconnected,
    maybeExpireRound,
    nextRound,
    overrideMarketPulseResponse,
    publicStateForDashboard,
    publicStateForPlayer,
    publicStateForTeacher,
    postMarketOffer,
    rejectOffer,
    reloadSettingsFromFile,
    removePlayers,
    reset,
    selectScenario,
    selectProductPulseProduct,
    setPause,
    closeProductPulseStep,
    startProductPriceQuestion,
    startProductVote,
    startMarketPulse,
    submitProductPulseResponse,
    submitMarketPulseResponse,
    start,
    submitOffer,
    togglePause,
    updateDashboardAnalyticsView,
    setIntroBots,
    updateDashboardView,
    updateMarketPulseDashboardFocus,
    updateMarketPulseDiscussion,
    updateMarketPulseSettings,
    updateProductPulseDashboardView,
    updateProductPulseSettings,
    updateSettings
  };
}

export {
  BOT_NAME_BASE_POOL,
  BOT_NAME_POOL_VERSION,
  DASHBOARD_VIEWS,
  DEFAULT_SCENARIO,
  MARKET_PULSE_PHASES,
  MARKET_PULSE_STEPS,
  PRODUCT_PULSE_DASHBOARD_VIEWS,
  PRODUCT_PULSE_STEPS,
  PHASES,
  SCENARIOS,
  botDisplayNameFromBase,
  normalizeSettings,
  normalizeSettingsConfig
};
