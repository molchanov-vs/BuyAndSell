import React from 'react';
import charts from './compare.json';
import './compare.css';

const names=['Диктатор','Ультиматум'];
const getRows=state=>[state.intro?.dictator,state.intro?.ultimatum];
const format=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
const ratio=(n,total)=>total?100*n/total:null;
const percent=n=>format(n)+'%';

export function ChartControls({index,onSelect,disabled}) {
  return <section className="panel experimentControls" aria-label="Графики сравнения">
    <div><button disabled={disabled || index<=1} onClick={()=>onSelect(index-1)}>← Назад</button>
      <strong>График {index} из 6</strong>
      <button disabled={disabled || index>=6} onClick={()=>onSelect(index+1)}>Далее →</button></div>
    <nav>{charts.map((c,i)=><button key={c.short} disabled={disabled}
      aria-pressed={index===i+1} onClick={()=>onSelect(i+1)}>{i+1}. {c.short}</button>)}</nav>
  </section>;
}

function value(row,index) {
  if (!row) return null;
  switch(index) {
    case 1:return row.mean;
    case 3:return ratio(row.equal,row.count);
    case 4:return ratio(row.small,row.count);
    case 5:return row.proposerMean;
    case 6:return ratio(row.received,row.available);
    default:return null;
  }
}
function caption(r,index) {
  if(!r) return 'Ещё не играли';
  if(index===5) return 'Завершённых ходов · '+r.decisions;
  if(index===3 || index===4) return r.count?(index===3?r.equal:r.small)+' из '+r.count:'Нет предложений';
  return 'Предложений · '+r.count;
}
function highest(r) {
  const peak=Math.max(...r.groups.map(g=>g.count));
  return r.groups.filter(g=>g.count===peak).map(g=>g.label).join(', ');
}
export function ChartFinding({state}) {
  const [a,b]=getRows(state);
  const index=state.introChart || 1;
  if(!a || !b) return 'Для сравнения завершите хотя бы один раунд каждой игры.';
  if(index===2) return a.count && b.count ?
    'Самые частые суммы в «Диктаторе» — '+highest(a)+', в «Ультиматуме» — '+highest(b)+' монет.' :
    'Для сравнения нужны предложения в обеих играх.';
  const first=value(a,index), second=value(b,index);
  if(first==null || second==null) return 'Для сравнения не хватает наблюдений. Проверьте фильтр и число завершённых ходов.';
  const change=second-first;
  const unit=[1,5].includes(index)?' мон.':' п. п.';
  const label=['','Средняя сумма','','Доля равных разделов','Доля предложений до 10 монет','Средняя выплата','Доля полученных монет'][index];
  if(Math.abs(change)<0.05) return label+' в обеих играх совпадает с точностью до десятых.';
  return label+' в «Ультиматуме» '+(change>0?'выше':'ниже')+' на '+format(Math.abs(change))+unit;
}

function Histogram({rows}) {
  const groups=rows.find(Boolean)?.groups||[];
  const table=groups.map((g,i)=>rows.map(r=>ratio(r?.groups[i].count,r?.count)));
  const peak=Math.max(1,...table.flat());
  return <>
    <div className="exLegend">{rows.map((r,j)=><span key={j} className={'series'+j}>{names[j]} · {caption(r,2)}</span>)}</div>
    <div className="exHist">{groups.map((g,i)=><div key={g.label}>
      <div className="exBins">{table[i].map((v,j)=><div className={'series'+j} key={j}>
        <b>{v==null?'—':percent(v)}</b><i style={{height:(v||0)/peak*8+'em'}}/>
      </div>)}</div>
      <strong>{g.label}</strong>
    </div>)}</div>
    <p>Внизу — монеты партнёру. Столбики показывают долю предложений в каждой игре.</p>
  </>;
}

function Totals({rows}) {
  return <>
    <div className="exLegend"><span className="series0">Получили</span><span className="loss">Отказы</span><span className="unknown">Без решения</span></div>
    {rows.map((r,i)=><div key={i} className="exTotal">
      <strong>{names[i]}</strong>
      {!r?.available ? <p>{r?'Нет пар для расчёта':'Ещё не играли'}</p> : <>
        <div className="exRail">
          {['received','lost','unresolved'].map((key,j)=><i key={key} className={['series0','loss','unknown'][j]} style={{width:ratio(r[key],r.available)+'%'}}/>)}
        </div>
        <div>Получили <b>{format(r.received)} из {format(r.available)} ({percent(value(r,6))})</b> · Отказы {format(r.lost)} · Без решения {format(r.unresolved)}</div>
      </>}
    </div>)}
  </>;
}

export function ExperimentChart({state,info}) {
  const rows=getRows(state);
  const index=state.introChart || 1;
  const coins=index===1 || index===5;
  return <article className="labChart exChart">
    <div className="labTag">Диктатор и Ультиматум · {index} / 6</div>
    <h2>{info.title}</h2>
    {index===2 ? <Histogram rows={rows}/> : index===6 ? <Totals rows={rows}/> :
      rows.map((r,j)=>{
        const n=value(r,index);
        return <div key={j} className={'exLine series'+j}>
          <div>{names[j]}<small>{caption(r,index)}</small></div>
          <div className="exRail"><i style={{width:(n||0)+'%'}}/></div>
          <strong>{n==null?'—':coins?format(n)+' / 100':percent(n)}</strong>
        </div>;
      })}
    <small>{rows.map((r,j)=>r && <span key={j}>{names[j]} · раундов {r.rounds}
      {r.botPairs?' · пар с ботами '+r.botPairs:r.excluded?' · исключено пар с ботами '+r.excluded:''}
      </span>)}</small>
    <footer>{info.question}</footer>
  </article>;
}
