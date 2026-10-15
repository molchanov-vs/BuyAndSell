import React, { useEffect, useRef, useState } from 'react';
import { cyprusDate, pickNicknames, validateProfile, validateNickname } from '../../../shared/onboarding.js';
import { profileRequest } from './api.js';
import { parseAccessFragment } from '../../../shared/accessLink.js';
import QrLogin from './QrLogin.jsx';
import './onboarding.css';

const emptyForm = { firstName: '', birthYear: '', nickname: '' };
function consumeAccessLink() {
  const code = parseAccessFragment(window.location.hash);
  if (code !== null) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return code;
}
function savedTheme() {
  try { return localStorage.getItem('decisionlab_theme') === 'dark' ? 'dark' : 'light'; }
  catch (_) { return 'light'; }
}

function NicknamePicker({ value, onChange, error, suggestions, onShuffle }) {
  return <div className="onboarding-field onboarding-wide">
    <div className="onboarding-field-heading">
      <label htmlFor="profile-nickname">Никнейм <span>по-русски</span></label>
      <button type="button" className="onboarding-link onboarding-shuffle" onClick={onShuffle}>↻ Ещё варианты</button>
    </div>
    <input id="profile-nickname" name="nickname" value={value} onChange={(event) => onChange(event.target.value)}
      placeholder="Например, Капитан Фраппе" maxLength={30} autoComplete="off" spellCheck={false}
      aria-invalid={Boolean(error)} aria-describedby={error ? 'nickname-error' : 'nickname-help'} />
    {error ? <p className="onboarding-error" id="nickname-error">{error}</p>
      : <p className="onboarding-hint" id="nickname-help">Это имя увидят другие игроки на экране.</p>}
    <div className="onboarding-suggestions" aria-label="Идеи никнеймов">
      {suggestions.map((name) => <button type="button" key={name} className={value === name ? 'selected' : ''}
        onClick={() => onChange(name)} aria-pressed={value === name}>{name}</button>)}
    </div>
  </div>;
}

