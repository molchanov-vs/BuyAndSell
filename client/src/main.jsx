import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import './styles.css';

const socket = io();
const currentPath = window.location.pathname;
const isTeacher = currentPath === '/teacher';
const isDashboard = currentPath === '/dashboard';
const PLAYER_STORAGE_KEY = 'buyAndSellPlayerId';
const TEACHER_STORAGE_KEY = 'buyAndSellTeacher';
const TEACHER_PASSWORD_KEY = 'buyAndSellTeacherPassword';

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
      if (!isTeacher && !isDashboard) {
        localStorage.removeItem(PLAYER_STORAGE_KEY);
      }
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
  if (!pair) return null;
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

function roleLabel(role) {
  if (role === 'buyer') return 'Buyer';
  if (role === 'seller') return 'Seller';
  if (role === 'observer') return 'Без пары';
  return 'Игрок';
}

function phaseLabel(phase) {
  if (phase === 'lobby') return 'Лобби';
  if (phase === 'decision') return 'Сделки';
  if (phase === 'result') return 'Итоги раунда';
  if (phase === 'game_over') return 'Финал';
  return phase || 'Загрузка';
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
  if (isDashboard) return <DashboardApp state={state} />;
  return isTeacher ? (
    <TeacherApp state={state} error={error} setError={setError} />
  ) : (
    <PlayerApp state={state} error={error} setError={setError} />
  );
}

function PlayerApp({ state, error, setError }) {
  const [name, setName] = useState('');
  const [joined, setJoined] = useState(Boolean(localStorage.getItem(PLAYER_STORAGE_KEY)));
  const [nicknames, setNicknames] = useState([]);

  useEffect(() => {
    fetch('/api/player-nicknames')
      .then((response) => response.json())
      .then((items) => setNicknames(Array.isArray(items) ? pickRandomItems(items, 5) : []))
      .catch(() => setNicknames([]));
  }, []);

  useEffect(() => {
    const playerId = localStorage.getItem(PLAYER_STORAGE_KEY);
    if (playerId) socket.emit('reconnect_player', { playerId });

    const handleJoinAck = (payload) => {
      localStorage.setItem(PLAYER_STORAGE_KEY, payload.playerId);
      setJoined(true);
      setError('');
    };
    const handleReconnectAck = (payload) => {
      localStorage.setItem(PLAYER_STORAGE_KEY, payload.playerId);
      setJoined(true);
      setError('');
    };

    socket.on('join_ack', handleJoinAck);
    socket.on('reconnect_ack', handleReconnectAck);

    return () => {
      socket.off('join_ack', handleJoinAck);
      socket.off('reconnect_ack', handleReconnectAck);
    };
  }, [setError]);

  function join(event) {
    event.preventDefault();
    socket.emit('join_game', {
      name,
      playerId: localStorage.getItem(PLAYER_STORAGE_KEY)
    });
  }

  if (!joined || !state?.me) {
    return (
      <Shell>
        <section className="panel narrow joinPanel">
          <p className="eyebrow gameTitle">Buy & Sell</p>
          <h1>Вход в игру</h1>
          <form onSubmit={join} className="stack">
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Имя игрока"
              maxLength={24}
            />
            {nicknames.length > 0 && (
              <div className="nicknamePicker">
                {nicknames.map((nickname) => (
                  <button
                    key={nickname}
                    type="button"
                    className={name === nickname ? 'nicknameOption active' : 'nicknameOption'}
                    onClick={() => setName(nickname)}
                  >
                    {nickname}
                  </button>
                ))}
              </div>
            )}
            <button className="primary" type="submit">Войти</button>
          </form>
          {error && <p className="error">{error}</p>}
        </section>
      </Shell>
    );
  }

  if (state.phase === 'lobby') return <WaitingRoom state={state} />;
  if (state.phase === 'decision') return <DealScreen state={state} error={error} />;
  if (state.phase === 'result' || state.phase === 'game_over') return <PlayerResult state={state} />;

  return <LoadingScreen />;
}

