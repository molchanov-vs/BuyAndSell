import { createBuyAndSellGame, PHASES } from './engine.js';
import { createBuyAndSellBotController } from './bots.js';
import { isTeacherPasswordValid } from '../../platform/teacherAuth.js';
import { createEventLogger } from '../../platform/eventLog.js';
import { generateAiInsights } from '../../platform/aiInsights.js';
import { moderateMarketPulseText } from '../../platform/marketPulseModeration.js';

export function attachBuyAndSellGame(io) {
  const game = createBuyAndSellGame();
  const eventLog = createEventLogger({ prefix: 'buy-and-sell' });
  const studentSockets = new Map();
  const teacherSockets = new Set();
  const dashboardSockets = new Set();
  let latestAiInsights = null;
  let pendingAiInsightsKey = null;
  let latestRoundFinishedLogKey = null;

  function log(event, payload = {}) {
    eventLog.write(event, {
      ...game.logContext(),
      ...payload
    });
  }

  const bots = createBuyAndSellBotController({
    game,
    onStateChange: emitState,
    onLog: (event, payload = {}) => {
      log(event, payload);
      maybeLogCurrentRoundFinished();
    }
  });

  function publicStateForTeacher() {
    return {
      ...game.publicStateForTeacher(),
      bots: bots.publicState()
    };
  }

  function aiInsightsKey(state) {
    const history = state?.history || [];
    const lastRound = history[history.length - 1];
    if (!lastRound?.roundNumber) return null;
    return `${state.sessionId}:${state.activeScenarioId}:${lastRound.roundNumber}:${history.length}`;
  }

  function emitAiInsightsToTeachers(payload) {
    for (const socketId of teacherSockets) {
      io.to(socketId).emit('ai_insights', payload);
    }
  }

  function emitAiInsightsLoading(payload, targetSocketId = null) {
    if (targetSocketId) {
      io.to(targetSocketId).emit('ai_insights_loading', payload);
      return;
    }

    for (const socketId of teacherSockets) {
      io.to(socketId).emit('ai_insights_loading', payload);
    }
  }

  function clearAiInsights() {
    latestAiInsights = null;
    pendingAiInsightsKey = null;
  }

  async function moderateAndApplyMarketPulseResponse(playerId, pendingModeration = []) {
    for (const item of pendingModeration) {
      const result = await moderateMarketPulseText(item.rawText, {
        field: item.field,
        phase: item.surveyPhase
      });
      const applied = game.applyMarketPulseModeration(playerId, item.surveyPhase, item.field, {
        ...result,
        rawText: item.rawText
      });
      log('market_pulse_text_moderated', {
        playerId,
        surveyPhase: item.surveyPhase,
        field: item.field,
        status: result.status,
        source: result.source,
        model: result.model,
        aiUnavailable: Boolean(result.aiUnavailable),
        applied
      });
      emitState();
    }
  }

  function roundFinishedLogKey(state, result) {
    if (!state?.sessionId || !result?.roundNumber) return null;
    return `${state.sessionId}:${state.activeScenarioId}:${result.roundNumber}:${result.finishReason}:${state.history?.length || 0}`;
  }

  function logRoundFinished({ trigger, result, state = publicStateForTeacher() } = {}) {
    if (!result) return;
    const key = roundFinishedLogKey(state, result);
    if (key && key === latestRoundFinishedLogKey) return;
    if (key) latestRoundFinishedLogKey = key;
    log('round_finished', { trigger, result });
  }

  function maybeLogCurrentRoundFinished() {
    const state = publicStateForTeacher();
    const result = state.round?.result;
    if (state.phase !== PHASES.RESULT || !result) return;
    logRoundFinished({ trigger: result.finishReason || 'all_pairs_done', result, state });
  }

  async function generateAndEmitAiInsights({ state, automatic = false, targetSocketId = null, force = false } = {}) {
    const key = aiInsightsKey(state);
    if (!key || (!force && latestAiInsights?.briefKey === key) || pendingAiInsightsKey === key) {
      if (targetSocketId && latestAiInsights?.briefKey === key) {
        io.to(targetSocketId).emit('ai_insights', latestAiInsights);
      }
      return;
    }

    pendingAiInsightsKey = key;
    emitAiInsightsLoading({
      automatic,
      roundNumber: state.roundNumber,
      historyCount: state.history?.length || 0
    }, targetSocketId);

    const result = await generateAiInsights(state);
    const currentState = publicStateForTeacher();
    if (currentState.sessionId !== state.sessionId) {
      if (pendingAiInsightsKey === key) pendingAiInsightsKey = null;
      return;
    }

    const payload = {
      ...result,
      automatic,
      briefKey: key,
      roundNumber: state.roundNumber,
      historyCount: state.history?.length || 0
    };
    latestAiInsights = payload;
    if (pendingAiInsightsKey === key) pendingAiInsightsKey = null;
    log(automatic ? 'teacher_ai_insights_auto_generated' : 'teacher_ai_insights_generated', {
      source: result.source,
      status: result.status,
      model: result.model || null,
      roundNumber: state.roundNumber,
      historyCount: state.history?.length || 0,
      hasError: Boolean(result.errorMessage)
    });

    if (targetSocketId) {
      io.to(targetSocketId).emit('ai_insights', payload);
      return;
    }
    emitAiInsightsToTeachers(payload);
  }

  function maybeGenerateRoundAiInsights(state = publicStateForTeacher()) {
    if (!teacherSockets.size) return;
    if (![PHASES.RESULT, PHASES.GAME_OVER].includes(state.phase)) return;
    if (!(state.history || []).length) return;
    generateAndEmitAiInsights({ state, automatic: true }).catch((error) => {
      pendingAiInsightsKey = null;
      log('teacher_ai_insights_auto_failed', { errorMessage: error.message || 'AI brief failed' });
    });
  }

  function emitState() {
    bots.handleStateChanged();
    const teacherState = publicStateForTeacher();

    for (const socketId of teacherSockets) {
      io.to(socketId).emit('state', teacherState);
    }

    for (const socketId of dashboardSockets) {
      io.to(socketId).emit('state', game.publicStateForDashboard());
    }

    for (const [socketId, playerId] of studentSockets.entries()) {
      io.to(socketId).emit('state', game.publicStateForPlayer(playerId));
    }

    maybeGenerateRoundAiInsights(teacherState);
  }

  setInterval(() => {
    if (game.maybeExpireRound()) {
      const state = publicStateForTeacher();
      logRoundFinished({ trigger: 'timer', result: state.round?.result, state });
      emitState();
    }
  }, 500);

  io.on('connection', (socket) => {
    socket.on('join_game', (payload = {}) => {
      const result = game.addOrReconnectPlayer(payload);
      if (result.error) {
        socket.emit('join_error', { message: result.error });
        return;
      }

      studentSockets.set(socket.id, result.player.id);
      socket.emit('join_ack', { playerId: result.player.id, name: result.player.name });
      log(result.reconnected ? 'player_reconnected' : 'player_joined', {
        playerId: result.player.id,
        playerName: result.player.name,
        socketId: socket.id
      });
      emitState();
    });

    socket.on('reconnect_player', (payload = {}) => {
      const result = game.addOrReconnectPlayer({ playerId: payload.playerId });
      if (result.error) {
        socket.emit('join_error', { message: result.error });
        return;
      }

      studentSockets.set(socket.id, result.player.id);
      socket.emit('reconnect_ack', { playerId: result.player.id, name: result.player.name });
      log('player_reconnected', {
        playerId: result.player.id,
        playerName: result.player.name,
        socketId: socket.id
      });
      emitState();
    });

    socket.on('join_as_teacher', (payload = {}) => {
      if (!isTeacherPasswordValid(payload.password)) {
        socket.emit('teacher_auth_error', { message: 'Неверный код ведущего.' });
        return;
      }

      const settingsReload = game.reloadSettingsFromFile({ applyDefaults: false });
      teacherSockets.add(socket.id);
      log('teacher_joined', { socketId: socket.id, settingsReload });
      const teacherState = publicStateForTeacher();
      socket.emit('state', teacherState);
      if (latestAiInsights) socket.emit('ai_insights', latestAiInsights);
      maybeGenerateRoundAiInsights(teacherState);
    });

    socket.on('join_dashboard', () => {
      dashboardSockets.add(socket.id);
      log('dashboard_joined', { socketId: socket.id });
      socket.emit('state', game.publicStateForDashboard());
    });

    socket.on('teacher_settings', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const settings = game.updateSettings(payload);
      log('teacher_settings_updated', { settingsPatch: payload, settings });
      emitState();
    });

    socket.on('teacher_scenario', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.selectScenario(payload.scenarioId);
      if (result.error) socket.emit('join_error', { message: result.error });
      if (result.ok) clearAiInsights();
      log('teacher_scenario_selected', { requestedScenarioId: payload.scenarioId, result });
      if (result.ok) latestRoundFinishedLogKey = null;
      emitState();
    });

    socket.on('teacher_dashboard_view', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const dashboardView = game.updateDashboardView(payload.view);
      log('teacher_dashboard_view_changed', { requestedView: payload.view, dashboardView });
      emitState();
    });

    socket.on('teacher_dashboard_analytics_view', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const dashboardAnalyticsView = game.updateDashboardAnalyticsView(payload.view);
      log('teacher_dashboard_analytics_view_changed', { requestedView: payload.view, dashboardAnalyticsView });
      emitState();
    });

    socket.on('teacher_product_vote_start', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.startProductVote();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_product_vote_started', { result });
      emitState();
    });

    socket.on('teacher_product_price_start', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.startProductPriceQuestion(payload.step);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_product_price_started', { requestedStep: payload.step, result });
      emitState();
    });

    socket.on('teacher_product_pulse_close', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.closeProductPulseStep();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_product_pulse_closed', { result });
      emitState();
    });

    socket.on('teacher_product_select', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.selectProductPulseProduct(payload.productId);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_product_selected', { requestedProductId: payload.productId, result });
      emitState();
    });

    socket.on('teacher_product_dashboard_view', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.updateProductPulseDashboardView(payload.view);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_product_dashboard_view_changed', { requestedView: payload.view, result });
      emitState();
    });

    socket.on('teacher_product_pulse_settings', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.updateProductPulseSettings(payload);
      log('teacher_product_pulse_settings_updated', { settingsPatch: payload });
      emitState();
      return result;
    });

    socket.on('teacher_market_pulse_start', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.startMarketPulse(payload.surveyPhase, payload.pollStep);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_market_pulse_started', { requestedPhase: payload.surveyPhase, requestedStep: payload.pollStep, result });
      emitState();
    });

    socket.on('teacher_market_pulse_close', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.closeMarketPulse();
      log('teacher_market_pulse_closed', { result });
      emitState();
    });

    socket.on('teacher_market_pulse_settings', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.updateMarketPulseSettings(payload);
      log('teacher_market_pulse_settings_updated', { settingsPatch: payload });
      emitState();
      return result;
    });

    socket.on('teacher_market_pulse_dashboard_focus', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.updateMarketPulseDashboardFocus(payload);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_market_pulse_dashboard_focus_updated', {
        requestedPhase: payload.surveyPhase,
        requestedStep: payload.pollStep,
        result
      });
      emitState();
    });

    socket.on('teacher_market_pulse_override', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.overrideMarketPulseResponse(payload);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_market_pulse_override', {
        surveyPhase: payload.surveyPhase,
        playerId: payload.playerId,
        field: payload.field,
        requestedStatus: payload.status,
        result
      });
      emitState();
    });

    socket.on('teacher_market_pulse_discussion', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.updateMarketPulseDiscussion(payload);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_market_pulse_discussion_updated', {
        surveyPhase: payload.surveyPhase,
        playerId: payload.playerId,
        field: payload.field,
        selected: payload.selected,
        discussionUsed: payload.discussionUsed,
        result
      });
      emitState();
    });

    socket.on('teacher_ai_insights', async () => {
      if (!teacherSockets.has(socket.id)) return;
      await generateAndEmitAiInsights({
        state: publicStateForTeacher(),
        automatic: false,
        targetSocketId: socket.id,
        force: true
      });
    });

    socket.on('teacher_start', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.start();
      if (result.error) socket.emit('join_error', { message: result.error });
      if (result.ok) clearAiInsights();
      log('teacher_started_game', { result });
      emitState();
    });

    socket.on('teacher_finish_round', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.finishRound('teacher');
      if (result.error) socket.emit('join_error', { message: result.error });
      logRoundFinished({ trigger: 'teacher', result: result.result });
      emitState();
    });

    socket.on('teacher_toggle_pause', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.togglePause();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_toggled_pause', { result });
      emitState();
    });

    socket.on('teacher_set_pause', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.setPause(payload.paused);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_set_pause', { requestedPaused: Boolean(payload.paused), result });
      emitState();
    });

    socket.on('teacher_next_round', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.nextRound();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_next_round', { result });
      if (result.ok && !result.gameOver) latestRoundFinishedLogKey = null;
      emitState();
    });

    socket.on('teacher_reset', () => {
      if (!teacherSockets.has(socket.id)) return;
      log('teacher_reset_game');
      bots.resetRuntime();
      game.reset();
      clearAiInsights();
      latestRoundFinishedLogKey = null;
      io.emit('session_reset', {});
      emitState();
    });

    socket.on('teacher_bots_add', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const result = bots.addBots({ pairs: payload.pairs });
      if (result.error) socket.emit('join_error', { message: result.error });
      if (result.ok) bots.setEnabled(true);
      log('teacher_bots_added', { payload, result });
      emitState();
    });

    socket.on('teacher_bots_clear', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = bots.clearBots();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_bots_cleared', { result });
      emitState();
    });

    socket.on('teacher_bots_toggle', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const botState = bots.setEnabled(payload.enabled);
      log('teacher_bots_toggled', { enabled: payload.enabled, botState });
      emitState();
    });

    socket.on('teacher_bots_auto_advance', (payload = {}) => {
      if (!teacherSockets.has(socket.id)) return;
      const botState = bots.setAutoAdvance(payload.enabled);
      log('teacher_bots_auto_advance_toggled', { enabled: payload.enabled, botState });
      emitState();
    });

    socket.on('market_pulse_submit', (payload = {}) => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.submitMarketPulseResponse(playerId, payload);
      if (result.error) {
        socket.emit('join_error', { message: result.error });
        return;
      }

      log('market_pulse_submitted', {
        playerId,
        surveyPhase: result.response.surveyPhase,
        pollStep: result.response.pollStep,
        associationSelectedCount: result.response.associationSelectedIds.length,
        hasAssociationCustom: Boolean(result.response.associationCustomRaw),
        emotionSelectedId: result.response.emotionSelectedId,
        hasEmotionCustom: Boolean(result.response.emotionCustomRaw),
        pendingModerationCount: result.pendingModeration.length
      });
      emitState();

      if (result.pendingModeration.length) {
        moderateAndApplyMarketPulseResponse(playerId, result.pendingModeration).catch((error) => {
          log('market_pulse_text_moderation_failed', {
            playerId,
            surveyPhase: result.response.surveyPhase,
            errorMessage: error.message || 'Market pulse moderation failed'
          });
        });
      }
    });

    socket.on('product_pulse_submit', (payload = {}) => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.submitProductPulseResponse(playerId, payload);
      if (result.error) {
        socket.emit('join_error', { message: result.error });
        return;
      }

      log('product_pulse_submitted', {
        playerId,
        step: result.step,
        selectedCount: result.response.selectedProductIds?.length || 0,
        sellerInitialAskPrice: result.response.sellerInitialAskPrice ?? null,
        buyerInitialBidPrice: result.response.buyerInitialBidPrice ?? null
      });
      emitState();
    });

    socket.on('offer_price', (payload = {}) => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.submitOffer(playerId, payload.price);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('player_price_offered', {
        playerId,
        requestedPrice: payload.price,
        result
      });
      emitState();
    });

    socket.on('market_post_offer', (payload = {}) => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.postMarketOffer(playerId, payload.price);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('market_offer_posted', {
        playerId,
        requestedPrice: payload.price,
        result
      });
      emitState();
    });

    socket.on('market_accept_offer', (payload = {}) => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.acceptMarketOffer(playerId, payload.offerId);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('market_offer_accepted', {
        playerId,
        offerId: payload.offerId,
        result
      });
      maybeLogCurrentRoundFinished();
      emitState();
    });

    socket.on('accept_offer', () => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.acceptOffer(playerId);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('player_offer_accepted', { playerId, result });
      maybeLogCurrentRoundFinished();
      emitState();
    });

    socket.on('reject_offer', () => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.rejectOffer(playerId);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('player_offer_rejected', { playerId, result });
      maybeLogCurrentRoundFinished();
      emitState();
    });

    socket.on('disconnect', () => {
      const playerId = studentSockets.get(socket.id);
      if (playerId) {
        game.markDisconnected(playerId);
        log('player_disconnected', { playerId, socketId: socket.id });
      }
      if (teacherSockets.has(socket.id)) log('teacher_disconnected', { socketId: socket.id });
      if (dashboardSockets.has(socket.id)) log('dashboard_disconnected', { socketId: socket.id });
      studentSockets.delete(socket.id);
      teacherSockets.delete(socket.id);
      dashboardSockets.delete(socket.id);
      emitState();
    });
  });
}
