import { fastModel, responseSettings } from '../../platform/openAiModels.js';

const instructions = [
  'Ты участник учебной игры «Купи-продай». Выбери один разрешённый ход.',
  'Цель — заработать за серию раундов. Покупатель зарабатывает limit минус цена, продавец — цена минус limit. Без сделки оба получают 0.',
  'При открытых условиях стремись к справедливому разделу. В закрытых торгах учитывай риск отказа, не считай границы цены лимитом партнёра.',
  'Если есть история этой пары, учитывай взаимность и смену ролей. Встречная цена должна отличаться от полученной.',
  'На рынке accept означает лучшую доступную заявку. Для offer укажи целую цену в диапазоне, для accept и reject верни price=null.'
].join(' ');

const schema = {
  type: 'object', additionalProperties: false, required: ['action', 'price'],
  properties: {
    action: { type: 'string', enum: ['offer', 'accept', 'reject'] },
    price: { type: ['integer', 'null'] }
  }
};

// Build a separate, numeric view. The player's socket payload also includes names,
// IDs, survey answers and other rounds, none of which belong in the prompt.
export function partnerTurn(view) {
  const { me, pair, market } = view;
  if (!me || view.phase !== 'decision' || view.isPaused) return null;
  const buyer = me.role === 'buyer';
  const input = { scenario: view.scenario.order, round: view.roundNumber, role: me.role, actions: [] };
  let key, fallback, offerId;
  if (market) {
    if (market.participant.status !== 'active') return null;
    input.limit = market.participant.value;
    const best = market.availableOffers.find(o => o.canAccept);
    const own = market.ownOffer;
    const { min, max } = market.offerRange;
    input.range = { min, max };
    input.ownPrice = own?.price ?? null;
    input.bestAcceptablePrice = best?.price ?? null;
    input.bids = market.bids.map(o => o.price);
    input.asks = market.asks.map(o => o.price);
    if (best) {
      input.actions.push('accept');
      offerId = best.id;
      fallback = { action: 'accept', price: null };
    }
    // Improve an existing quote towards our limit, never oscillate.
    if (own && buyer) input.range.min = own.price + 1;
    if (own && !buyer) input.range.max = own.price - 1;
    if (input.range.min <= input.range.max) {
      input.actions.push('offer');
      const price = own ? own.price + (buyer ? 1 : -1) : Math.round((min + max) / 2);
      fallback ??= { action: 'offer', price };
    }
    if (!fallback) return null;
    key = [own?.id, best?.id];
  } else {
    if (!pair || !['waiting_offer', 'offer_pending'].includes(pair.status)) return null;
    const incoming = pair.currentOffer;
    if (incoming ? incoming.responderId !== me.playerId
      : pair.firstMoverRole !== 'open' && pair.firstMoverId !== me.playerId) return null;
    input.limit = buyer ? pair.buyerMax : pair.sellerMin;
    if (pair.openData) input.partnerLimit = buyer ? pair.sellerMin : pair.buyerMax;
    input.range = { min: pair.offerRange.min, max: pair.offerRange.max };
    input.incomingPrice = incoming?.price ?? null;
    input.offersLeft = pair.maxOffers - pair.offerActionsCount;
    if (pair.firstOffer) input.firstPrice = pair.firstOffer.price;
    if (pair.repeatedPairHistory) {
      input.history = pair.repeatedPairHistory.map(({ role, price, ownBenefit, partnerBenefit }) =>
        ({ role, price, ownBenefit, partnerBenefit }));
    }
    const { min, max } = input.range;
    if (incoming && (buyer ? incoming.price <= input.limit : incoming.price >= input.limit)) {
      input.actions.push('accept');
      fallback = { action: 'accept', price: null };
    }
    if (input.offersLeft > 0) {
      let price = Math.round((min + max) / 2);
      if (price === incoming?.price) price = price === min ? max : min;
      if (price !== incoming?.price) {
        input.actions.push('offer');
        fallback ??= { action: 'offer', price };
      }
    } else {
      input.actions.push('reject');
      fallback ??= { action: 'reject', price: null };
    }
    key = [pair.id, incoming?.id];
  }
  return { key: JSON.stringify([view.sessionId, view.scenario.id, view.roundNumber, me.playerId, ...key]), input, fallback, offerId };
}

