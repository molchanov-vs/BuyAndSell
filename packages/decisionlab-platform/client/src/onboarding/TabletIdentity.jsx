import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createTabletPresence } from './tabletPresence.js';
import './TabletIdentity.css';

async function request(path, body) {
  const response = await fetch(`/api/tablets${path}`, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-MindLab-Client': 'tablet' },
    signal: AbortSignal.timeout(8000), ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось связаться с сервером.');
  return result;
}

function TabletSetup({ number, onClose, onSaved }) {
  const dialog = useRef(null);
  const [value, setValue] = useState(number || '');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    return () => previous?.focus();
  }, []);
  async function submit(event) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const result = await request('/enroll', { number: value, password, ...(apiKey ? { apiKey } : {}) });
      setSaved(result); onSaved(result.number);
    } catch (failure) { setError(failure.message || 'Нет связи с сервером.'); }
    finally { setBusy(false); setPassword(''); setApiKey(''); }
  }
  return createPortal(<dialog ref={dialog} className="tablet-setup" aria-labelledby="tablet-setup-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header><h2 id="tablet-setup-title">Настройка планшета</h2><button type="button" onClick={onClose} disabled={busy} aria-label="Закрыть настройку">✕</button></header>
    {saved ? <>
      <p className="tablet-saved" role="status">Планшет №{saved.number} сохранён</p>
      <p>После подтверждения профиля имя участника появится у ведущего автоматически.</p>
      <details><summary>Подключить заряд FreeKiosk</summary>
        <p>В FreeKiosk откройте Settings → Advanced → REST API. Укажите порт 8080 и этот API Key, затем включите Enable REST API. Планшет и сервер должны быть в одной локальной сети.</p>
        <code className="tablet-api-key">{saved.apiKey}</code>
        <p>Ключ также доступен ведущему во вкладке «Планшеты».</p>
      </details>
      <button className="tablet-primary" type="button" onClick={onClose}>Готово</button>
    </> : <form onSubmit={submit}>
      <p>Введите номер с наклейки. Он закрепится за этим планшетом и сохранится при смене участника.</p>
      <label>Номер планшета<input autoFocus name="tabletNumber" inputMode="numeric" value={value} maxLength={3} placeholder="01"
        onChange={event => setValue(event.target.value.replace(/\D/g, ''))} required /></label>
      <label>Пароль ведущего<input name="teacherPassword" type="password" autoComplete="off" value={password}
        onChange={event => setPassword(event.target.value)} required /></label>
      <details><summary>FreeKiosk уже настроен</summary><p>Если REST API уже включён, укажите существующий ключ. Иначе новый ключ будет создан автоматически.</p>
        <label>Ключ API FreeKiosk<input type="password" value={apiKey} autoComplete="off" onChange={event => setApiKey(event.target.value)} minLength={16} maxLength={128} /></label></details>
      {error && <p className="tablet-error" role="alert">{error}</p>}
      <button className="tablet-primary" disabled={busy || !value || !password}>{busy ? 'Сохраняем…' : 'Сохранить номер'}</button>
    </form>}
  </dialog>, document.body);
}

export default function TabletIdentity({ confirmed }) {
  const [number, setNumber] = useState(null);
  const [open, setOpen] = useState(false);
  const presence = useRef(null);
  useEffect(() => {
    const monitor = createTabletPresence({ request: value => request('/heartbeat', { confirmed: value }), onStatus: value => setNumber(value.number) });
    presence.current = monitor;
    monitor.update(false);
    const refresh = () => monitor.refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { monitor.stop(); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  useEffect(() => { presence.current?.update(confirmed); }, [confirmed]);
  return <>
    {!confirmed && <button className="tablet-identity-button" type="button" onClick={() => setOpen(true)} aria-label="Настройка номера планшета">
      {number ? `Планшет №${number}` : 'Настроить планшет'} <span aria-hidden="true">⚙</span>
    </button>}
    {open && <TabletSetup number={number} onClose={() => setOpen(false)} onSaved={value => { setNumber(value); presence.current?.refresh(); }} />}
  </>;
}
