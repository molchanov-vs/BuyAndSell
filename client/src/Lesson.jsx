import { DivisionChart, discussionGuide } from './Division.jsx';
import React from 'react';
import {PairBreakdown} from './RoundReview.jsx';
import {PrivateReview, ReviewControls, ScenarioReview, slideGuide} from './ScenarioReview.jsx';
import './lesson.css';
import { ChartControls, ChartFinding } from './ExperimentChart.jsx';
import guide from './lesson.json';

const names = ['Открытая сделка','Скрытая информация','Переговоры','Повторные пары','Общий рынок'];
const pct = (n,d) => d ? Math.round(n*100/d)+'%' : '—';
const success = p => ['first','counter'].includes(p.outcome);

function Outcomes({rounds,order}) {
  const pairs = rounds.flatMap(r=>r.pairs);
  const groups = order===2 ? [
    ['Договорились',success,'green'],
    ['Цена за границей партнёра',p=>p.outcome==='outside','orange'],
    ['Могли принять, но отказались',p=>p.outcome==='rejected','purple'],
    ['Время вышло',p=>p.outcome==='timeout','gray'],
    ['Остановил ведущий',p=>p.outcome==='unfinished','gray']
  ] : [
    ['С первой цены',p=>p.outcome==='first','green'],
    ['После встречной цены',p=>p.outcome==='counter','purple'],
    ['Без сделки',p=>!success(p),'gray']
  ];
  return <>
    {groups.map(([label,filter,color])=>{
      const n=pairs.filter(filter).length;
      return <div key={label} className="labRow">
        <div>{label}</div><div className="labTrack"><i className={color} style={{width:pct(n,pairs.length)}}/></div>
        <strong>{n} · {pct(n,pairs.length)}</strong>
      </div>;
    })}
    <p>Всего переговоров · {pairs.length}</p>
  </>;
}

function Heat({rounds}) {
  const ids=[...new Set(rounds.flatMap(r=>r.pairs.map(p=>p.group)))];
  return <>
    <div className="labKey"><span className="green">У каждого 40–60%</span><span className="orange">Другая пропорция</span><span>Без сделки</span></div>
    <div className="labGrid">{ids.map((id,i)=>
      <div className="labHeat" key={id}><b>№{i+1}</b>{rounds.map(r=>{
        const pair=r.pairs.find(p=>p.group===id);
        const equal=pair && pair.possible>0 && Math.min(pair.buyer,pair.seller)>=.4*pair.possible;
        return <span key={r.roundNumber} className={!pair?'absent':!success(pair)?'gray':equal?'green':'orange'}>
          {r.roundNumber} { !pair?'·':!success(pair)?'×':equal?'≈':'≠' }
        </span>;
      })}</div>)}</div>
    <p>Каждая строка — одна пара. Цифры в цветных ячейках обозначают раунды.{rounds.length>=3?' С третьего раунда роли поменялись.':''}</p>
  </>;
}

function Market({round}) {
  const {prices,buyers,sellers}=round;
  const max=Math.max(1,...buyers,...sellers,...prices.map(p=>p.price));
  const end=Math.ceil(Math.max(1,...prices.map(p=>p.seconds)));
  const count=Math.max(1,buyers.length,sellers.length);
  const y=v=>235-200*v/max;
  const x=v=>45+390*v;
  const steps=values=>values.map((v,i)=>(i?'V'+y(v):'M45 '+y(v))+'H'+x((i+1)/count)).join('');
  return <div className="labMarket">{[true,false].map(time=>
    <div key={String(time)}>
      <b>{time?'Цены сделок по времени':'Спрос и предложение'}</b>
      <svg viewBox="0 0 465 282" role="img" aria-label={time?'Каждая точка обозначает цену сделки':'Пределы покупателей и продавцов по числу товаров'}>
        {[...new Set([0,Math.round(max/4),Math.round(max/2),Math.round(max*.75),max])].map(v=>
          <g key={v}><path d={'M45 '+y(v)+'H435'} stroke="#d3dce6"/><text x="34" y={y(v)+6} textAnchor="end">{v}</text></g>)}
        {time ? prices.map((p,i)=><circle key={i} cx={x(p.seconds/end)} cy={y(p.price)} r="6" fill="#6048bc" stroke="white"/>) :
          [buyers,sellers].map((vs,i)=><path key={i} d={steps(vs)} fill="none" stroke={i?'#d86a19':'#1466b8'} strokeWidth="4"/>)}
        <text x="45" y="266">0</text><text x="435" y="266" textAnchor="end">{time?end+' сек.':count+' шт.'}</text>
      </svg>
      {time ? (prices.length?'Сделок за раунд · '+prices.length:'Сделок пока нет') :
        <div className="labKey"><span>Покупатели</span><span>Продавцы</span></div>}
    </div>)}</div>;
}

function Comparison({data}) {
  return <>
    {names.map((name,i)=>{
      const r=data[i+1];
      return <div className="labRow" key={name}>
        <div>{name}<small>{r?'Раундов '+r.rounds+' · сделок '+r.deals+(i<4?' из '+r.attempts:''):'Ещё не играли'}</small></div>
        <div className="labTrack"><i className="green" style={{width:r?.possible?pct(r.earned,r.possible):0}}/></div>
        <strong>{r?pct(r.earned,r.possible):'—'}{r && <small>{r.earned} из {r.possible}</small>}</strong>
      </div>;
    })}
    <p>Сколько выгоды получили из всей возможной. На рынке учитываем лучший подбор партнёров.</p>
  </>;
}