export default function ParticipantGate({ socket, children, onConfirmedChange }) {
  const [status, setStatus] = useState('loading');
  const [mode, setMode] = useState('login');
  const [manualLogin, setManualLogin] = useState(false);
  const [participant, setParticipant] = useState(null);
  const [entered, setEntered] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [suggestions, setSuggestions] = useState(() => pickNicknames());
  const [accessCode, setAccessCode] = useState('');
  const [justRegistered, setJustRegistered] = useState(false);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nickname, setNickname] = useState('');
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState(savedTheme);
  const [qrCode, setQrCode] = useState(consumeAccessLink);
  const formRef = useRef(null);
  const registration = useRef(null);
  const today = cyprusDate();
  useEffect(() => { onConfirmedChange?.(entered && Boolean(participant)); }, [entered, participant, onConfirmedChange]);

  async function loadProfile() {
    setStatus('loading');
    setError('');
    try {
      const result = await profileRequest('/me');
      setParticipant(result.participant);
      setStatus('ready');
    } catch (failure) { setError(failure.message); setStatus('failed'); }
  }
  useEffect(() => { loadProfile(); }, []);
  useEffect(() => {
    const revoked = reason => {if(reason==='io server disconnect'){setEntered(false);loadProfile();}};
    socket.on('disconnect',revoked);return()=>socket.off('disconnect',revoked);
  },[socket]);
  useEffect(() => { const denied = p => { if (p.code === 'PROFILE_REQUIRED') { socket.disconnect(); setEntered(false); loadProfile(); } }; socket.on('join_error', denied); return () => socket.off('join_error', denied); }, [socket]);
  useEffect(() => {
    const onHash = () => {
      const code = consumeAccessLink();
      if (code !== null) { socket.disconnect(); setEntered(false); setQrCode(code); setError(''); }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [socket]);

  async function loginWithCard() {
    if (busy || !qrCode) return;
    setBusy(true); setError('');
    try {
      const result = await profileRequest('/login', { method: 'POST', body: { accessCode: qrCode } });
      socket.disconnect();
      setParticipant(result.participant); setQrCode(null); setJustRegistered(false);
      setAccessCode(''); setForm(emptyForm); setFields({}); setEditingNickname(false);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  function update(field, value) {
    setForm((previous) => ({ ...previous, [field]: value }));
    setFields((previous) => ({ ...previous, [field]: undefined }));
    setError('');
  }
  function showErrors(nextFields) {
    setFields(nextFields);
    const first = Object.keys(nextFields)[0];
    if (!first) return;
    const control = formRef.current?.elements.namedItem(first);
    if (control?.focus) control.focus();
    else control?.[0]?.focus();
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    let data;
    if (mode === 'register') {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const validation = validateProfile(values, today);
      if (!validation.valid) { showErrors(validation.errors); return; }
      data = validation.data;
      const signature = JSON.stringify(data);
      if (!registration.current || registration.current.signature !== signature) registration.current = { signature, id: Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2, '0')).join('') };
      data.registrationId = registration.current.id;
    }
    setBusy(true);
    try {
      const result = await profileRequest(mode === 'register' ? '/register' : '/login', {
        method: 'POST', body: mode === 'register' ? data : { accessCode },
      });
      setParticipant(result.participant);
      setJustRegistered(mode === 'register');
      setAccessCode('');
      setForm(emptyForm);
      setFields({});
    } catch (failure) { setError(failure.message); showErrors(failure.fields || {}); }
    finally { setBusy(false); }
  }
  function enter() {
    socket.disconnect(); // Refresh handshake cookies after registration or login.
    setJustRegistered(false);
    setEntered(true);
  }
  async function logout() {
    setBusy(true);
    setError('');
    try {
      await profileRequest('/logout', { method: 'POST' });
      socket.disconnect();
      setParticipant(null);
      setEntered(false);
      setJustRegistered(false);
      setEditingNickname(false);
      setFields({});
      setMode('login');
      setManualLogin(false);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function saveNickname(event) {
    event.preventDefault();
    const validation = validateNickname(nickname);
    if (validation.error) { setFields({ nickname: validation.error }); return; }
    setBusy(true);
    setError('');
    try {
      const result = await profileRequest('/me/nickname', { method: 'PATCH', body: { nickname: validation.nickname } });
      setParticipant(result.participant);
      setEditingNickname(false);
      setFields({});
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  if (entered && participant) return children({
    participant,
    onOpenProfile: () => { socket.disconnect(); setEntered(false); setError(''); },
  });

  return <main className="onboarding" data-theme={theme}>
    <button className="onboarding-link onboarding-theme" type="button" onClick={() => {
      const next = theme === 'light' ? 'dark' : 'light';
      setTheme(next);
      try { localStorage.setItem('decisionlab_theme', next); } catch (_) { /* Optional preference. */ }
    }}>{theme === 'light' ? 'Тёмная тема' : 'Светлая тема'}</button>
    <div className="onboarding-layout">
      <header className="onboarding-brand">
        <svg className="onboarding-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M32 48V35c0-9-16-7-16-17M32 35c0-9 16-7 16-17" />
            <circle cx="16" cy="12" r="5" /><circle cx="48" cy="12" r="5" /><circle cx="32" cy="53" r="5" />
          </g>
        </svg>
        <h1>DECISION LAB</h1>
        <p className="onboarding-tagline">Experimental Economics · Game Theory · Behavioral Science</p>
      </header>
      <section className="onboarding-card" aria-label="Профиль участника" aria-busy={busy || status === 'loading'}>
        {status === 'loading' ? <div className="onboarding-message" role="status"><h2>Загружаем профиль</h2>
          <div className="onboarding-loading" aria-hidden="true"><i /><i /><i /></div></div>
          : status === 'failed' ? <div className="onboarding-message"><h2>Нужна связь с сервером</h2>
            <p role="alert">{error}</p><button className="onboarding-primary" onClick={loadProfile}>Повторить</button></div>
          : qrCode !== null ? <>
            <p className="onboarding-eyebrow">ПЕРСОНАЛЬНАЯ КАРТОЧКА</p>
            <h2>{qrCode ? 'Вход по QR-коду' : 'Не удалось прочитать код'}</h2>
            <p className="onboarding-lead">{qrCode ? 'Используйте свою карточку, чтобы вернуться в профиль. Повторно заполнять анкету не нужно.' : 'Отсканируйте QR ещё раз или введите код с карточки вручную.'}</p>
            {participant && qrCode && <p className="onboarding-hint">Сейчас открыт профиль «{participant.nickname}». После входа откроется профиль с карточки.</p>}
            {error && <p className="onboarding-error" role="alert">{error}</p>}
            {qrCode && <button className="onboarding-primary" disabled={busy} onClick={loginWithCard}>{busy ? 'Входим…' : 'Войти по карточке →'}</button>}
            <button className="onboarding-secondary" disabled={busy} onClick={() => { setQrCode(null); setMode('login'); setError(''); }}>Отмена</button>
          </> : participant ? <>
            <p className="onboarding-eyebrow">{justRegistered ? 'ПРОФИЛЬ СОЗДАН' : 'С ВОЗВРАЩЕНИЕМ'}</p>
            <h2>{participant.nickname}</h2>
            {justRegistered ? <>
              <p className="onboarding-lead">Ведущий выдаст вам персональную карточку с QR-кодом. Она пригодится для входа в следующие игры.</p>
              <button className="onboarding-primary" onClick={enter}>К игре →</button>
            </> : editingNickname ? <form onSubmit={saveNickname}>
              <NicknamePicker value={nickname} onChange={(value) => { setNickname(value); setFields({}); }} error={fields.nickname}
                suggestions={suggestions} onShuffle={() => setSuggestions(pickNicknames())} />
              <button className="onboarding-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить никнейм'}</button>
              <button type="button" className="onboarding-secondary" disabled={busy} onClick={() => { setEditingNickname(false); setFields({}); setError(''); }}>Отмена</button>
            </form> : <>
              <p className="onboarding-lead">Это ваш профиль? Продолжайте — повторно заполнять анкету не нужно.</p>
              <button className="onboarding-primary" onClick={enter} disabled={busy}>Это я — продолжить →</button>
              <button className="onboarding-secondary" disabled={busy} onClick={() => { setNickname(participant.nickname); setEditingNickname(true); }}>Изменить никнейм</button>
              <button className="onboarding-link onboarding-switch" disabled={busy} onClick={logout}>Другой участник / выйти</button>
            </>}
            {error && <p className="onboarding-error" role="alert">{error}</p>}
          </> : <>
            <div className="onboarding-tabs" aria-label="Способ входа">
              <button type="button" aria-pressed={mode === 'login'} disabled={busy} onClick={() => { setMode('login'); setError(''); setFields({}); }}>Войти по QR</button>
              <button type="button" aria-pressed={mode === 'register'} disabled={busy} onClick={() => { setMode('register'); setError(''); setFields({}); }}>Я здесь впервые</button>
            </div>
            <h2>{mode === 'register' ? 'Давайте познакомимся' : 'Вход по QR-коду'}</h2>
            <p className="onboarding-lead">{mode === 'register' ? 'Заполните один раз. В игре вас будут знать по никнейму.' : 'Возьмите персональную карточку у ведущего. Она подходит для всех игр.'}</p>
            {mode === 'login' && <>
              <QrLogin onCode={(code) => { setQrCode(code); setError(''); setFields({}); }} />
              <button type="button" className="onboarding-link onboarding-manual-toggle" aria-expanded={manualLogin} aria-controls="profile-login-form"
                onClick={() => { setManualLogin((value) => !value); setError(''); }}>{manualLogin ? 'Скрыть ввод кода' : 'Ввести код вручную'}</button>
            </>}
            {(mode === 'register' || manualLogin) && <form ref={formRef} id="profile-login-form" onSubmit={submit} noValidate>
              <fieldset disabled={busy} className="onboarding-fields">
                {mode === 'register' ? <>
                  {[['firstName', 'Имя', 'Alex', 'given-name']].map(([field, label, placeholder, autocomplete]) =>
                    <div className="onboarding-field" key={field}>
                      <label htmlFor={`profile-${field}`}>{label} <span>латиницей</span></label>
                      <input id={`profile-${field}`} name={field} value={form[field]} onChange={(event) => update(field, event.target.value)}
                        placeholder={placeholder} maxLength={60} autoComplete={autocomplete} spellCheck={false} lang="en"
                        aria-invalid={Boolean(fields[field])} aria-describedby={fields[field] ? `${field}-error` : undefined} />
                      {fields[field] && <p className="onboarding-error" id={`${field}-error`}>{fields[field]}</p>}
                    </div>)}
                  <div className="onboarding-field">
                    <label htmlFor="profile-birthYear">Год рождения</label>
                    <input id="profile-birthYear" name="birthYear" inputMode="numeric" maxLength={4} autoComplete="bday-year"
                      value={form.birthYear} onChange={e => update('birthYear', e.target.value.replace(/\D/g,''))}
                      placeholder="2016" aria-invalid={Boolean(fields.birthYear)} />
                    {fields.birthYear && <p className="onboarding-error">{fields.birthYear}</p>}
                  </div>
                  <NicknamePicker value={form.nickname} onChange={(value) => update('nickname', value)} error={fields.nickname}
                    suggestions={suggestions} onShuffle={() => setSuggestions(pickNicknames())} />
                </> : <div className="onboarding-field onboarding-wide">
                  <label htmlFor="profile-access-code">Персональный код</label>
                  <input id="profile-access-code" name="accessCode" className="onboarding-code-input" value={accessCode}
                    onChange={(event) => { setAccessCode(event.target.value); setError(''); }} autoComplete="off" autoCapitalize="characters"
                    spellCheck={false} maxLength={40} inputMode="numeric" placeholder="4827 1936" aria-describedby="access-code-help" />
                  <p className="onboarding-hint" id="access-code-help">8 цифр с вашей карточки. Можно вводить без пробела. Если карточки нет, обратитесь к ведущему. Старые длинные коды тоже работают.</p>
                </div>}
              </fieldset>
              {error && <p className="onboarding-error" role="alert">{error}</p>}
              <button className="onboarding-primary" type="submit" disabled={busy || (mode === 'login' && !accessCode.trim())}>
                {busy ? 'Подождите…' : mode === 'register' ? 'Создать профиль →' : 'Войти в профиль →'}
              </button>
            </form>}
            {mode === 'register' && <p className="onboarding-footnote">Имя и год рождения не показываются другим игрокам. На игровых экранах отображается никнейм.</p>}
          </>}
      </section>
      <footer className="onboarding-footer">Один профиль · Все игры DecisionLab</footer>
    </div>
  </main>;
}
