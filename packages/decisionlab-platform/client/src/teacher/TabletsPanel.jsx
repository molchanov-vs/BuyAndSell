import React, { useEffect, useState } from 'react';
import { teacherRequest } from './api.js';
import './TabletsPanel.css';

const time = value => value ? new Date(value).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'ещё не подключался';
function Battery({ battery, stale }) {
  if (battery.level === null) return <><span className="tp-muted">Нет данных</span><small>{battery.error === 'auth' ? 'Проверьте ключ FreeKiosk' : 'Ожидаем FreeKiosk'}</small></>;
  return <><span className={`tp-battery ${stale ? 'tp-muted' : battery.level <= 10 ? 'tp-critical' : battery.level <= 20 ? 'tp-low' : ''}`}>
    <span className="tp-battery-icon" aria-hidden="true"><i style={{ width: `${battery.level}%` }} /></span>
    {battery.level}% {battery.charging && <span title="Подключён к зарядке">⚡</span>}</span>
    <small>{stale ? 'Последние данные · ' : battery.charging ? 'Заряжается · ' : ''}{time(battery.updatedAt)}</small></>;
}
export default function TabletsPanel({ onUnauthorized, playerScreenCount }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [key, setKey] = useState(null);
  const [keyError, setKeyError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      const attempt = new AbortController();
      const abort = () => attempt.abort();
      controller.signal.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, 8000);
      try {
        const value = await teacherRequest('/tablets', { signal: attempt.signal });
        if (!controller.signal.aborted) { setResult(value); setError(''); }
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure.status === 401) onUnauthorized();
        else setError(failure.name === 'AbortError' ? 'Сервер не отвечает.' : failure.message);
      } finally { clearTimeout(timeout); controller.signal.removeEventListener('abort', abort); pending = false; }
    }
    load();
    const timer = setInterval(load, 5000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [onUnauthorized, refresh]);
  async function showKey(number) {
    if (busy) return;
    setKeyError(''); setBusy(true);
    try { const value = await teacherRequest(`/tablets/${number}/key`); setKey({ number, value: value.apiKey }); }
    catch (failure) { if (failure.status === 401) onUnauthorized(); else setKeyError(failure.message); }
    finally { setBusy(false); }
  }
  const tablets = result?.tablets || [];
  const online = error ? 0 : tablets.filter(t => t.online).length;
  const low = tablets.filter(t => !t.battery.stale && t.battery.level !== null && t.battery.level <= 20).length;
  return <section className="participant-directory tablets-panel" aria-labelledby="tablets-title">
    <header className="tw-directory-heading"><div><p className="tw-eyebrow">УСТРОЙСТВА · ВСЕ ИГРЫ</p>
      <h1 id="tablets-title">Планшеты <span>{result ? tablets.length : '—'}</span></h1>
      <p>Номера с наклеек, участники и состояние устройств</p></div>
      <button type="button" onClick={() => setRefresh(v => v + 1)}>Обновить</button>
    </header>
    <div className="tp-summary">
      {playerScreenCount != null && <div><strong>{playerScreenCount}</strong><span>экранов на связи, включая вход без номера</span></div>}
      <div><strong>{error ? '—' : `${online} / ${tablets.length}`}</strong><span>номерных планшетов на связи</span></div>
      <div><strong>{error ? '—' : tablets.filter(t => t.online && t.participant).length}</strong><span>подтвердили профиль</span></div>
      <div className={low && !error ? 'tp-low' : ''}><strong>{error ? '—' : low}</strong><span>заряд 20% и ниже</span></div></div>
    {error && <p className="tw-error" role="alert">{error} Показаны последние данные; текущее состояние неизвестно.</p>}
    {keyError && <p className="tw-error" role="alert">{keyError}</p>}
    <div className="tw-table-wrap"><table><thead><tr><th scope="col">Планшет</th><th scope="col">Участник</th><th scope="col">Заряд</th><th scope="col">Связь с игрой</th><th scope="col">Настройка заряда</th></tr></thead>
      <tbody>{tablets.map(tablet => <tr key={tablet.id}>
        <td><strong className="tp-number">№{tablet.number}</strong><small>{tablet.ip || 'Адрес Wi-Fi не определён'}</small></td>
        <td>{tablet.participant ? <><strong>{tablet.participant.firstName}</strong><small>{tablet.participant.nickname}{(!tablet.online || error) && ' · последний участник'}</small></>
          : <span className="tp-muted">Ожидает входа</span>}</td>
        <td><Battery battery={tablet.battery} stale={Boolean(error) || tablet.battery.stale} /></td>
        <td><span className={`tp-connection ${tablet.online && !error ? 'tp-online' : ''}`}><i />{error ? 'Неизвестно' : tablet.online ? 'На связи' : 'Нет связи'}</span>
          <small>Последний сигнал: {time(tablet.lastSeen)}</small></td>
        <td><button type="button" onClick={() => showKey(tablet.number)} disabled={busy}>Подключить FreeKiosk</button></td>
      </tr>)}</tbody></table>
      {!tablets.length && <div className="tw-empty"><h2>{result ? 'Нет планшетов с настроенным номером' : error ? 'Нет данных о планшетах' : 'Загружаем планшеты…'}</h2>
        <p>На экране входа участника нажмите «Настроить планшет», введите номер с наклейки и пароль ведущего.</p></div>}
    </div>
    {key && <aside className="tp-key" aria-label={`Настройка FreeKiosk на планшете ${key.number}`}>
      <div><strong>Заряд планшета №{key.number}</strong><button type="button" onClick={() => setKey(null)}>Скрыть ключ</button></div>
      <p>В FreeKiosk: Settings → Advanced → REST API. Включите Enable REST API, порт 8080. Вставьте этот ключ в API Key. Для мониторинга можно отключить Allow Remote Control.</p>
      <code>{key.value}</code>
      <p>Планшет и сервер игры должны быть в одной локальной сети. Данные появятся в течение 30 секунд.</p>
    </aside>}
    <p className="tp-footnote">Связь проверяется каждые 10 секунд; отсутствие сигнала более 35 секунд считается потерей связи. Заряд обновляется каждые 30 секунд. При смене участника номер планшета сохраняется.</p>
  </section>;
}
