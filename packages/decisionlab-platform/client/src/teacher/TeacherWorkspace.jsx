import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { teacherRequest } from './api.js';
import TabletReload from './TabletReload.jsx';
import TabletsPanel from './TabletsPanel.jsx';
import TrackingArchive from '../tracking/TrackingArchive.jsx';
import './TeacherWorkspace.css';


function AccessCard({ id, onClose, onUnauthorized }) {
  const dialogRef = useRef(null);
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const previousFocus = document.activeElement;
    dialogRef.current.showModal();
    return () => previousFocus?.focus();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    teacherRequest(`/participants/${id}/card`, { signal: controller.signal }).then(setCard).catch((failure) => {
      if (failure.name === 'AbortError') return;
      if (failure.status === 401) onUnauthorized();
      else setError(failure.message);
    });
    return () => controller.abort();
  }, [id, onUnauthorized]);
  async function replace() {
    setBusy(true); setError('');
    try {
      setCard(await teacherRequest(`/participants/${id}/card/replace`, { method: 'POST', body: { confirm: true } }));
      setReplacing(false); setCopied(false);
    } catch (failure) {
      if (failure.status === 401) onUnauthorized();
      else setError(failure.message);
    } finally { setBusy(false); }
  }
  async function copyCode() {
    try { await navigator.clipboard.writeText(card.manualCode); setCopied(true); }
    catch (_) { setError('Выделите код и скопируйте его вручную или сфотографируйте карточку.'); }
  }
  return createPortal(<dialog ref={dialogRef} className="access-card-dialog" aria-labelledby="access-card-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div className="access-card-shell">
      <div className="access-card-toolbar"><h2 id="access-card-title">Карточка участника</h2>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Закрыть карточку">✕</button></div>
      {!card ? <p className="access-card-status" role="status">{error || 'Загружаем карточку…'}</p> : <>
        {card.accessCode ? <article className="participant-access-card">
          <header className="access-card-brand">
            <svg className="access-card-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M32 48V35c0-9-16-7-16-17M32 35c0-9 16-7 16-17" />
                <circle cx="16" cy="12" r="5" /><circle cx="48" cy="12" r="5" /><circle cx="32" cy="53" r="5" />
              </g>
            </svg>
            <p className="access-card-wordmark">DECISION LAB</p>
            <p className="access-card-tagline">Experimental Economics · Game Theory<br />Behavioral Science</p>
          </header>
          <p className="access-card-label">КАРТОЧКА УЧАСТНИКА</p>
          <h3 className="access-card-name">{card.participant.firstName} </h3>
          <QRCodeSVG className="access-card-qr" value={card.loginUrl} size={224} level="M" marginSize={4} bgColor="#ffffff" fgColor="#191919" title="QR-код для входа в профиль" />
          <p className="access-card-instruction">Наведи камеру планшета на QR<br />и войди в игру</p>
          <div className="access-card-code"><span>Или введи свой код</span><code>{card.manualCode}</code></div>
          <p className="access-card-private">Твоя карточка для всех игр.<br />Сохрани её и не передавай другим.</p>
        </article> : <div className="access-card-legacy">
          <h3>{card.participant.firstName} </h3>
          <p>Профиль создан до появления карточек. Войдите по прежнему коду, чтобы сделать его доступным для печати, или выпустите новый код.</p>
        </div>}
        <div className="access-card-controls">
          {error && <p className="tw-error" role="alert">{error}</p>}
          {replacing ? <div className="access-card-confirm">
            <strong>Заменить код входа?</strong>
            <p>Старые QR и код перестанут работать. Участник выйдет из системы. Анкета и ID сохранятся.</p>
            <div><button className="tw-danger" onClick={replace} disabled={busy}>{busy ? 'Заменяем…' : 'Заменить код'}</button>
              <button onClick={() => setReplacing(false)} disabled={busy}>Отмена</button></div>
          </div> : <>
            {card.accessCode && <div className="access-card-actions">
              <button className="tw-primary" onClick={() => window.print()}>Печать карточки</button>
              <button onClick={copyCode}>{copied ? 'Скопировано' : 'Скопировать код'}</button>
            </div>}
            <p className="access-card-help">Можно сфотографировать или распечатать. При печати отключите колонтитулы браузера, чтобы на листе не появился адрес страницы.</p>
            <button className="tw-text-button" onClick={() => setReplacing(true)}>{card.accessCode ? 'Карточка потеряна — заменить код' : 'Выпустить новый код и карточку'}</button>
          </>}
        </div>
      </>}
    </div>
  </dialog>, document.body);
}

