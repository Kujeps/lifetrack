import React,{useState} from 'react'
import {Droplets,Scale,HeartPulse,ChevronRight,Moon,Sparkles} from 'lucide-react'
import {duration,feelings,habitCosts,habitCounts,menuFor,openSleep,products,sleepMinutes,weekComparison} from '../shared.js'

export const healthTitles = {sleep:'Сон',weight:'Вес',water:'Вода',feelings:'Самочувствие',closed:'Завершить день'}
const signed = n=>`${n>0?'+':''}${n}`
const amount = n=>n==null?'—':`${(n/100).toLocaleString('ru')} ₽`
const numberOrNull = s=>s?Number(s):null
const ratings = {...feelings,sleepQuality:'Качество сна'}

function Rating({name,day}) {
  const [score,setScore] = useState(day[name]??null)
  const extremes = {mood:['Плохое','Отличное'],energy:['Нет сил','Много сил'],stress:['Спокойно','Сильный стресс'],sleepQuality:['Плохо','Отлично']}
  return <div role="group" aria-label={ratings[name]}>
    <b>{ratings[name]}</b>
    <input type="hidden" name={name} value={score??''}/>
    <div className="choice rating">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-pressed={score===n}
      aria-label={`${ratings[name]}: ${n}`} onClick={()=>setScore(score===n?null:n)}>{n}</button>)}</div>
    <div className="row spread">{extremes[name].map(label=><small key={label}>{label}</small>)}</div>
  </div>
}

