import React, { useState } from 'react';
import { ChartColumn, CheckCircle2, Coins, MessageCircle, Minus, Plus, RotateCcw, ShoppingBag, Store, XCircle } from 'lucide-react';
import { discussionPrompt, outcomeSegments } from './roundReview.js';
import './roundReview.css';

const number = value => value == null ? '—' : value.toLocaleString('ru-RU', {maximumFractionDigits: 1});
const gain = value => value > 0 ? '+' + number(value) : '0';

function SplitBar({segments}) {
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  return <div className="reviewBar" role="img" aria-label={segments.map(s => s.title + ' — ' + s.value).join(', ')}>
    {segments.map(({kind, value}) => value > 0 &&
      <div key={kind} data-part={kind} style={{width: 100 * value / total + '%'}}/>)}
  </div>;
}

export function TrainingReview({pair, feedback, final, product}) {
  const {buyerMax, sellerMin, deal} = pair;
  const initialPrice = deal?.price ?? pair.firstOffer?.price ?? Math.round((buyerMax + sellerMin) / 2);
  const [price, setPrice] = useState(initialPrice);
  const simulated = !deal || price !== deal.price;
  const buyer = feedback.role === 'buyer';
  const Role = buyer ? ShoppingBag : Store;
  const parts = [
    {kind:'buyer', title:'Покупатель', value:buyerMax - price, formula:buyerMax + ' − ' + price},
    {kind:'seller', title:'Продавец', value:price - sellerMin, formula:price + ' − ' + sellerMin}
  ];
  return <section className={'trainingReview ' + feedback.role} aria-label="Итоги пары">
    <aside className="reviewRecord">
      <div className="reviewRole"><Role/>{buyer ? 'Ты покупатель' : 'Ты продавец'}</div>
      <h1>{deal ? 'Цена сделки — ' + deal.price : 'Без сделки'}</h1>
      {product}
      {deal ? <p>{feedback.privateLabel} — {feedback.privateValue}</p> : <>
        <p>{feedback.reason}</p>
        {pair.firstOffer && <p>Предложили {pair.firstOffer.price}</p>}
      </>}
      <div className="recordGain">
        <span>Твоя выгода</span>
        <strong>{gain(feedback.benefit)} <Coins/></strong>
      </div>
      <div className="recordStatus">{deal ? <CheckCircle2/> : <XCircle/>}
        {final ? 'Сценарий завершён' : 'Раунд завершён'}</div>
    </aside>
    <div className="reviewLab">
      <div className="reviewHeading">
        <h2>{simulated ? 'Если договориться за ' : 'Как разделили выгоду'}{simulated && price}</h2>
        <span>Всего {buyerMax - sellerMin} <Coins size={19}/></span>
      </div>
      <div className="reviewSides" aria-live="polite">
        {parts.map(({kind, title, value, formula}) => <div data-part={kind} key={kind}>
          <span>{title}{kind === feedback.role ? ' · ты' : ''}</span>
          <strong>{gain(value)}</strong>
          <span>{formula} = {value}</span>
        </div>)}
      </div>
      <SplitBar segments={parts}/>
      <div className="reviewExperiment">
        <div className="experimentTitle">
          <b>Проверь другую цену</b>
          <button onClick={() => setPrice(initialPrice)} disabled={price === initialPrice}><RotateCcw size={17}/>Вернуть {initialPrice}</button>
        </div>
        <div className="experimentControls">
          <button aria-label="Снизить пробную цену" disabled={price === sellerMin} onClick={() => setPrice(price - 1)}><Minus/></button>
          <output>{price}</output>
          <button aria-label="Поднять пробную цену" disabled={price === buyerMax} onClick={() => setPrice(price + 1)}><Plus/></button>
          <div className="picker">
            <input aria-label="Пробная цена" type="range" min={sellerMin} max={buyerMax} value={price}
              style={{'--fill': 100 * (price - sellerMin) / Math.max(1, buyerMax - sellerMin) + '%'}}
              onChange={event => setPrice(Number(event.target.value))}/>
            <div className="pickerLabels"><span>{sellerMin}</span><span>{buyerMax}</span></div>
          </div>
        </div>
        <p>Пробная цена не меняет итог раунда.</p>
      </div>
    </div>
  </section>;
}

