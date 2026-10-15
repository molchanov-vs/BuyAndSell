import React, { useEffect, useState } from 'react';
import { teacherRequest } from '../teacher/api.js';

const labels = { active: 'Идёт', completed: 'Завершено', reset: 'Сброшено', replayed: 'Переиграно', switched_game: 'Смена сценария', interrupted: 'Прервано' };
export default function TrackingArchive({ onUnauthorized }) {
  const [sessions, setSessions] = useState([]), [error, setError] = useState('');
  const [game, setGame] = useState(''), [status, setStatus] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null), [privateText, setPrivateText] = useState(null);
  function failed(e) { if (e.status === 401) onUnauthorized(); else setError(e.message); }
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const query = new URLSearchParams({ offset, gameId: game, status });
        if (from) query.set('from', from);
        if (to) query.set('to', `${to}T23:59:59.999Z`);
        const result = await teacherRequest(`/game-data?${query}`);
        if (live) { setSessions(result.sessions); setError(''); }
      } catch (e) { if (live) failed(e); }
    };
    load(); const timer = setInterval(load, 10000);
    return () => { live = false; clearInterval(timer); };
  }, [game, status, from, to, offset, onUnauthorized]);
  async function detail(id) {
    try { const result = await teacherRequest(`/game-data/${id}`); setSelected({ id, rows: result.rows }); setPrivateText(null); }
    catch (e) { failed(e); }
  }
  async function showPrivate() {
    try { const result = await teacherRequest(`/game-data/${selected.id}/private-observations`); setPrivateText(result.observations); }
    catch (e) { failed(e); }
  }
  const filter = setter => e => { setter(e.target.value); setOffset(0); };
  return <section className="participant-directory">
    <h1>Данные игр</h1><p>Сохранённые занятия и исследовательские выгрузки. Новые записи появляются автоматически.</p>
    <div className="tw-searchbar">
      <label>Игра<input value={game} placeholder="Все игры" onChange={filter(setGame)} /></label>
      <label>Статус<select value={status} onChange={filter(setStatus)}><option value="">Все</option>
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Начиная с<input type="date" value={from} onChange={filter(setFrom)} /></label>
      <label>По<input type="date" value={to} onChange={filter(setTo)} /></label>
    </div>
    {error && <p role="alert" className="tw-error">{error}</p>}
    <div className="tw-table-wrap"><table><thead><tr><th>Занятие</th><th>Статус</th><th>Люди / боты</th><th>Раунды</th><th>CSV</th></tr></thead>
      <tbody>{sessions.map(s => <tr key={s.id}>
        <td><button onClick={() => detail(s.id)}>{s.game_id} · {new Date(s.created_at).toLocaleString('ru')}</button></td>
        <td>{labels[s.status] || s.status}</td><td>{s.humans} / {s.bots}</td><td>{s.rounds}</td>
        <td>{[['rounds', 'Раунды'], ['actions', 'Действия'], ['events', 'События']].map(([table, label]) =>
          <a key={table} style={{ marginRight: 12 }} href={`/api/teacher/game-data/${s.id}/export?table=${table}`}>{label}</a>)}</td>
      </tr>)}</tbody></table></div>
    {!sessions.length && <p>Сохранённых занятий пока нет.</p>}
    <div className="tw-pagination">
      <button disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>Назад</button>
      <span>{sessions.length ? `${offset + 1}–${offset + sessions.length}` : '0'}</span>
      <button disabled={sessions.length < 50} onClick={() => setOffset(offset + 50)}>Далее</button>
    </div>
    {selected && <section>
      <h2>Результаты занятия</h2><p>{selected.rows.length} записей участник × раунд. Полный состав данных доступен в CSV.</p>
      <div className="tw-table-wrap"><table><thead><tr><th>Участие</th><th>Раунд</th><th>Роль</th><th>Результат</th><th>Источник</th></tr></thead>
        <tbody>{selected.rows.map(r => <tr key={`${r.round_id}:${r.participation_id}`}>
          <td>{r.is_bot ? 'Бот' : 'Участник'} {r.participation_id.slice(0, 8)}</td><td>{r.round_sequence}</td>
          <td>{r.role || '—'}</td><td>{r.round_result ?? '—'}</td><td>{r.decision_source}</td>
        </tr>)}</tbody></table></div>
      <button onClick={showPrivate}>Свободные ответы · только ведущему</button>
      {privateText && <div><p>Эти ответы не входят в исследовательские CSV.</p>
        {!privateText.length && <p>Свободных ответов нет.</p>}
        {privateText.map(r => <p key={r.action_id}>{[r.associationCustomRaw, r.emotionCustomRaw].filter(Boolean).join(' · ')}</p>)}
      </div>}
      <button onClick={() => { setSelected(null); setPrivateText(null); }}>Закрыть</button>
    </section>}
  </section>;
}
