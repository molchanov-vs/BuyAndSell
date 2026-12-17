import React, { useState } from 'react';
import './division.css';
import ideas from './division.json';
import charts from './compare.json';
import { ExperimentChart } from './ExperimentChart.jsx';

export function Distribution({state,ask,error}) {
  const {me,pair,isPaused}=state;
  const [amount,choose]=useState(50);
  const veto=state.activeScenarioId==='ultimatum';
  const proposer=me.role==='buyer';
  if (!pair) return <p>Пока нет пары. Подожди следующего раунда.</p>;
  const pending=pair.status==='offer_pending';
  const done=pair.status==='deal'||pair.status==='no_deal';
  const declined=pair.noDealReason==='rejected';
  const sending=proposer && !pending && !done;
  const share=pair.share ?? amount;
  const own=proposer?100-share:share;
  const result=pair.status==='no_deal'?'Вы оба получили 0 монет.':'';
  const split='Тебе — '+own+', партнёру — '+(100-own)+'.';
  const change=n=>{choose(Math.max(0,Math.min(100,n)))};
  return <main className="divide">
    <strong>{state.scenario.shortTitle} · {proposer?'Ты делишь 100 монет':veto?'Ты решаешь, принять ли раздел':'Ты получаешь монеты'}{me.botPartner?' · Партнёр — бот':''}</strong>
    <h1>{done ? (declined?'Предложение отклонено':result?'Время для решения закончилось':'Монеты разделены')
      :sending?'Сколько отдашь партнёру?' :pending?(proposer?'Ждём ответа партнёра':'Согласишься на такой раздел?'):'Партнёр делит 100 монет'}</h1>
    <p>{done ? (result||'Посмотри, сколько досталось каждому.') :
      veto?'Если получатель откажется, оба получат ноль. Изменить предложение нельзя.':
      'Решение того, кто делит монеты, окончательное. Получатель не может отказаться.'}</p>
    {(sending||pair.share!==null) && <>
      <div className="splitNumbers"><span>Тебе <b>{result?0:own}</b></span><span>Партнёру <b>{result?0:100-own}</b></span></div>
      {!result && <div className="splitStripe"><div style={{width:own+'%'}}/></div>}
      {result && <p>Предложение до завершения раунда. {split}</p>}
    </>}
    {sending && <>
      <div className="splitControls">
        <button disabled={isPaused||amount===100} onClick={()=>change(amount+1)} aria-label="Отдать ещё монету">−</button>
        <input aria-label="Сколько оставить себе" type="range" min="0" max="100" step="1" value={own} disabled={isPaused} onChange={e=>change(100-Number(e.target.value))}/>
        <button disabled={isPaused||amount===0} onClick={()=>change(amount-1)} aria-label="Оставить ещё монету себе">+</button>
      </div>
      <p>Сдвигай ползунок вправо, чтобы оставить себе больше.</p>
      <button className="primary" disabled={isPaused} onClick={()=>ask('offer_price',{price:share},veto?'Отправить предложение?':'Разделить монеты?',split+(veto?' Партнёр сможет принять или отказаться.':' Изменить раздел будет нельзя.'),'Подтвердить')}>{veto?'Предложить раздел':'Разделить монеты'}</button>
    </>}
    {pending && !proposer && veto && <div className="splitControls">
      <button disabled={isPaused} onClick={()=>ask('reject_offer',{},'Отказаться?','Оба получите 0 монет. Решение окончательное.','Отказаться',true)}>Отказаться</button>
      <button className="primary" disabled={isPaused} onClick={()=>ask('accept_offer',{},'Принять предложение?',split+' Решение окончательное.','Принять')}>Принять</button>
    </div>}
    {isPaused && <p>Пауза. Дождись продолжения.</p>}
    {error && <p className="error">{error}</p>}
  </main>;
}

export function discussionGuide(state, compare) {
  if (state.dashboardView==='experiments') return charts[(state.introChart || 1)-1];
  if (!compare && state.scenario.division) return ideas[state.activeScenarioId];
}

function metric(r) {
  return r?.count ? r.mean.toLocaleString('ru-RU') : '—';
}
function note(r) {
  if (r?.excluded) return 'Исключено пар с ботами за все раунды · '+r.excluded;
  if (r?.botPairs) return (r.simulated?'Все пары с ботами · ':'Включено пар с ботами за все раунды · ')+r.botPairs;
  return '';
}
export function DivisionChart({state, info}) {
  if (state.dashboardView==='experiments') return <ExperimentChart state={state} info={info}/>;
  const veto=state.activeScenarioId==='ultimatum';
  const data=state.intro || {};
  const r=state.phase==='lobby' ? null : data[state.activeScenarioId];
  const responses=r ? r.accepted+r.refused : 0;
  const top=Math.max(1,...(r?.groups||[]).map(g=>g.count));
  return <article className="labChart introPlot">
    <div className="labTag">DecisionLab · {state.scenario.shortTitle}</div>
    <h2>{info.title}</h2>
    {!r ? <p>Дождитесь окончания раунда.</p> :
      r.excluded && !r.count && !r.skipped ? <p>Без ботов нет пар для анализа. {note(r)}</p> : <>
      <div className="introNumbers">В среднем партнёру предложили <b>{metric(r)} из 100</b> · Поровну <b>{r.groups[5].count} из {r.count}</b></div>
      <div className="introBars">{r.groups.map(g=><div key={g.label}>
        <b>{g.count}</b><div style={{height:(g.count/top*7)+'em'}}>
          <i style={{height:(g.count?100*g.accepted/g.count:0)+'%'}}/>
          <i style={{height:(g.count?100*g.refused/g.count:0)+'%'}}/>
        </div><span>{g.label}</span>
      </div>)}</div>
      <div className="introLegend">Монет партнёру {veto && <><span>Принято · {r.accepted}</span><span>Отклонено · {r.refused}</span></>}<span>Без решения · {r.skipped}</span></div>
      {veto && responses>0 && <p>Отказов · {r.refused} из {responses} ({Math.round(100*r.refused/responses)}%). Из-за них получатели потеряли {r.recipientLoss} монет, а их партнёры — {r.proposerLoss}.</p>}
      {note(r) && <small>{note(r)}</small>}
    </>}
    <footer>{info.question}</footer>
    {r && <p>{info.conclusion}</p>}
  </article>;
}
