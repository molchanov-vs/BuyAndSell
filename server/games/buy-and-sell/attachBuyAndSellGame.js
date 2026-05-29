import { createBuyAndSellGame } from './engine.js';
import { isTeacherPasswordValid } from '../../platform/teacherAuth.js';
import { createEventLogger } from '../../platform/eventLog.js';

export function attachBuyAndSellGame(io) {
  const game = createBuyAndSellGame();
  const eventLog = createEventLogger({ prefix: 'buy-and-sell' });
  const studentSockets = new Map();
  const teacherSockets = new Set();
  const dashboardSockets = new Set();

  function log(event, payload = {}) {
    eventLog.write(event, {
      ...game.logContext(),
      ...payload
    });
  }

  function emitState() {
    for (const socketId of teacherSockets) {
      io.to(socketId).emit('state', game.publicStateForTeacher());
    }

    for (const socketId of dashboardSockets) {
      io.to(socketId).emit('state', game.publicStateForDashboard());
    }

    for (const [socketId, playerId] of studentSockets.entries()) {
      io.to(socketId).emit('state', game.publicStateForPlayer(playerId));
    }
  }

  setInterval(() => {
    if (game.maybeExpireRound()) {
      log('round_finished', { trigger: 'timer', result: game.publicStateForTeacher().round?.result });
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
      socket.emit('state', game.publicStateForTeacher());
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

    socket.on('teacher_start', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.start();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_started_game', { result });
      emitState();
    });

    socket.on('teacher_finish_round', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.finishRound('teacher');
      if (result.error) socket.emit('join_error', { message: result.error });
      log('round_finished', { trigger: 'teacher', result });
      emitState();
    });

    socket.on('teacher_toggle_pause', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.togglePause();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_toggled_pause', { result });
      emitState();
    });

    socket.on('teacher_next_round', () => {
      if (!teacherSockets.has(socket.id)) return;
      const result = game.nextRound();
      if (result.error) socket.emit('join_error', { message: result.error });
      log('teacher_next_round', { result });
      emitState();
    });

    socket.on('teacher_reset', () => {
      if (!teacherSockets.has(socket.id)) return;
      log('teacher_reset_game');
      game.reset();
      io.emit('session_reset', {});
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

    socket.on('accept_offer', () => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.acceptOffer(playerId);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('player_offer_accepted', { playerId, result });
      emitState();
    });

    socket.on('reject_offer', () => {
      const playerId = studentSockets.get(socket.id);
      if (!playerId) return;
      const result = game.rejectOffer(playerId);
      if (result.error) socket.emit('join_error', { message: result.error });
      log('player_offer_rejected', { playerId, result });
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