export function validDecision(input, decision) {
  if (!decision || !input.actions.includes(decision.action)) return false;
  const { price } = decision;
  if (decision.action !== 'offer') return price === null;
  return Number.isInteger(price) && price >= input.range.min && price <= input.range.max && price !== input.incomingPrice;
}

async function requestDecision(input, { apiKey, model, fetchImpl, signal }) {
  const response = await fetchImpl('https://api.openai.com/v1/responses', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({
      ...responseSettings(model), store: false, max_output_tokens: 120, instructions,
      input: JSON.stringify(input),
      text: { format: { type: 'json_schema', name: 'trade_move', strict: true, schema } }
    })
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (data.status !== 'completed') return null;
  const text = data.output?.flatMap(o => o.content || []).find(c => c.type === 'output_text')?.text;
  return JSON.parse(text);
}

// Fetch outside the transaction queue. Only a fresh, validated move enters it.
export function createAiPartner({
  game, commit, apiKey = process.env.OPENAI_API_KEY, model = fastModel(),
  fetchImpl = fetch, timeoutMs = 3000, delayMs = 900
}) {
  let active = null;
  let roundKey, requests = 0, lastSource = null;
  const available = Boolean(apiKey?.trim());

  function cancel() {
    if (!active) return;
    clearTimeout(active.timer);
    active.controller.abort();
    active = null;
  }

  function update(state) {
    const bot = state.aiPartnerEnabled && state.players.find(p => p.botType === 'match_fill_bot');
    const round = bot && state.round && [state.sessionId, state.activeScenarioId, state.round.startedAt, state.roundNumber, bot.id].join('/');
    if (round !== roundKey) {
      cancel();
      roundKey = round;
      requests = 0;
      lastSource = null;
    }
    if (!bot || state.phase !== 'decision' || state.isPaused) return cancel();
    const view = game.publicStateForPlayer(bot.id);
    const turn = partnerTurn(view);
    if (!turn || view.timerEndsAt <= Date.now()) return cancel();
    if (active?.key === turn.key) return;
    cancel();
    const job = { key: turn.key, controller: new AbortController() };
    active = job;
    const delay = Math.min(delayMs, Math.max(0, view.timerEndsAt - Date.now() - 1500));
    job.timer = setTimeout(() => {
      decide(job, bot.id).catch(() => {
        if (active === job) cancel();
      });
    }, delay);
  }

  async function decide(job, id) {
    if (active !== job) return;
    const view = game.publicStateForPlayer(id);
    const remaining = view.timerEndsAt - Date.now();
    const turn = partnerTurn(view);
    if (remaining <= 0 || turn?.key !== job.key) return;
    const budget = Math.min(timeoutMs, remaining - 250);
    let decision;
    // Market quotes can be replaced repeatedly. Bound spending even on a busy board.
    const capped = requests >= (view.market ? 4 : 2);
    if (available && !capped && budget > 0) {
      requests++;
      const timer = setTimeout(() => job.controller.abort(), budget);
      try {
        decision = await requestDecision(turn.input, { apiKey, model, fetchImpl, signal: job.controller.signal });
      } catch {
        // Network errors, refusals, malformed JSON and timeouts all use the local move.
      } finally {
        clearTimeout(timer);
      }
    }
    if (active !== job) return;
    const valid = !job.controller.signal.aborted && validDecision(turn.input, decision);
    const source = valid ? 'openai' : capped ? 'local_limit' : 'local_fallback';
    const move = valid ? decision : turn.fallback;
    await commit({ type: 'ai_partner_move', actor: id, source, model }, () => {
      if (active !== job) return;
      const current = game.publicStateForPlayer(id);
      const fresh = partnerTurn(current);
      if (current.timerEndsAt <= Date.now() || fresh?.key !== job.key || !validDecision(fresh.input, move)) return;
      lastSource = source;
      if (current.market) {
        return move.action === 'accept' ? game.acceptMarketOffer(id, fresh.offerId) : game.postMarketOffer(id, move.price);
      }
      if (move.action === 'offer') return game.submitOffer(id, move.price);
      return move.action === 'accept' ? game.acceptOffer(id) : game.rejectOffer(id);
    });
  }

  return { update, cancel, available, status: () => ({ available, lastSource }) };
}
