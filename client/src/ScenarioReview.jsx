import React, {useState} from 'react';
import {ChevronLeft, ChevronRight, Monitor, Users, UserRound} from 'lucide-react';
import guide from './review.json';
import './scenarioReview.css';

const fmt = n => n == null ? '—' : n.toLocaleString('ru-RU',{maximumFractionDigits:1});
const pct = (n,d) => d ? 100*n/d+'%' : '0%';
const total = (list,key) => list.reduce((sum,r)=>sum+(r?.[key] ?? 0),0);
const who = p => p.name + (p.bot && !p.name.endsWith('Bot') ? ' · бот' : '');
const role = r => r==='buyer' ? 'Покупатель' : 'Продавец';
const infoFor = (kind,order) => {
  if (kind==='focus') return guide['focus'+order];
  return kind==='trend' && order===1 ? guide.trainingTrend : guide[kind];
};
export const slideGuide = state => infoFor(state.review?.kind,state.scenario.order);

export function ReviewControls({state,show,locked}) {
  const {review,reviewRoster:people,scenario}=state;
  const [selected,select] = useState(review?.kind==='player' ? review.page : 0);
  const position = people[selected] ? selected : 0;
  const project = (kind,page=0) => {
    if (kind==='player') select(page);
    show('lesson',{kind,page});
  };
  const pages = review?.pages || 1;
  return <section className="panel reviewNav" aria-label="Графики сценария">
    <div className="reviewNavTop">
      <b><Monitor size={19}/>Показать классу</b>
      {pages>1 && <div>
        <button aria-label="Предыдущая страница" disabled={locked||!review.page} onClick={()=>project(review.kind,review.page-1)}><ChevronLeft/></button>
        {review.page+1} / {pages}
        <button aria-label="Следующая страница" disabled={locked||review.page+1>=pages} onClick={()=>project(review.kind,review.page+1)}><ChevronRight/></button>
      </div>}
    </div>
    <nav>
      {['overview','prices','gains',...(state.history.length>1 ? ['trend'] : []),'focus','players'].map(kind=>
        <button key={kind} aria-pressed={review?.kind===kind} disabled={locked} onClick={()=>project(kind)}>
          {kind==='players' && <Users size={17}/>}{infoFor(kind,scenario.order)?.short || 'Обзор'}
        </button>)}
    </nav>
    <div className="reviewPersonPicker">
      <select aria-label="Игрок для разбора" value={position} onChange={e=>select(Number(e.target.value))}>
        {people.map((p,i)=><option key={i} value={i}>{who(p)}</option>)}
      </select>
      <button disabled={locked||!people.length} onClick={()=>project('player',position)}>
        <UserRound size={18}/>Показать игрока
      </button>
    </div>
  </section>;
}

function Prices({rows}) {
  const sales=rows.filter(r=>r.count);
  if (!sales.length) return <p>Пока нет сделок. Вспомните, с какой цены начинались переговоры.</p>;
  const min=Math.min(...sales.map(r=>r.low)), max=Math.max(...sales.map(r=>r.high));
  const x = v => max===min ? '50%' : pct(v-min,max-min);
  return <>
    <div className="rvPrice rvHead"><span>Раунд</span><span>Сделок</span><span>Мин. – макс.</span>
      <span className="rvScale"><span>{min}</span><span>{max===min?'':max}</span></span><span>Средняя</span>
    </div>
    {rows.map(r=><div className="rvPrice rvRow" key={r.roundNumber}>
      <b>№{r.roundNumber}</b><span>{r.count}</span>
      {r.count ? <>
        <span>{r.low===r.high ? r.low : r.low+' – '+r.high}</span>
        <div className="rvRange">
          <i style={{left:x(r.low), width:pct(r.high-r.low,max-min)}}/>
          <b style={{left:x(r.mean)}}/>
        </div>
        <strong>{fmt(r.mean)}</strong>
      </> : <span className="rvNoPrice">Без сделки</span>}
    </div>)}
    <p>Все цены в монетах. Полоса показывает разброс цен, точка — среднюю цену.</p>
  </>;
}