export function LessonChart({state,compare=false}) {
  const rounds=state.discussionRounds || [];
  const round=rounds.at(-1);
  const order=compare?0:state.scenario.order;
  const intro=discussionGuide(state,compare);
  if (intro) return <DivisionChart state={state} info={intro}/>;
  if (slideGuide(state)) return <ScenarioReview state={state} name={names[order-1]}/>;
  const info=guide[order];
  return <article className="labChart">
    <div className="labTag">DecisionLab · {compare?'Итоги занятия':names[order-1]+(round && [1,5].includes(order)?' · Раунд '+round.roundNumber:' · Все завершённые раунды')}</div>
    <h2>{info.title}</h2>
    {compare ? <Comparison data={state.comparison || {}}/> : !round ? <p>Диаграмма появится после завершения раунда.</p> :
      order===1 ? <>
        <PairBreakdown pairs={state.review?.pairs || state.history.at(-1).pairs.slice(0,6)}/>
        <p>Выгода за весь раунд · {round.earned} из {round.possible} монет{state.review?.pages>1 && ' · Страница '+(state.review.page+1)+' из '+state.review.pages}</p>
      </> : order===4 ? <Heat rounds={rounds}/> :
      order===5 ? <Market round={round}/> : <Outcomes rounds={rounds} order={order}/>}
    <footer>{info.question}</footer>
    {!compare && round && <p className="labConclusion">{info.conclusion}</p>}
  </article>;
}

export function LessonPanel({state,emit,children,collecting,onManage}) {
  const order=state.scenario.order;
  const rounds=state.discussionRounds || [];
  const compare=state.dashboardView==='comparison';
  const comparingIntro=state.dashboardView==='experiments';
  const currentGuide=slideGuide(state);
  const info=currentGuide || discussionGuide(state,compare) || guide[compare?0:order];
  const locked=state.phase==='decision'||collecting;
  const row=state.comparison?.[order];
  const show=(view,chart)=>emit('teacher_dashboard_view',{view,chart});
  return <section className="teacherGrid">
    <div className="teacherMain">
      <section className="panel labButtons">
        {!compare && (state.scenario.division || comparingIntro) && typeof state.includeIntroBots==='boolean' &&
          <button type="button" className="ghost" role="switch" aria-checked={state.includeIntroBots}
            aria-label="Учитывать пары с ботами"
            onClick={()=>emit('teacher_intro_bots',{enabled:!state.includeIntroBots})}>
            {state.includeIntroBots?'С ботами ✓':'Без ботов'}
          </button>}
        <button className="primary" disabled={locked||!rounds.length} aria-pressed={state.dashboardView==='lesson'} onClick={()=>show('lesson')}>Результаты и обсуждение</button>
        {Object.keys(state.intro || {}).length>0 && <button className="primary" disabled={locked} aria-pressed={comparingIntro} onClick={()=>show('experiments')}>Сравнить две игры</button>}
        <button className="primary" disabled={locked||!Object.keys(state.comparison||{}).length} aria-pressed={compare} onClick={()=>show('comparison')}>Сравнить сценарии</button>
        {(compare||comparingIntro||state.dashboardView==='lesson') && <button className="ghost" onClick={()=>show(state.phase==='lobby'?'join':'summary')}>Вернуть общий экран</button>}
        {state.phase==='game_over' && <button className="ghost" onClick={onManage}>К выбору сценария</button>}
        <small>{locked?'Дождитесь окончания раунда или опроса.':compare||comparingIntro||state.dashboardView==='lesson'?'Сейчас на общем экране и планшетах':'Только на пульте. Нажмите «Результаты и обсуждение», чтобы показать классу.'}</small>
      </section>
      {!state.scenario.division && state.reviewRoster?.length>0 && !compare && !comparingIntro &&
        <ReviewControls key={state.activeScenarioId} state={state} show={show} locked={locked}/>}
      {comparingIntro && state.introChart && <ChartControls index={state.introChart || 1} disabled={locked} onSelect={n=>show('experiments',n)}/>}
      {comparingIntro && !state.introChart && <p>Для переключения шести графиков перезапустите сервер после занятия.</p>}
      <LessonChart state={state} compare={compare}/>
      {state.scenario.division && state.reviewRoster?.length>0 && !compare && !comparingIntro &&
        <PrivateReview key={state.activeScenarioId} people={state.reviewRoster}/>}
    </div>
    <aside className="teacherSide">
      {state.phase==='game_over' && children}
      <section className="panel labGuide"><h2>Подсказки ведущему</h2>
        {info.predict && <><b>До показа</b><p>{info.predict}</p></>}
        <b>На что обратить внимание</b><p>{info.note}</p>
        {row && !comparingIntro && !compare && rounds.length>0 && <p>За все раунды получили {row.earned} из {row.possible} монет. Упущено {row.possible-row.earned}.</p>}
        {order===3 && !comparingIntro && !compare && state.comparison?.[2] && rounds.length>0 && <p>Доля сделок без встречной цены в сценарии 2 — {pct(state.comparison[2].deals,state.comparison[2].attempts)}. В сценарии 3 с правом ответа — {pct(row.deals,row.attempts)}.</p>}
        {comparingIntro && <><b>Что получилось у класса</b><p><ChartFinding state={state}/></p>
          <b>Вывод для обсуждения</b><p>{info.conclusion}</p></>}
        <b>Обсудите</b><p>{info.ask || info.question}</p>
      </section>
      {state.phase!=='game_over' && children}
    </aside>
  </section>;
}