function WaitingRoom({ state }) {
  return (
    <Shell>
      <section className="panel narrow centeredPanel">
        <p className="eyebrow gameTitle">Buy & Sell</p>
        <h1>Ждем старт</h1>
        <div className="statusPills">
          <span>{state.playerCount} игроков</span>
          <span>{Math.floor(state.playerCount / 2)} пар</span>
          <span>Training Mode</span>
        </div>
        <p className="muted">Ведущий запустит первый тренировочный раунд.</p>
      </section>
    </Shell>
  );
}

function DealScreen({ state, error }) {
  const now = useNow();
  const pair = state.pair;
  const me = state.me;
  const [price, setPrice] = useState(pair ? Math.round((pair.buyerMax + pair.sellerMin) / 2) : 0);

  useEffect(() => {
    if (pair && !pair.deal) {
      setPrice(pair.currentOffer?.price ?? Math.round((pair.buyerMax + pair.sellerMin) / 2));
    }
  }, [pair?.id, pair?.buyerMax, pair?.sellerMin, pair?.currentOffer?.id]);

  if (me.role === 'observer' || !pair) {
    return (
      <Shell>
        <section className="panel narrow centeredPanel">
          <p className="eyebrow gameTitle">Buy & Sell</p>
          <h1>Пока нет пары</h1>
          <p className="muted">Если подключится еще один игрок, ведущий сможет перезапустить тренировку.</p>
        </section>
      </Shell>
    );
  }

  const min = pair.sellerMin;
  const max = pair.buyerMax;
  const normalizedPrice = clampPrice(price, min, max);
  const preview = dealMath(pair, normalizedPrice);
  const currentOffer = pair.currentOffer;
  const incomingOffer = currentOffer && currentOffer.responderId === me.playerId;
  const ownOffer = currentOffer && currentOffer.proposerId === me.playerId;
  const isFinished = pair.status === 'deal' || pair.status === 'no_deal';
  const isPaused = state.isPaused;
  const isFirstMover = pair.firstMoverId === me.playerId;
  const firstMoverLabel = roleLabel(pair.firstMoverRole);
  const orderLabel = isFirstMover ? 'Первый ход' : 'Ответ';
  const orderNote = isFirstMover
    ? 'Ты первым называешь цену.'
    : `Первым цену называет ${firstMoverLabel}.`;
  const canSubmitOffer = isFirstMover && !currentOffer && !isFinished && !isPaused;
  const priceControlsDisabled = !canSubmitOffer;

  function submitOffer() {
    if (!canSubmitOffer) return;
    socket.emit('offer_price', { price: normalizedPrice });
  }

  return (
    <Shell>
      <section className="dealSurface">
        <header className="dealHeader">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>{roleLabel(me.role)}</h1>
          </div>
          <div className="timerBadge">{formatTimeLeft(state, now)}</div>
        </header>

        <div className="dealGrid">
          <section className={`roleCard ${me.role}`}>
            <span>Твоя роль</span>
            <strong>{me.role === 'buyer' ? 'Покупатель' : 'Продавец'}</strong>
            <p className="turnCue">{orderLabel}. {orderNote}</p>
            <p>{me.partner ? `Партнер: ${me.partner.name}` : 'Пара назначается системой'}</p>
          </section>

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

            <BenefitBar deal={preview} />

            <div className="dealActions">
              <button className={canSubmitOffer ? 'primary big' : 'ghost big'} disabled={!canSubmitOffer} onClick={submitOffer}>
                {isFirstMover ? (currentOffer ? 'Цена отправлена' : 'Отправить цену') : `Ждем ${firstMoverLabel}`}
              </button>
            </div>
          </section>

          <section className="panel offerPanel">
            {pair.deal ? (
              <DealSummary pair={pair} currentPlayerId={me.playerId} />
            ) : isFinished ? (
              <NoDealSummary />
            ) : incomingOffer ? (
              <IncomingOffer offer={currentOffer} pair={pair} onAccept={() => socket.emit('accept_offer')} onReject={() => socket.emit('reject_offer')} />
            ) : ownOffer ? (
              <PendingOffer offer={currentOffer} pair={pair} />
            ) : (
              <EmptyOffer role={me.role} isFirstMover={isFirstMover} firstMoverRole={pair.firstMoverRole} />
            )}
            {error && <p className="error">{error}</p>}
          </section>
        </div>
      </section>
    </Shell>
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

function IncomingOffer({ offer, pair, onAccept, onReject }) {
  const deal = dealMath(pair, offer.price);

  return (
    <div className="stack">
      <p className="eyebrow">Предложение партнера</p>
      <h2>{offer.price} монет</h2>
      <BenefitBar deal={deal} />
      <div className="twoButtons">
        <button className="success" onClick={onAccept}>Принять</button>
        <button className="danger" onClick={onReject}>Отклонить</button>
      </div>
    </div>
  );
}

function PendingOffer({ offer, pair }) {
  const deal = dealMath(pair, offer.price);

  return (
    <div className="stack">
      <p className="eyebrow">Цена отправлена</p>
      <h2>{offer.price} монет</h2>
      <BenefitBar deal={deal} />
      <p className="muted">Ждем ответ партнера.</p>
    </div>
  );
}

function EmptyOffer({ role, isFirstMover, firstMoverRole }) {
  return (
    <div className="stack">
      <p className="eyebrow">{isFirstMover ? 'Первый ход' : 'Ответ'}</p>
      <h2>{isFirstMover ? 'Выбери цену' : `Ждем цену от ${roleLabel(firstMoverRole)}`}</h2>
      <p className="muted">
        {isFirstMover
          ? (role === 'buyer' ? 'Ниже цена - больше выгода Buyer.' : 'Выше цена - больше выгода Seller.')
          : 'После предложения можно принять или отклонить.'}
      </p>
    </div>
  );
}

function DealSummary({ pair, currentPlayerId }) {
  const deal = pair.deal;
  const isBuyer = pair.buyer?.id === currentPlayerId;
  const myBenefit = isBuyer ? deal.buyerBenefit : deal.sellerBenefit;
  const partnerBenefit = isBuyer ? deal.sellerBenefit : deal.buyerBenefit;

  return (
    <div className="stack">
      <p className="eyebrow successText">Сделка заключена</p>
      <h2>{deal.price} монет</h2>
      <BenefitBar deal={deal} />
      <div className="resultTiles">
        <div className="positiveTile">
          <span>Твоя выгода</span>
          <strong>{myBenefit}</strong>
        </div>
        <div>
          <span>Выгода партнера</span>
          <strong>{partnerBenefit}</strong>
        </div>
      </div>
      <p className="muted">Training Mode не идет в общий счет.</p>
    </div>
  );
}

function NoDealSummary() {
  return (
    <div className="emptyState noDealState">
      <h2>Сделка не состоялась</h2>
      <p className="muted">Раунд завершен без общей цены в вашей паре.</p>
    </div>
  );
}

function PlayerResult({ state }) {
  const pair = state.pair || state.round?.result?.pairs?.find((item) => item.id === state.me?.pairId);

  return (
    <Shell>
      <section className="panel resultPanel">
        <p className="eyebrow gameTitle">Buy & Sell</p>
        <h1>{state.phase === 'game_over' ? 'Training Mode завершен' : 'Итоги пары'}</h1>
        {pair?.deal ? (
          <DealSummary pair={pair} currentPlayerId={state.me.playerId} />
        ) : (
          <NoDealSummary />
        )}
      </section>
    </Shell>
  );
}

function TeacherApp({ state, error, setError }) {
  const [password, setPassword] = useState('');
  const [unlocked, setUnlocked] = useState(sessionStorage.getItem(TEACHER_STORAGE_KEY) === '1');
  const [info, setInfo] = useState(null);
  const [settings, setSettings] = useState(null);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [editingSetting, setEditingSetting] = useState(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    fetch('/api/info').then((response) => response.json()).then(setInfo).catch(() => {});
  }, []);

  useEffect(() => {
    if (unlocked) socket.emit('join_as_teacher', { password: sessionStorage.getItem(TEACHER_PASSWORD_KEY) || password });
  }, [unlocked, password]);

  useEffect(() => {
    if (state?.settings) {
      setSettings(state.settings);
      if (!editingSetting) {
        setSettingsDraft(draftFromSettings(state.settings));
      }
    }
  }, [state?.settings]);

  function unlock(event) {
    event.preventDefault();
    sessionStorage.setItem(TEACHER_STORAGE_KEY, '1');
    sessionStorage.setItem(TEACHER_PASSWORD_KEY, password);
    setUnlocked(true);
    socket.emit('join_as_teacher', { password });
  }

  function updateSetting(key, value) {
    const next = { ...(settings || state.settings), [key]: Number(value) };
    setSettings(next);
    setSettingsDraft(draftFromSettings(next));
    socket.emit('teacher_settings', next);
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

  function confirmReset() {
    setResetConfirmOpen(false);
    socket.emit('teacher_reset');
  }

  if (!unlocked) {
    return (
      <Shell>
        <section className="panel narrow">
          <p className="eyebrow gameTitle">Buy & Sell</p>
          <h1>Код ведущего</h1>
          <form className="stack" onSubmit={unlock}>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Введите код"
            />
            <button className="primary" type="submit">Открыть панель</button>
          </form>
          {error && <p className="error">{error}</p>}
        </section>
      </Shell>
    );
  }

  if (!state || !settings || !settingsDraft) return <LoadingScreen />;

  const progress = state.progress || {};
  const controls = state.settingsControls || {};
  const roundsTotalOptions = controls.roundsTotalOptions || [1, 2];
  const dealSecondsOptions = controls.dealSecondsOptions || [60, 90, 120, 180];
  const buyerMaxRange = controls.buyerMaxRange || { min: 1, max: 100 };
  const sellerMinRange = controls.sellerMinRange || { min: 0, max: 99 };
  const canStart = state.phase === 'lobby' && state.playerCount >= 2;
  const canFinish = state.phase === 'decision';
  const canNext = state.phase === 'result';

  return (
    <main className="teacherScreen">
      <section className="teacherHeader">
        <div>
          <p className="eyebrow gameTitle">Buy & Sell</p>
          <h1>Scenario 1: Training Mode</h1>
        </div>
        <div className="teacherState">
          <span>{phaseLabel(state.phase)}</span>
          <strong>{progress.completedPairs || 0}/{progress.totalPairs || 0} сделок</strong>
        </div>
      </section>

      <section className="teacherGrid">
        <div className="teacherMain">
          <section className="panel teacherStats">
            <Stat label="Игроки" value={state.playerCount} />
            <Stat label="Подключены" value={state.connectedCount} />
            <Stat label="Пары" value={progress.totalPairs || Math.floor(state.playerCount / 2)} />
            <Stat label="Средняя цена" value={progress.averagePrice ?? '-'} />
          </section>

          <AnalyticsPanel history={state.history} settings={settings} />

          <section className="panel">
            <div className="sectionHeader">
              <div>
                <p className="eyebrow">Пары</p>
                <h2>Buyer / Seller</h2>
              </div>
            </div>
            <PairTable pairs={state.pairs} />
          </section>

          <section className="panel">
            <div className="sectionHeader">
              <div>
                <p className="eyebrow">Игроки</p>
                <h2>Лобби и роли</h2>
              </div>
            </div>
            <PlayerRoster players={state.players} />
          </section>
        </div>

        <aside className="teacherSide">
          <section className="panel">
            <p className="eyebrow">Управление</p>
            <div className="actionGrid">
              <button className="primary" disabled={!canStart} onClick={() => socket.emit('teacher_start')}>Старт</button>
              <button className={state.isPaused ? 'warning active' : 'warning'} disabled={!canFinish} onClick={() => socket.emit('teacher_toggle_pause')}>
                {state.isPaused ? 'Продолжить' : 'Пауза'}
              </button>
              <button className="ghost" disabled={!canFinish} onClick={() => socket.emit('teacher_finish_round')}>Завершить раунд</button>
              <button className="primary" disabled={!canNext} onClick={() => socket.emit('teacher_next_round')}>
                {state.roundNumber >= settings.roundsTotal ? 'Финал' : 'Следующий раунд'}
              </button>
              <button className="danger wide" onClick={() => setResetConfirmOpen(true)}>Сброс</button>
            </div>
            {error && <p className="error">{error}</p>}
          </section>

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
            <label>
              Buyer максимум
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
              Seller минимум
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
            <label>
              Таймер
              <select disabled={state.phase === 'decision'} value={settings.dealSeconds} onChange={(event) => updateSetting('dealSeconds', event.target.value)}>
                {dealSecondsOptions.map((option) => (
                  <option key={option} value={option}>{formatSecondsOption(option)}</option>
                ))}
              </select>
            </label>
          </section>

          <section className="panel">
            <p className="eyebrow">Dashboard</p>
            <div className="segmented">
              <button className={state.dashboardView === 'join' ? 'active' : ''} onClick={() => socket.emit('teacher_dashboard_view', { view: 'join' })}>Вход</button>
              <button className={state.dashboardView === 'wifi' ? 'active' : ''} onClick={() => socket.emit('teacher_dashboard_view', { view: 'wifi' })}>Wi-Fi</button>
              <button className={state.dashboardView === 'summary' ? 'active' : ''} onClick={() => socket.emit('teacher_dashboard_view', { view: 'summary' })}>Итоги</button>
            </div>
            {info && (
              <div className="joinInfo">
                <span>Адрес</span>
                <strong>{info.joinUrl}</strong>
              </div>
            )}
          </section>

          <section className="panel">
            <p className="eyebrow">Фокус обсуждения</p>
            <ul className="hintList">
              {(state.teacherHints || []).map((hint) => <li key={hint}>{hint}</li>)}
            </ul>
          </section>
        </aside>
      </section>
      {resetConfirmOpen && (
        <div className="confirmOverlay" role="presentation" onClick={() => setResetConfirmOpen(false)}>
          <section className="confirmDialog" role="dialog" aria-modal="true" aria-labelledby="resetConfirmTitle" onClick={(event) => event.stopPropagation()}>
            <p className="eyebrow">Подтверждение</p>
            <h2 id="resetConfirmTitle">Сбросить игру?</h2>
            <p className="muted">Текущий раунд, пары и история игры будут очищены.</p>
            <div className="confirmActions">
              <button className="ghost" onClick={() => setResetConfirmOpen(false)}>Отмена</button>
              <button className="danger" onClick={confirmReset}>Да, сбросить</button>
            </div>
          </section>
        </div>
      )}
    </main>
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
    <div className="tableWrap">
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
              <td>{pair.buyer?.name || '-'}</td>
              <td>{pair.seller?.name || '-'}</td>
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
        <div key={player.id} className={player.connected ? 'rosterItem' : 'rosterItem disconnected'}>
          <strong>{player.name}</strong>
          <span>{roleLabel(player.role)}</span>
        </div>
      ))}
    </div>
  );
}

function DashboardApp({ state }) {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    fetch('/api/info').then((response) => response.json()).then(setInfo).catch(() => {});
    socket.emit('join_dashboard');
  }, []);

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

  if (!state || state.dashboardView === 'join' || state.phase === 'lobby') {
    return (
      <main className="dashboardScreen">
        <section className="dashboardJoin">
          <div>
            <p className="eyebrow gameTitle">Buy & Sell</p>
            <h1>Вход в игру</h1>
            {info && <strong className="bigUrl">{info.joinUrl}</strong>}
          </div>
          <div className="dashboardQrCard">
            {info ? <QRCodeSVG value={info.joinUrl} size={300} bgColor="#ffffff" fgColor="#07131f" /> : <p>Загрузка...</p>}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="dashboardScreen">
      <section className="dashboardSummary">
        <div className="dashboardTopline">
          <div>
            <p className="eyebrow gameTitle">Training Mode</p>
            <h1>Buyer and Seller</h1>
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
        <PairTable pairs={state.pairs} />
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

function Shell({ children }) {
  return <main className="shell">{children}</main>;
}

createRoot(document.getElementById('root')).render(<App />);