export function healthFields(key,form) {
  switch(key) {
    case 'sleep': return {bedtime:form.bedtime||null,wake:form.wake||null,sleepQuality:numberOrNull(form.sleepQuality),
      sleep:form.sleep===''?null:form.sleep==='yes'}
    case 'feelings': return Object.fromEntries(Object.keys(feelings).map(k=>[k,numberOrNull(form[k])]))
    case 'weight': case 'water': return {[key]:numberOrNull(form.amount)}
    case 'closed': return {closed:true}
  }
}
export function HealthForm({field,day}) {
  const [times,setTimes] = useState({bedtime:day.bedtime||'',wake:day.wake||''})
  const [goal,setGoal] = useState(day.sleep==null?'':day.sleep?'yes':'no')
  if(field==='sleep') return <>
    <p>Запиши сон за ночь перед выбранным днём.</p>
    <div className="row">{Object.entries({bedtime:'Заснул',wake:'Проснулся'}).map(([k,v])=>
      <label className="fill" key={k}>{v}<input type="time" name={k} value={times[k]} onChange={e=>setTimes({...times,[k]:e.target.value})}/></label>)}</div>
    <div className="row spread"><b>Длительность</b>{duration(sleepMinutes(times))}</div>
    <b>Удалось соблюсти режим 22:00–06:00?</b>
    <input type="hidden" name="sleep" value={goal}/>
    <div className="choice">{[['yes','Да'],['no','Нет'],['','Не знаю']].map(([v,label])=>
      <button key={v} type="button" aria-pressed={goal===v} onClick={()=>setGoal(v)}>{label}</button>)}</div>
    <Rating name="sleepQuality" day={day}/>
  </>
  if(field==='feelings') return <>{Object.keys(feelings).map(k=><Rating key={k} name={k} day={day}/>)}</>
  if(field==='closed') return <p>Подтверди, что все приёмы пищи, тренировки, стики, сигареты и алкоголь записаны. Пустые отметки по ним будут считаться нулём. Сон, вес и самочувствие останутся без оценки, если их не заполнять. День можно исправить позже.</p>
  const water = field==='water'
  return <label>{water?'Всего воды за день, мл':'Вес, кг'}
    <input name="amount" type="number" inputMode={water?'numeric':'decimal'} defaultValue={day[field]??''} step={water?1:0.01}
      min={water?0:0.01} max={water?50000:1000} placeholder={water?'Например, 750':'Например, 73,5'}/></label>
}
export function SleepCard({day,nextDay,viewingToday,change,heading,open,busy,onSleep}) {
  const waitingWake = openSleep(day)
  const sleepingTonight = viewingToday && openSleep(nextDay)
  return <div className="card metric">
    {heading(Moon,'purple','Сон','sleep')}
    <button className="row spread sleep" aria-pressed={!!day.sleep} onClick={()=>change({sleep:!day.sleep})}>
      <span>22:00–06:00</span><span className={'switch '+(day.sleep?'on':'')}/></button>
    <button className="subAction" onClick={()=>open('sleep')}>
      {sleepMinutes(day)?duration(sleepMinutes(day)):day.wake?`Подъём ${day.wake}`:'Время и качество'}
      {day.sleepQuality?` · ${day.sleepQuality}/5`:''}
    </button>
    {waitingWake && <p className="workOpen">Сон с {day.bedtime}</p>}
    {sleepingTonight && !waitingWake && <p className="workOpen">Лёг в {nextDay.bedtime}</p>}
    <div className="workActions">
      {waitingWake
        ? <button className="primary" disabled={busy} onClick={()=>onSleep('wake')}>Проснулся</button>
        : sleepingTonight
          ? null
          : <button className="primary" disabled={busy} onClick={()=>onSleep('bedtime')}>Ложусь спать</button>}
    </div>
  </div>
}
export function HealthCards({state,open,heading,change,busy}) {
  const d = state.day.value
  const goal = state.settings.value.waterGoal
  return <>
    <div className="card metric wellness">
      {heading(Droplets,'blue','Вода','water')}
      <div><button onClick={()=>open('water')}><strong>{d.water??'—'} <small>мл</small></strong></button>
        <div className="track"><i style={{width:`${Math.min(100,(d.water||0)*100/goal)}%`}}/></div></div>
      <div className="row spread"><small>из {goal}</small>
        <button className="quick" disabled={busy || d.water>49750} aria-label="Добавить 250 мл воды"
          onClick={()=>change({water:(d.water??0)+250})}>+250</button></div>
    </div>
    <div className="card metric wellness">
      {heading(Scale,'gold','Вес','weight')}
      <button className="weigh" onClick={()=>open('weight')}><strong>{d.weight??'—'} <small>кг</small></strong></button>
      <button className="subAction" onClick={()=>open('weight')}>{d.weight?'Изменить':'Записать вес'}</button>
    </div>
    <section className="wide card">
      {heading(HeartPulse,'rose','Самочувствие','feelings')}
      <button className="scores" onClick={()=>open('feelings')}>{Object.entries(feelings).map(([k,label])=>
        <span key={k}>{label}<b>{d[k]??'—'} <small>/ 5</small></b></span>)}</button>
    </section>
  </>
}
export function Nutrition({day,estimate,busy,demo}) {
  if(!Object.keys(menuFor(day)).length) return null
  const info = day.nutrition
  return <section className="wide card macros">
    <div className="row spread"><h3>КБЖУ за день</h3>
      <button className="link" disabled={busy||demo} onClick={estimate}><Sparkles size={16}/>{info?'Пересчитать':'Оценить с AI'}</button></div>
    {info && <><div className="scores">{Object.entries({kcal:'ккал',protein:'Белки, г',fat:'Жиры, г',carbs:'Углеводы, г'}).map(([k,label])=>
      <span key={k}>{label}<b>≈{Math.round(info[k])}</b></span>)}</div><p>{info.assumptions}</p></>}
    <p>{demo?'Расчёт доступен в Telegram.':info?'Приблизительно, только по описанным блюдам и перекусам.':'В OpenRouter уйдут только описания блюд и перекусов. Для более точной оценки укажи порции.'}</p>
  </section>
}
export function HealthSettings({settings}) {
  return <>
    <label className="row spread">AI-итоги в воскресенье, 22:00<input type="checkbox" name="weekly" defaultChecked={settings.weekly}/></label>
    <label>Личная цель по воде, мл в день<input type="number" name="waterGoal" required min={100} max={20000} inputMode="numeric" defaultValue={settings.waterGoal}/></label>
    <h3>Стоимость курения</h3>
    <p>Укажи цены для оценки по числу использованных штук. На баланс это не влияет.</p>
    {Object.entries(products).map(([k,label])=><div key={k}><b>{label}</b><div className="row packs">
      <label className="fill">Пачка, ₽<input name={k+'Price'} type="number" min={0.01} max={1e9} step={0.01} inputMode="decimal" placeholder="Цена"
        defaultValue={settings[k+'Price']?settings[k+'Price']/100:''}/></label>
      <label className="fill">В пачке, шт.<input name={k+'Size'} type="number" min={1} max={500} required inputMode="numeric" defaultValue={settings[k+'Size']}/></label>
    </div></div>)}
  </>
}
export function readSettings(settings,form) {
  const next = {...settings,time:form.time,weekly:!!form.weekly,waterGoal:Number(form.waterGoal)}
  for(const k of Object.keys(products)) {
    next[k+'Price']=form[k+'Price']?Math.round(Number(form[k+'Price'])*100):null
    next[k+'Size']=Number(form[k+'Size'])
  }
  return next
}
function Trend({dates,days,short}) {
  const points = dates.flatMap((date,i)=>days[date]?.weight?[{date,i,value:days[date].weight}]:[])
  if(!points.length) return <p>За период нет записей веса.</p>
  const first = points[0], last = points.at(-1)
  const min = Math.min(...points.map(p=>p.value)), max = Math.max(...points.map(p=>p.value))
  const coords = points.map(p=>[6+288*p.i/Math.max(dates.length-1,1),max===min?40:70-60*(p.value-min)/(max-min)])
  return <>
    <div className="row spread"><b>Вес · {last.value} кг</b><span>{points.length>1?`${signed(+(last.value-first.value).toFixed(2))} кг`:short(last.date)}</span></div>
    {points.length>1 && <div>
      <svg viewBox="0 0 300 80" className="weightChart" role="img" aria-label="Динамика веса">
        <polyline fill="none" stroke="currentColor" points={coords.map(c=>c.join(',')).join(' ')}/>
        {coords.map(([x,y],i)=><circle key={x} cx={x} cy={y} r="3" fill="currentColor"><title>{short(points[i].date)}: {points[i].value} кг</title></circle>)}
      </svg>
      <div className="row spread"><small>{short(first.date)} · {first.value} кг</small><small>{short(last.date)} · {last.value} кг</small></div>
    </div>}
  </>
}
export function HealthStats({state,dates,short}) {
  const {days,date,settings} = state
  const records = dates.map(d=>days[d]).filter(Boolean)
  const compare = weekComparison(days,date,settings.value)
  const costs = habitCosts(records,settings.value)
  const counts = dates.map(d=>habitCounts(days[d]))
  const max = Math.max(1,...counts.flat())
  const totals = [0,1,2].map(i=>counts.some(row=>row[i]!=null)?counts.reduce((n,row)=>n+(row[i]??0),0):'—')
  return <>
    <section className="card stack">
      <h3>Здоровье за период</h3>
      <Trend dates={dates} days={days} short={short}/>
      <p>Средние значения по заполненным полям</p>
      {Object.entries({sleep:'Сон',...ratings,water:'Вода',kcal:'Оценка калорий'}).map(([k,label])=>{
        const values = records.map(d=>k==='sleep'?sleepMinutes(d):k==='kcal'?d.nutrition?.kcal:d[k]).filter(v=>v!=null)
        if(!values.length) return null
        const avg = values.reduce((a,b)=>a+b,0)/values.length
        const text = k==='sleep'?duration(Math.round(avg)):k==='water'?`${Math.round(avg)} мл`:k==='kcal'?`≈ ${Math.round(avg)} ккал`:`${avg.toFixed(1)} / 5`
        return <div className="row spread" key={k}>{label}<b>{text}</b></div>
      })}
    </section>
    <section className="card stack">
      <h3>Привычки по дням</h3>
      <div className="scores">{['NEO','Сигареты','Алкоголь, раз'].map((label,i)=><span key={label}>{label}<b>{totals[i]}</b></span>)}</div>
      {dates.map((d,j)=><div className="row bars" key={d}><span>{short(d)}</span>
        {counts[j].map((v,i)=><div key={i} className="row fill"><div className="track fill"><i style={{width:`${(v??0)/max*100}%`}}/></div>{v??'—'}</div>)}</div>)}
      <p>«—» — нет отметки. Алкоголь считаем по случаям, а не по объёму.</p>
      <div className="row spread">Курение, оценка <b>{totals[0]==='—'&&totals[1]==='—'?'—':amount(costs.tobacco)}</b></div>
      <div className="row spread">Алкоголь <b>{totals[2]==='—'?'—':amount(costs.alcohol)}</b></div>
      {costs.tobacco==null&&<p>Укажи цены пачек в настройках.</p>}
      {costs.alcohol==null&&<p>Не у всех напитков указана стоимость.</p>}
    </section>
    <section className="card stack">
      <h3>Сравнение с прошлой неделей</h3>
      <p>Сравниваем одинаковые дни недели, завершённые в обеих неделях. Пар дней: {compare.count}.</p>
      {compare.count>0 && <>
        {['Стики NEO','Сигареты','Случаи алкоголя'].map((label,i)=><div key={label} className="row spread">{label}<b>{signed(compare.delta[i])}</b></div>)}
        {[['tobacco','Курение'],['alcohol','Алкоголь']].map(([k,label])=><div key={k} className="row spread">
          {label} · {compare[k]<0?'рост затрат':'экономия'}<b>{compare[k]==null?'—':amount(Math.abs(compare[k]))}</b></div>)}
        <p>Курение оценивается по текущим ценам пачек. Это не списание из финансов.</p>
      </>}
    </section>
  </>
}