export function PersonalHistory({history}) {
  if (!history?.length) return null;
  const peak = Math.max(1, ...history.map(item => item.benefit));
  return <section className="personalHistory" aria-label="Твоя выгода по раундам">
    <b>Твоя выгода по раундам</b>
    <div className="historyPlot">
      {history.map(item => <div key={item.roundNumber} data-part={item.role} className="historyEntry">
        <b>{item.dealSuccess ? gain(item.benefit) : 'Без сделки'}</b>
        <div className="historyBar">
          {!item.dealSuccess ? <XCircle size={23}/> : item.benefit === 0 ? <CheckCircle2 size={23}/> :
            <i style={{height: 100 * item.benefit / peak + '%'}}/>}
        </div>
        <span>Раунд {item.roundNumber}</span>
      </div>)}
    </div>
  </section>;
}

export function PairBreakdown({pairs}) {
  if (pairs.length>6) {
    const mid=Math.ceil(pairs.length/2);
    return <div className="pairGroups">
      <PairBreakdown pairs={pairs.slice(0,mid)}/><PairBreakdown pairs={pairs.slice(mid)}/>
    </div>;
  }
  return <div className="pairBreakdown" data-dense={pairs.length>3}>
    <div className="pairLabels">
      <span>Пара</span><span>Цена</span>
      <span className="buyerLabel">Покупатель</span>
      <span className="sellerLabel">Продавец</span>
    </div>
    {pairs.map(({number,deal,totalSurplus}) =>
      <div className="pairLine" key={number}>
        <span>№{number}</span>
        <strong>{deal?.price ?? '—'}</strong>
        <div className="pairShares">
          <b className="buyerLabel">{deal?.buyerBenefit ?? 0}</b>
          {deal ? <SplitBar segments={[
            {kind:'buyer', title:'Выгода покупателя', value:deal.buyerBenefit},
            {kind:'seller', title:'Выгода продавца', value:deal.sellerBenefit}
          ]}/> : <span className="pairMiss">Без сделки · упущено {totalSurplus}</span>}
          <b className="sellerLabel">{deal?.sellerBenefit ?? 0}</b>
        </div>
      </div>
    )}
  </div>;
}

export function RoundProjection({state, scenario, product}) {
  const result = state.round?.result ?? state.history.at(-1);
  if (!result) return null;
  const {order, training} = state.scenario;
  const {completedPairs, totalPairs, market, averagePrice} = result;
  const single = training && totalPairs === 1;
  const comparePairs = training && totalPairs > 1 && totalPairs <= 12;
  const parts = outcomeSegments(result, order);
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const offered = single && result.pairs[0].firstOffer?.price;
  const heading = single
    ? completedPairs ? 'Цена сделки — ' + number(averagePrice) : 'Сделка не состоялась'
    : 'Сделки — ' + completedPairs + ' из ' + totalPairs;
  let detail = 'Средняя цена';
  let detailValue = averagePrice;
  if (single) {
    detail = completedPairs ? 'Общая выгода' : offered != null ? 'Предложенная цена' : 'Предложения не было';
    detailValue = completedPairs ? total : offered;
  }
  return <main className="stageView roundProjection" data-pairs={comparePairs}>
    <div className="stageMark"><ChartColumn/>{scenario} · {state.phase === 'game_over' ? 'Финал · ' : ''}Раунд {result.roundNumber} из {state.settings.roundsTotal}{product}</div>
    <header>
      <h1>{heading}</h1>
      <div>{detail} {(!single || detailValue != null) && <b>{number(detailValue)}</b>}
        {market && <span className="marketTotal">Выгода рынка <b>{number(result.totalMarketSurplus)}</b></span>}
      </div>
    </header>
    <section className="projectionChart">
      {comparePairs ? <>
        <h2>Как разделили выгоду <span>· {result.pairs[0].totalSurplus} монет на пару</span></h2>
        <PairBreakdown pairs={result.pairs}/>
      </> : <>
        <h2>{training ? (completedPairs === totalPairs ? 'Как разделили выгоду' : 'Возможная выгода в монетах') : market ? 'Участники рынка' : 'Результаты пар'}</h2>
        <SplitBar segments={parts}/>
      </>}
      <div className="projectionLegend">
        {parts.map(({kind,value,title}) => <div data-part={kind} key={kind}>
          <span><i/>{title}</span>
          <strong>{number(value)}</strong>
          {total > 0 && <small>{(100 * value / total).toLocaleString('ru-RU',{maximumFractionDigits:2})}%</small>}
        </div>)}
      </div>
    </section>
    <div className="reviewQuestion"><MessageCircle/>{discussionPrompt(result, order)}</div>
  </main>;
}