function Shares({rows,examples=false}) {
  return <>
    <div className="rvShares rvHead">
      <span>{examples?'Цена':'Раунд'}</span><span className="rvBuyer">{examples?'Покупатель':'Покупатели'}</span>
      <span className="rvSeller">{examples?'Продавец':'Продавцы'}</span><span>Упущено</span>
    </div>
    {rows.map((r,i)=>{
      const possible=r.buyer+r.seller+r.missed;
      return <div key={i} className="rvShares rvRow">
        <b>{examples?r.price:'№'+r.roundNumber}</b><strong className="rvBuyer">{r.buyer}</strong>
        <div className="rvRail" aria-hidden="true">
          <i className="rvBuyer" style={{width:pct(r.buyer,possible)}}/>
          <i className="rvSeller" style={{width:pct(r.seller,possible)}}/>
          <i className="rvMissed" style={{width:pct(r.missed,possible)}}/>
        </div>
        <strong className="rvSeller">{r.seller}</strong><strong>{r.missed}</strong>
      </div>;
    })}
    {examples ? <p>Пример с вашими границами. При сделке двое делят {rows[0].buyer+rows[0].seller} монет. При отказе оба получают ноль.</p> :
      <p>Всего получили <b>{total(rows,'buyer')+total(rows,'seller')} из {total(rows,'possible')}</b> монет. Штриховка показывает упущенную выгоду.</p>}
  </>;
}