function ParticipantDirectory({ onUnauthorized }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [cardId, setCardId] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setOffset(0); }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    setLoading(true);
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const next = await teacherRequest(`/participants?search=${encodeURIComponent(query)}&offset=${offset}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (offset && offset >= next.total) { setOffset(Math.max(0, Math.ceil(next.total / next.limit) - 1) * next.limit); return; }
        setResult(next); setError('');
      } catch (failure) {
        if (failure.name === 'AbortError') return;
        if (failure.status === 401) onUnauthorized();
        else setError(failure.message);
      } finally { pending = false; if (!controller.signal.aborted) setLoading(false); }
    }
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [query, offset, refresh, onUnauthorized]);

  return <section className="participant-directory" aria-labelledby="directory-title">
    <header className="tw-directory-heading"><div><p className="tw-eyebrow">ОБЩИЙ РЕЕСТР · ВСЕ ИГРЫ</p>
      <h1 id="directory-title">Участники <span>{result?.total ?? '—'}</span></h1>
      <p>Анкеты и персональные карточки входа</p></div>
      <div className="tw-live"><span />Новые анкеты появляются автоматически</div>
    </header>
    <div className="tw-searchbar"><label><span>Найти участника</span><input type="search" value={search} maxLength={120}
      placeholder="Имя, никнейм или ID" onChange={(event) => setSearch(event.target.value)} /></label>
      <button onClick={() => setRefresh((value) => value + 1)} disabled={loading}>Обновить список</button></div>
    {error && <p className="tw-error" role="alert">{error}</p>}
    <div className="tw-table-wrap" aria-busy={loading}>
      <table><thead><tr><th scope="col">Имя</th><th scope="col">Никнейм</th><th scope="col">Код подключения</th><th scope="col">Год рождения</th><th scope="col">Карточка входа</th></tr></thead>
        <tbody>{result?.participants.map((person) => <tr key={person.id}>
          <td><strong>{person.firstName} </strong><span className="tw-person-id" title={person.id}>ID: {person.id}</span></td>
          <td className="tw-nickname">{person.nickname}</td>
          <td>{person.manualCode ? <code className="tw-manual-code">{person.manualCode}</code>
            : <span className="tw-code-missing">Не выпущен</span>}</td>
          <td className="tw-birthdate">{person.birthYear}</td>
          <td><button className="tw-card-button" onClick={() => setCardId(person.id)} aria-label={`Открыть QR: ${person.firstName}`}>Открыть QR ↗</button></td>
        </tr>)}</tbody></table>
      {(!result || result.participants.length === 0) && <div className="tw-empty"><h2>{loading ? 'Загружаем участников…' : query ? 'Участники не найдены' : 'Ждём первых участников'}</h2>
        <p>{!loading && (query ? 'Попробуйте другое имя, никнейм или ID.' : 'После заполнения анкеты участник появится здесь. Откройте его карточку, чтобы выдать QR для следующих входов.')}</p></div>}
    </div>
    <footer className="tw-directory-footer"><p>Анкеты видны только ведущему. На игровых экранах — никнеймы.</p>
      <div className="tw-pagination"><button disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>← Назад</button>
        <span>{result?.total ? `${offset + 1}–${offset + result.participants.length} из ${result.total}` : '0 участников'}</span>
        <button disabled={loading || !result || offset + result.limit >= result.total} onClick={() => setOffset(offset + 50)}>Далее →</button></div></footer>
    {cardId && <AccessCard id={cardId} onClose={() => { setCardId(null); setRefresh((value) => value + 1); }} onUnauthorized={onUnauthorized} />}
  </section>;
}

export default function TeacherWorkspace({ children, onUnauthorized, onLogout, playerScreenCount }) {
  const [tab, setTab] = useState('game');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const unauthorized = useCallback(() => onUnauthorized(), [onUnauthorized]);
  async function logout() {
    setBusy(true); setError('');
    try { await teacherRequest('/logout', { method: 'POST' }); onLogout(); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    const controller = new AbortController();
    const check = () => teacherRequest('/session', { signal: controller.signal }).then((session) => {
      if (!session.authenticated) unauthorized();
    }).catch(() => {});
    const timer = setInterval(check, 60000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [unauthorized]);
  return <div className="teacher-workspace">
    <nav className="tw-nav" aria-label="Панель ведущего"><strong>DecisionLab <span>ВЕДУЩИЙ</span></strong>
      <div><button aria-pressed={tab === 'game'} onClick={() => setTab('game')}>Игра</button>
        <button aria-pressed={tab === 'participants'} onClick={() => setTab('participants')}>Участники</button>
        <button aria-pressed={tab === 'tablets'} onClick={() => setTab('tablets')}>Планшеты</button>
        <button aria-pressed={tab === 'tracking'} onClick={() => setTab('tracking')}>Данные игр</button></div>
      <div className="tw-nav-actions"><TabletReload onUnauthorized={unauthorized} />
        <button className="tw-logout" onClick={logout} disabled={busy}>{busy ? 'Выходим…' : 'Выйти'}</button></div>
    </nav>
    {error && <p className="tw-error tw-global-error" role="alert">{error}</p>}
    <div hidden={tab !== 'game'}>{children}</div>
    {tab === 'participants' && <ParticipantDirectory onUnauthorized={unauthorized} />}
    {tab === 'tablets' && <TabletsPanel onUnauthorized={unauthorized} playerScreenCount={playerScreenCount} />}
    {tab === 'tracking' && <TrackingArchive onUnauthorized={unauthorized} />}
  </div>;
}
