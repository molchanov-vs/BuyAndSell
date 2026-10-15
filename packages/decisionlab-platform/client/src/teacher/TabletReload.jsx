import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { teacherRequest } from './api.js';

export default function TabletReload({ onUnauthorized }) {
  const dialogRef = useRef(null);
  const buttonRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  function open() {
    setError(''); setResult(null);
    dialogRef.current.showModal();
  }
  function close() {
    if (busy) return;
    dialogRef.current.close();
    buttonRef.current?.focus();
  }
  async function reload() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const response = await teacherRequest('/tablets/reload', { method: 'POST', body: { confirm: true } });
      if (active.current) setResult(response);
    } catch (failure) {
      if (!active.current) return;
      if (failure.status === 401) onUnauthorized();
      else setError(failure.message);
    } finally { if (active.current) setBusy(false); }
  }
  return <>
    <button ref={buttonRef} className="tw-tablet-reload" onClick={open}><span aria-hidden="true">↻</span> Обновить экраны планшетов</button>
    {createPortal(<dialog ref={dialogRef} className="tw-reload-dialog" aria-labelledby="tablet-reload-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <h2 id="tablet-reload-title">{result ? 'Обновление экранов' : 'Обновить экраны планшетов?'}</h2>
      {result ? <div role="status">
        <p className="tw-reload-result">{result.connected === 0 ? 'Нет подключённых экранов.'
          : `Команда доставлена: ${result.acknowledged} из ${result.connected}.`}</p>
        <p>{result.connected === 0 ? 'Откройте игру на планшетах и повторите попытку.'
          : result.acknowledged === result.connected ? 'Экраны загружают свежую версию игры. Участникам с сохранённым профилем нужно подтвердить, что это они.'
            : 'Часть экранов не подтвердила получение команды. Проверьте их подключение к игровой сети.'}</p>
        <p className="tw-reload-note">После первого добавления этой функции уже открытые старые страницы нужно один раз обновить вручную или перезагрузить планшеты.</p>
      </div> : <>
        <p>На всех подключённых экранах участников, включая онбординг, откроется свежая версия игры.</p>
        <p className="tw-reload-warning">Незавершённые анкеты очистятся. Участникам с сохранённым профилем нужно будет снова подтвердить вход.</p>
        <p>Профили и результаты игры сохранятся. Панель ведущего и общий экран останутся открытыми. Обновление доступно между раундами.</p>
      </>}
      {error && <p className="tw-error" role="alert">{error}</p>}
      <div className="tw-reload-actions">
        <button type="button" onClick={close} disabled={busy} autoFocus>{result ? 'Готово' : 'Отмена'}</button>
        {!result && <button type="button" className="tw-reload-confirm" disabled={busy} onClick={reload}>{busy ? 'Отправляем команду…' : 'Обновить все экраны'}</button>}
      </div>
    </dialog>, document.body)}
  </>;
}
