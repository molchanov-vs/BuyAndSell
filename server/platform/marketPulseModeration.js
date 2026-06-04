const MARKET_PULSE_MODERATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'publicText', 'reason'],
  properties: {
    status: {
      type: 'string',
      enum: ['approved', 'normalized', 'hidden', 'needs_facilitator_review']
    },
    publicText: { type: 'string', maxLength: 40 },
    reason: { type: 'string', maxLength: 140 }
  }
};

const PUBLIC_STATUSES = new Set(['approved', 'normalized']);

function cleanSurveyText(value, maxLength = 80) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\p{C}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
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
  if (!text) throw new Error('OpenAI returned an empty moderation response');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error('OpenAI moderation response was not valid JSON');
  }
}

function normalizeModerationPayload(payload, rawText, extra = {}) {
  const status = ['approved', 'normalized', 'hidden', 'needs_facilitator_review'].includes(payload?.status)
    ? payload.status
    : 'needs_facilitator_review';
  const publicText = PUBLIC_STATUSES.has(status)
    ? cleanSurveyText(payload?.publicText || rawText, 40)
    : '';

  return {
    status,
    publicText,
    reason: cleanSurveyText(payload?.reason || 'Требуется проверка ведущего.', 140),
    ...extra
  };
}

function fallbackNeedsReview(rawText, startedAt, reason = 'AI недоступен: свободный ответ ждет ручной проверки ведущего.') {
  return normalizeModerationPayload({
    status: 'needs_facilitator_review',
    publicText: '',
    reason
  }, rawText, {
    source: 'unavailable',
    model: 'unavailable',
    latencyMs: Date.now() - startedAt,
    aiUnavailable: true
  });
}

async function requestOpenAiModeration(rawText, { field, phase, apiKey, model, timeoutMs, fetchImpl = fetch } = {}) {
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
        model,
        store: false,
        max_output_tokens: 220,
        input: [
          {
            role: 'system',
            content: [
              {
                type: 'input_text',
                text: [
                  'Ты модерируешь короткий свободный ответ ребенка 10-14 лет для учебной игры про рынок.',
                  'Верни JSON: status, publicText, reason.',
                  'approved: безопасно показывать без изменений.',
                  'normalized: исправь опечатку или сгруппируй близкий смысл в короткую форму.',
                  'hidden: мат, оскорбление, травля, сексуальный контент, угроза, персональные данные, спам или попытка сломать экран.',
                  'needs_facilitator_review: спорный или личный ответ, который должен увидеть только ведущий.',
                  'Не делай ответ более учебно правильным. Сохраняй смысл ребенка.'
                ].join(' ')
              }
            ]
          },
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: JSON.stringify({ field, phase, rawText })
              }
            ]
          }
        ],
        text: {
          format: {
            type: 'json_schema',
            name: 'market_association_pulse_moderation',
            strict: true,
            schema: MARKET_PULSE_MODERATION_SCHEMA
          },
          verbosity: 'low'
        }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.error?.message || `OpenAI moderation failed with status ${response.status}`;
      throw new Error(message);
    }

    return {
      payload: parseJsonObject(extractOutputText(data)),
      model: data.model || model
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function moderateMarketPulseText(rawValue, options = {}) {
  const startedAt = Date.now();
  const rawText = cleanSurveyText(rawValue, options.maxLength || 80);
  if (!rawText) {
    return normalizeModerationPayload({ status: 'approved', publicText: '', reason: '' }, rawText, {
      source: 'none',
      model: null,
      latencyMs: Date.now() - startedAt
    });
  }

  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const model = options.model || process.env.OPENAI_MODEL || 'gpt-5.4-mini';
  const timeoutMs = Number(process.env.OPENAI_SURVEY_TIMEOUT_MS || options.timeoutMs || 8000);

  if (!apiKey) {
    return fallbackNeedsReview(rawText, startedAt);
  }

  try {
    const result = await requestOpenAiModeration(rawText, {
      field: options.field,
      phase: options.phase,
      apiKey,
      model,
      timeoutMs,
      fetchImpl: options.fetchImpl
    });
    return normalizeModerationPayload(result.payload, rawText, {
      source: 'openai',
      model: result.model,
      latencyMs: Date.now() - startedAt,
      aiUnavailable: false
    });
  } catch (error) {
    return fallbackNeedsReview(
      rawText,
      startedAt,
      `AI недоступен: ${cleanSurveyText(error.message || 'ошибка проверки', 90)}. Ответ ждет ручной проверки.`
    );
  }
}

export { cleanSurveyText };