function Trend({rows,training}) {
  const x = i => (i+.5)*100/rows.length;
  const lines=training ? [
    {label:'Покупатели',values:rows.map(r=>[r.buyer,r.possible])},
    {label:'Продавцы',values:rows.map(r=>[r.seller,r.possible])}
  ] : [
    {label:'Доля сделок',values:rows.map(r=>[r.count,r.attempts])},
    {label:'Доля выгоды',values:rows.map(r=>[r.buyer+r.seller,r.possible])}
  ];
  return <div className="rvTrend" data-training={training} style={{'--n':rows.length}}>
    <div className="rvPlot" role="img" aria-label={lines.map(l=>l.label).join(' и ')+' по раундам. Числа приведены под графиком.'}>
      {[100,50,0].map(n=><div key={n} style={{top:(100-n)+'%'}}><span>{n}%</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {lines.map(({values,label},k)=>{
          const y=i=>100-100*values[i][0]/values[i][1];
          return <g key={label} className={'rvSeries'+k}>{values.map(([,d],i)=>
            i>0 && d>0 && values[i-1][1]>0 && <line key={i} x1={x(i-1)} y1={y(i-1)} x2={x(i)} y2={y(i)}
              vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth={k?3:5} strokeDasharray={k?'9 5':undefined}/>
          )}</g>;
        })}
      </svg>
      {lines.map(({values,label},k)=>values.map(([value,d],i)=>d>0 &&
        <i key={label+i} className={'rvSeries'+k} style={{left:x(i)+'%',bottom:pct(value,d)}}/>))}
    </div>
    <div className="rvAxis">{rows.map(r=><span key={r.roundNumber}>Р{r.roundNumber}</span>)}</div>
    {lines.map(({label,values},k)=><div key={label} className={'rvSeries'+k}>
      <b><i/>{label}</b>
      {values.map(([value,d],i)=><span key={i}>{d ? Math.round(value*100/d)+'%' : '—'}<small>{value} из {d}</small></span>)}
    </div>)}
  </div>;
}

function Ratio({value,total}) {
  return <div className="rvRatio">
    <div className="rvRail"><i style={{width:pct(value,total)}}/></div>
    <b>{total ? value+' из '+total : '—'}</b>
    <strong>{total ? Math.round(value*100/total)+'%' : '—'}</strong>
  </div>;
}

function Focus({slide,order}) {
  if (order===1) {
    const rows=slide.examples.map(row=>({...row,missed:0}));
    return <Shares examples rows={[...rows,{price:'Отказ',buyer:0,seller:0,missed:rows[0].buyer+rows[0].seller}]}/>;
  }
  if (order===5) return <>
    <div className="rvMarket rvHead"><span>Раунд</span><span>Сделки</span><span>Выгода в монетах</span></div>
    {slide.market.map(r=><div className="rvMarket rvRow" key={r.roundNumber}>
      <b>№{r.roundNumber}</b>
      <Ratio value={r.count} total={r.max}/><Ratio value={r.gain} total={r.possible}/>
    </div>)}
    <p>В каждой колонке сравниваем результат с возможным максимумом. Прочерк означает, что максимум равен нулю.</p>
  </>;
  const labels={
    2:['Начал покупатель','Начал продавец'],
    3:['Первую цену принять нельзя → договорились','Первая цена подошла → после встречной цены сделка сорвалась'],
    4:['После неудачи · люди','После сделки · люди','После неудачи · с ботом','После сделки · с ботом']
  }[order];
  if (order===4 && slide.rates.every(r=>!r.total)) return <p>Нужны два раунда подряд с теми же партнёрами.</p>;
  return <>
    {slide.rates.map((r,i)=><div className="rvRate rvRow" key={i}>
      <span>{labels[i]}</span><Ratio {...r}/>
    </div>)}
    {order===2 && <p>Принято из всех предложений каждой стороны. Без первой цены · {slide.skipped}</p>}
    {order===3 && <p>В каждой строке считаем долю от всех первых цен этого типа. Время истекло · {slide.timedOut}. Ведущий остановил · {slide.stopped}.</p>}
    {order===4 && <p>Сделок на следующей встрече из всех повторных встреч. Прочерк означает, что таких встреч пока нет.</p>}
  </>;
}

function People({players}) {
  const n=players[0].rounds.length;
  return <div className="rvPeople" style={{'--n':n}}>
    <div className="rvHead"><span>Игрок</span>{Array.from({length:n},(_,i)=><span key={i}>Р{i+1}</span>)}<span>Всего</span></div>
    {players.map((person,i)=><div key={i} className="rvRow">
      <b>{who(person)}</b>
      {person.rounds.map((r,j)=><span key={j} className={!r?'':r.role==='buyer'?'rvBuyer':'rvSeller'}>
        {r ? (r.role==='buyer'?'П ':'Пр ')+(r.price===null?'×':r.gain) : '—'}
      </span>)}
      <strong>{person.totalGain}</strong>
    </div>)}
    <p><b className="rvBuyer">П · покупатель</b>　<b className="rvSeller">Пр · продавец</b>　× без сделки　— пропуск. Числа — выгода в монетах.</p>
  </div>;
}

function outcome(r) {
  if (r.price!==null) return r.outcome==='counter' ? 'Встречная' : 'Сделка';
  if (['timeout','impossible_timeout'].includes(r.outcome)) return 'Время вышло';
  if (['possible_but_rejected','rejected'].includes(r.outcome)) return 'Отказ';
  if (r.outcome==='facilitator_finished') return 'Остановка';
  if (r.outcome==='unmatched') return 'Без сделки';
  return 'Вне границ';
}

function Person({player,division=false}) {
  const rounds=player.rounds;
  const peak=Math.max(1,...rounds.map(r=>r?.gain ?? 0));
  return <>
    <div className="rvPerson rvHead">
      <span>Раунд</span><span>Роль</span><span>Итог</span><span>{division?'Доля Б':'Цена'}</span><span>Выгода</span>
    </div>
    {rounds.map((r,i)=><div className="rvPerson rvRow" key={i}>
      <b>№{i+1}</b>
      {!r ? <span>Пропуск</span> : <>
        <b className={r.role==='buyer'?'rvBuyer':'rvSeller'}>{division?(r.role==='buyer'?'Делил':'Получал'):role(r.role)}</b>
        <span>{division && r.price!==null?'Раздел':outcome(r)}</span>
        <span>{r.price ?? '—'}</span>
        <div className="rvRail"><i className={r.role==='buyer'?'rvBuyer':'rvSeller'} style={{width:pct(r.gain,peak)}}/></div>
        <strong>{r.gain}</strong>
      </>}
    </div>)}
    <p>{division?'Разделов':'Сделок'} · <b>{rounds.filter(r=>r && r.price!==null).length} из {rounds.filter(Boolean).length}</b>　Всего монет · <b>{total(rounds,'gain')}</b></p>
  </>;
}

export function PrivateReview({people}) {
  const [index,select]=useState(0);
  return <details className="panel rvPrivate">
    <summary>По игрокам · только ведущему</summary>
    <select aria-label="Личный разбор" value={index} onChange={e=>select(Number(e.target.value))}>
      {people.map((p,i)=><option key={i} value={i}>{who(p)}</option>)}
    </select>
    <div className="labChart rvChart"><Person player={people[index] || people[0]} division/></div>
  </details>;
}

export function ScenarioReview({state,name}) {
  const slide=state.review;
  const info=slideGuide(state);
  return <article className="labChart rvChart">
    <div className="labTag">{name} · {state.scenario.training?'Тренировка · ':''}Раундов {state.history.length}
      {slide.pages>1 && slide.kind==='players' && ' · Страница '+(slide.page+1)+' из '+slide.pages}</div>
    <h2>{slide.player?who(slide.player):info.title}</h2>
    {slide.kind==='prices' && <Prices rows={slide.rounds}/>}
    {slide.kind==='trend' && <Trend rows={slide.rounds} training={state.scenario.training}/>}
    {slide.kind==='gains' && <Shares rows={slide.rounds}/>}
    {slide.kind==='focus' && <Focus slide={slide} order={state.scenario.order}/>}
    {slide.kind==='players' && <People players={slide.players}/>}
    {slide.kind==='player' && <Person player={slide.player}/>}
    <footer>{slide.kind==='prices' && slide.rounds.filter(r=>r.count).length<2
      ? 'От чего зависела цена, которую вы предложили?'
      : slide.kind==='players' && state.history.length===1 ? 'Как цена повлияла на выгоду каждого?' : info.question}</footer>
  </article>;
}
