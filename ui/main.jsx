import React, {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Sunrise, BookOpen, Target, ChartNoAxesColumn, Sparkles, Settings2, CalendarDays, X, ChevronRight, ChevronLeft,
  Plus, Minus, Check, CloudCheck, Utensils, Dumbbell, BriefcaseBusiness, Wallet, Cigarette, Wine,
  NotebookPen, Trash2, Download, Mic, ArrowUpRight, ArrowDownRight, Bell, Send, Pencil, ChevronDown, Smartphone, Copy} from 'lucide-react'
import '@fontsource-variable/manrope'
import './style.css'
import Landscape from './Landscape'
import Finance from './Finance'
import {HealthCards, HealthForm, HealthSettings, HealthStats, Nutrition, SleepCard, healthFields, healthTitles, readSettings} from './Health'
import {accountGroups,accountTotal,classifyMoney,defaultAccounts,drinkExpenses,expenses,fallbackZone,financeCatalog,formatCoin,habitCounts,normalizeAccounts,payLabels,paySource,products,validZone,walletAddresses,walletGroups,zoneList} from '../shared.js'
import {activities, atNoon, monday, shift, range, total, summary, prompts, mealKeys, mealLabels, mealsFor, mealFields, stepMeals, finishWork, formatWork, openWork, startWork, workMinutes} from '../shared.js'

const tg = window.Telegram?.WebApp
tg?.ready()
tg?.expand()
const tabs = [['Дневник',BookOpen],['Цели',Target],['Финансы',Wallet],['Статистика',ChartNoAxesColumn],['AI-коуч',Sparkles]]
const types = {money:'Финансы',accounts:'Счета',smoking:'Курение',drinks:'Алкоголь',goals:'Цель недели',monthGoals:'Цель месяца',yearGoals:'Цель года',foodNote:'Питание',activities:'Тренировки',
  notes:'Заметки',hours:'Работа',calendar:'Выбрать дату',settings:'Настройки',...healthTitles}
const short = date => atNoon(date).toLocaleDateString('ru',{day:'numeric',month:'short'}).replace('.','')
const rub = n => `${(n/100).toLocaleString('ru')} ₽`
const daysOfWeek = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']
const formatDate = d => atNoon(d).toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'}).replace(/ г\.$/,'')
async function api(path,data) {
  const res = await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Init':tg?.initData || ''},body:JSON.stringify(data)})
  const result = await res.json()
  if (!res.ok) throw new Error(result.error)
  return result
}
function Icon({icon:I,color}) {
  return <span className={'icon '+color}><I size={21}/></span>
}
function Stepper({value,label,change,max}) {
  return <div className="row step">
    <button aria-label={`Уменьшить: ${label}`} onClick={()=>change(Math.max(0,value-1))} disabled={!value}><Minus/></button>
    <button aria-label={`Увеличить: ${label}`} onClick={()=>change(Math.min(max,value+1))} disabled={value>=max}><Plus/></button>
  </div>
}
function Week({state,go,open,ask}) {
  const {date,today,days} = state
  const start = monday(date)
  const title = date === today ? 'Сегодня' : date === shift(today,-1) ? 'Вчера' : atNoon(date).toLocaleDateString('ru',{weekday:'long'})
  return <section className="calendar card">
    <div className="hero">
      <Landscape/>
      <div className="over">
        <h1>{title}</h1>
        <button className="row date" onClick={()=>open('calendar')}>{formatDate(date)}<ChevronDown size={17}/></button>
        <button className="pill ai" onClick={()=>ask(prompts.day)}><Sparkles size={18}/>AI-разбор</button>
      </div>
      <button className="calendarButton" aria-label="Календарь" onClick={()=>open('calendar')}><CalendarDays size={20}/></button>
    </div>
    <div className="week">
      <button aria-label="Предыдущая неделя" disabled={start<='1900-01-07'} onClick={()=>go(shift(date,-7))}><ChevronLeft/></button>
      {range(start,7).map((d,i)=><button className={'weekday '+(d===date?'active':'')} aria-pressed={d===date} key={d}
        disabled={d>today} onClick={()=>go(d)}><span>{daysOfWeek[i]}</span><b>{Number(d.slice(-2))}</b><i className={days[d]?'logged':''}/></button>)}
      <button aria-label="Следующая неделя" disabled={shift(start,7)>today} onClick={()=>go(shift(date,7)>today?today:shift(date,7))}><ChevronRight/></button>
    </div>
    {date!==today && <button className="link backToday" onClick={()=>go(today)}>Вернуться к сегодняшнему дню</button>}
  </section>
}
const goalMeta = {
  week: {type:'goals', title:'Цели недели', limit:5, add:'Цель недели'},
  month: {type:'monthGoals', title:'Цели месяца', limit:7, add:'Цель месяца'},
  year: {type:'yearGoals', title:'Цели года', limit:10, add:'Цель года'}
}
function GoalCard({state,open,save,preview=false,navigate,period='week'}) {
  const meta = goalMeta[period]
  const list = state[meta.type]?.value || []
  const done = list.filter(g=>g.done).length
  const start = monday(state.date)
  const hint = period==='week' ? `${short(start)} — ${short(shift(start,6))} · до ${meta.limit} целей`
    : period==='month' ? `${atNoon(state.date).toLocaleDateString('ru',{month:'long',year:'numeric'})} · до ${meta.limit} целей`
    : `${state.date.slice(0,4)} год · до ${meta.limit} целей`
  return <section className={'card goals '+(preview?'preview':'')}>
    <div className="row spread"><button className="row" onClick={()=>navigate(1)}><Icon icon={Target} color="purple"/><h3>{meta.title}</h3></button>
      {preview ? <button aria-label="Все цели" onClick={()=>navigate(1)}><ChevronRight/></button> : <b>{done} из {list.length}</b>}</div>
    {!preview && <p>{hint}</p>}
    {!!list.length && <div className="track"><i style={{width:`${done*100/list.length}%`}}/></div>}
    {list.map((g,i)=><div className="row entry" key={i}>
      <button className={'row fill goal '+(g.done?'done':'')} aria-pressed={g.done}
        onClick={()=>save(meta.type,list.map((v,j)=>i===j?{...g,done:!g.done}:v))}><span>{g.done&&<Check size={15}/>}</span>{g.text}</button>
      {!preview && <button aria-label="Изменить цель" onClick={()=>open('goals',i,period)}><Pencil size={17}/></button>}
    </div>)}
    {!preview && list.length < meta.limit && <button className="add" onClick={()=>open('goals',null,period)}><Plus size={18}/>Добавить цель</button>}
  </section>
}
function Goals({state,open,save,preview=false,navigate}) {
  if (preview) return <GoalCard {...{state,open,save,preview,navigate}} period="week"/>
  return <div className="stack">
    <GoalCard {...{state,open,save,navigate}} period="week"/>
    <GoalCard {...{state,open,save,navigate}} period="month"/>
    <GoalCard {...{state,open,save,navigate}} period="year"/>
  </div>
}
function Diary({state,save,open,busy,estimate,navigate,runSleep}) {
  const day = state.day.value
  const change = fields => save('day',{...day,...fields})
  const clock = () => new Date().toLocaleTimeString('en-GB',{timeZone:state.zone,hour:'2-digit',minute:'2-digit'})
  const [now,setNow] = useState(clock)
  const working = openWork(day)
  useEffect(()=>{
    setNow(clock())
    if(!working) return
    const id = setInterval(()=>setNow(clock()),30000)
    return ()=>clearInterval(id)
  },[working?.start,state.zone])
  const dishes = mealKeys.filter(k=>day.mealDetails?.[k]).map(k=>`${mealLabels[k]}: ${day.mealDetails[k]}`)
  if (day.snacks) dishes.push(`Перекусы: ${day.snacks}`)
  const counts = habitCounts(day)
  function addSmoke(product) {
    change({smoking:[...day.smoking,{product,time:clock(),amount:1}]})
  }
  const heading = (icon,color,label,key) => <button className="row head" onClick={()=>open(key)}>
    <Icon icon={icon} color={color}/><h3>{label}</h3><ChevronRight size={17}/></button>
  return <>
    <div className="row spread sectionTitle"><h2>Мой день</h2>
      <span className="row status"><CloudCheck size={17}/>{busy?'Обновление…':state.day.version?'Сохранено':'Автосохранение'}</span>
    </div>
    <div className="grid">
      <SleepCard day={day} nextDay={state.days[shift(state.today,1)]} viewingToday={state.date===state.today} change={change} heading={heading} open={open} busy={busy} onSleep={kind=>runSleep(kind)}/>
      <div className="card metric">
        {heading(Utensils,'orange','Питание','foodNote')}
        <div className="row spread"><button onClick={()=>open('foodNote')}><strong>{day.meals} <small>/ 3</small></strong></button>
          <Stepper label="питание" value={day.meals} max={3} change={count=>{
            const next = stepMeals(day,count)
            if (next) change(next)
            else open('foodNote')
          }}/></div>
        <button className="mealPreview" onClick={()=>open('foodNote')}>
          {dishes.length ? dishes.map(d=><span key={d}>{d}</span>) : <span>{day.foodNote || 'Что я ел?'}</span>}
        </button>
      </div>
      <Nutrition day={day} busy={busy} estimate={estimate} demo={state.demo}/>
      <div className="card metric training">
        {heading(Dumbbell,'mint','Тренировки','activities')}
        <div>
          {Object.entries(activities).map(([name,label])=><div key={name}>
            <button className="row goal activity" aria-label={label} aria-pressed={!!day[name]}
              disabled={busy} onClick={()=>change({[name]:!day[name]})}>
              <span>{day[name]&&<Check size={16}/>}</span>{name==='workout'?'Основная':label}
            </button>
            {day[`${name}Note`] && <button className="activityNote" onClick={()=>open('activities')}>{day[`${name}Note`]}</button>}
          </div>)}
        </div>
      </div>
      <div className="card metric">
        {heading(BriefcaseBusiness,'blue','Работа','hours')}
        <button onClick={()=>open('hours')}><strong>{formatWork(workMinutes(day, working?now:null))}</strong></button>
        {working && <p className="workOpen">Идёт с {working.start}</p>}
        <div className="workActions">
          {working
            ? <button className="primary" disabled={busy} onClick={()=>change(finishWork(day, clock()))}>Закончил</button>
            : <button className="primary" disabled={busy} onClick={()=>change(startWork(day, clock()))}>Начал</button>}
        </div>
      </div>
      <HealthCards {...{state,open,heading,change,busy}}/>
      <section className="wide card finances">
        <div className="row spread"><button className="row" onClick={()=>navigate(2)}><Icon icon={Wallet} color="green"/><h3>Финансы</h3></button>
          <button className="link row" onClick={()=>open('money')}><Plus size={17}/>Добавить</button></div>
        <button className="row spread wealthLine" onClick={()=>navigate(2)}>
          <span>Общий баланс</span><strong>{rub(accountTotal(state.accounts.value))}</strong>
        </button>
        <div className="amounts">{['income','expense'].map((k,i)=><button key={k} onClick={()=>navigate(2)}>
          <span className="row">{i?<ArrowUpRight className="red"/>:<ArrowDownRight className="teal"/>}{i?'Расход':'Доход'}</span>
          <strong>{rub(i?expenses(day):total(day.money,k))}</strong></button>)}</div>
      </section>
      <section className="card wide habits">
        {Object.entries(products).map(([product,label],i)=><div className="row" key={product}>
          <button className="row head" onClick={()=>open('smoking',null,product)}><Icon icon={Cigarette} color={i?'gray':'blue'}/><h3>{label}</h3><ChevronRight size={17}/></button>
          <b>{counts[i]??'—'} шт.</b>
          <button className="quick" disabled={busy} aria-label={`+1 ${label}`} onClick={()=>addSmoke(product)}>+1</button>
        </div>)}
        <div className="row">{heading(Wine,'rose','Алкоголь','drinks')}<b>{counts[2]??'—'} случ.</b>
          <button className="quick" aria-label="Добавить алкоголь" onClick={()=>open('drinks')}><Plus size={18}/></button></div>
      </section>
      <button className="wide card notes" onClick={()=>open('notes')}>
        <span className="row"><Icon icon={NotebookPen} color="gold"/><h3>Заметки</h3><Pencil size={17}/></span>
        <p>{day.notes || 'Как прошёл день?'}</p>
      </button>
      <button className={'wide '+(day.closed?'link':'primary')} disabled={busy} onClick={()=>day.closed?change({closed:false}):open('closed')}>
        <Check size={18}/>{day.closed?'День завершён · Открыть снова':'Завершить день'}
      </button>
    </div>
  </>
}

function Stats({state,navigate}) {
  const [month,setMonth] = useState(false)
  const {date,days,weeks} = state
  const start = month?date.slice(0,8)+'01':monday(date)
  const dates = range(start,month?Number(date.slice(-2)):((atNoon(date).getDay()+6)%7)+1)
  const s = summary(days,dates)
  const goals = month ? (state.monthGoals?.value || []) : Object.entries(weeks).filter(([w])=>w>=monday(start)&&w<=monday(date)).flatMap(([,list])=>list)
  return <div className="stack">
    <div className="row spread"><h2>Статистика</h2><div className="choice">
      <button aria-pressed={!month} onClick={()=>setMonth(false)}>Неделя</button><button aria-pressed={month} onClick={()=>setMonth(true)}>Месяц</button></div></div>
    <section className="card stack">
      <h3>{short(start)} — {short(date)}</h3>
      <p>Дней с записями: {s.count} из {dates.length}. Проценты учитывают отметки и завершённые дни. Сон без оценки не учитывается.</p>
      {[['Сон по режиму',s.sleep],['3 приёма пищи',s.food],['Зарядка',s.warmup],['Основная тренировка',s.training]].map(([label,pct])=><div key={label}>
        <div className="row spread">{label}<b>{pct===null?'—':`${pct}%`}</b></div><div className="track"><i style={{width:`${pct||0}%`}}/></div></div>)}
      <button className="row spread link" onClick={()=>navigate(1)}>{month?'Цели месяца':'Цели недели'} <b>{goals.filter(g=>g.done).length} из {goals.length}</b></button>
      <div className="row spread">Работа <b>{formatWork(s.hours*60)}</b></div>
      <button className="row spread link" onClick={()=>navigate(2)}>Доход <b className="teal">{rub(s.income)}</b></button>
      <button className="row spread link" onClick={()=>navigate(2)}>Расход <b className="red">{rub(s.expense)}</b></button>
    </section>
    <HealthStats {...{state,dates,short}}/>
  </div>
}
function Coach({state,ask,busy}) {
  const [text,setText] = useState('')
  return <div className="stack"><h2>AI-коуч</h2>
    <section className="card stack">
      <h3>Что обсудим?</h3>
      <p>{state.demo?'Деморежим: вопросы про траты и доходы считаются здесь. Остальной AI доступен в Telegram.':'Вопросы вроде «сколько потратил на бензин за год» считаются по дневнику. Для разбора в OpenRouter передаются вопрос, недавний диалог, цели и записи за 14 дней.'}</p>
      <div className="topics">{['Разбор дня','Итоги недели','План дня','Работа и доход','Привычки'].map((v,i)=>
        <button key={v} disabled={busy} onClick={()=>ask(Object.values(prompts)[i])}>{v}</button>)}</div>
      <form className="row" onSubmit={async e=>{e.preventDefault(); if(await ask(text)) setText('')}}>
        <input placeholder="Задайте вопрос…" maxLength={2500} value={text} onChange={e=>setText(e.target.value)}/>
        <button className="primary" disabled={busy||!text.trim()} aria-label="Отправить"><Send size={19}/></button>
      </form>
    </section>
    {busy&&<p role="status">Готовлю ответ…</p>}
    {state.history.slice().reverse().map(h=><section className="card stack history" key={h.id}><small>{formatDate(h.date)}</small><b>{h.question}</b><p>{h.answer}</p></section>)}
  </div>
}

function MealInput({name,value}) {
  const [text,setText] = useState(value??'')
  const [checked,setChecked] = useState(value!==null)
  return <div className="mealInput">
    <label className="row">{mealLabels[name]}<input type="checkbox" name={`${name}Done`} checked={checked}
      onChange={e=>setChecked(e.target.checked)}/></label>
    <textarea rows={2} name={name} aria-label={`Что на ${mealLabels[name].toLowerCase()}?`}
      placeholder="Что я ел?" maxLength={500} value={text}
      onChange={e=>{setText(e.target.value); setChecked(!!e.target.value.trim())}}/>
    {!checked && text.trim() && <small className="red">При сохранении описание удалится</small>}
  </div>
}

function ActivityInput({name,label,day}) {
  const note = `${name}Note`
  const [checked,setChecked] = useState(!!day[name])
  const [text,setText] = useState(day[note]??'')
  return <div className="activityInput">
    <label className="row">{label}<input type="checkbox" name={name} checked={checked}
      onChange={e=>setChecked(e.target.checked)}/></label>
    <textarea rows={3} name={note} maxLength={500} value={text} aria-label={`${label}: описание и самочувствие`}
      placeholder={name==='warmup'?'Например, 10 минут растяжки, стало легче':'Например, пробежал 5 км за 30 минут, чувствую себя хорошо'}
      onChange={e=>{
        if(!text.trim() && e.target.value.trim()) setChecked(true)
        setText(e.target.value)
      }}/>
    {!checked && text.trim() && <small>Заметка сохранится без отметки о выполнении.</small>}
  </div>
}

const zones = zoneList()
function suggestedZone() {
  const guess = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (validZone(guess) && zones.includes(guess)) return guess
  if (guess === 'UTC' || guess === 'Etc/UTC') return 'UTC'
  return zones.includes(fallbackZone) ? fallbackZone : zones[0]
}
function ZoneSelect({value, onChange, name='timezone'}) {
  return <label>Часовой пояс
    <select name={name} value={value} onChange={e=>onChange(e.target.value)} required>
      {zones.map(zone=><option key={zone} value={zone}>{zone.replaceAll('_',' ')}</option>)}
    </select>
  </label>
}
function Onboarding({busy,error,save}) {
  const [timezone,setTimezone] = useState(suggestedZone)
  return <div className="start stack onboard">
    <Sunrise size={54}/>
    <h2>Жизнь</h2>
    <p>Личный дневник: сон, еда, вода, тренировки и работа. Голосом или текстом можно записать траты. Здесь же финансы, цели и AI-коуч.</p>
    <p>Эти данные видишь только ты.</p>
    <ZoneSelect value={timezone} onChange={setTimezone}/>
    <p>Даты, напоминания и «сегодня» будут считаться в этом поясе. Позже его можно сменить в настройках.</p>
    {error && <p className="red">{error}</p>}
    <button className="primary" disabled={busy} onClick={()=>save(timezone)}>Продолжить</button>
  </div>
}
function AdminSettings({stats,busy,saveLimit}) {
  const [limit,setLimit] = useState(String(stats?.guestAiLimit || 40))
  useEffect(()=>{if(stats?.guestAiLimit) setLimit(String(stats.guestAiLimit))},[stats?.guestAiLimit])
  if(!stats) return null
  return <div className="stack adminBox">
    <h3>Админ</h3>
    <p>Пользователи: {stats.users}. Гости: {stats.guests}. Новые сегодня: {stats.today}. За 7 дней: {stats.week}.</p>
    <p>Выбрали пояс: {stats.zoned}. Запросов AI сегодня: {stats.aiToday}. Рассылка: команда /broadcast в чате с ботом.</p>
    <label>Лимит AI для пользователей в день
      <input type="number" min={1} max={1000} inputMode="numeric" value={limit} onChange={e=>setLimit(e.target.value)}/>
    </label>
    <button type="button" className="primary" disabled={busy} onClick={()=>saveLimit(Number(limit))}>Сохранить лимит</button>
    {!!stats.recent?.length && <p>{stats.recent.map(row=>`${row.admin?'админ · ':''}${row.name||'без имени'}${row.username?` @${row.username}`:''} · ${row.id}`).join('\n')}</p>}
  </div>
}
function IPhoneSetup() {
  const [connection,setConnection] = useState('')
  const [info,setInfo] = useState('')
  const [pending,setPending] = useState(false)
  const field = useRef()
  async function update(mode) {
    setPending(true)
    try {
      const result = await api(`iphone/${mode}`,{})
      setConnection(mode==='pair'?JSON.stringify(result):'')
      setInfo(mode==='pair'?'Строка доступна до закрытия настроек. Не пересылай её.':'Доступ команды отозван.')
    } catch(e) {setInfo(e.message)}
    finally {setPending(false)}
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(connection)
      setInfo('Скопировано. Вставь в команду «Жизнь» при установке.')
    } catch {
      field.current.focus()
      field.current.select()
      setInfo('Выбери «Скопировать» над выделенной строкой.')
    }
  }
  return <details className="iphoneSetup">
    <summary><Smartphone size={19}/>Кнопка действия · iPhone<ChevronDown size={16}/></summary>
    <div className="stack">
      <p>Получи файл командой /iphone в боте. Скопируй подключение ниже и вставь при установке. Команда может добавлять записи, но не читать дневник.</p>
      <p>Новая строка отключит старую. При смене временного адреса замени первое поле «Текст» в команде. Ключи бота и AI вводить не нужно.</p>
      {connection ? <>
        <textarea aria-label="Строка подключения iPhone" rows={3} readOnly ref={field} value={connection} onFocus={e=>e.target.select()}/>
        <button type="button" className="primary" onClick={copy}><Copy size={18}/>Скопировать подключение</button>
      </> : <button type="button" disabled={pending} className="primary" onClick={()=>update('pair')}>Создать подключение</button>}
      {info&&<p role="status">{info}</p>}
      <button type="button" disabled={pending} className="red" onClick={()=>update('revoke')}>Отозвать доступ iPhone</button>
    </div>
  </details>
}

function patchItem(accounts, id, next) {
  return {...accounts, items:accounts.items.map(item=>item.id===id?{...item,...next}:item)}
}
function patchWallet(accounts, id, next) {
  return {...accounts, wallets:accounts.wallets.map(wallet=>wallet.id===id?{...wallet,...next}:wallet)}
}
function RubFields({item, child, accounts, setAccounts}) {
  const named = child || (item.id !== 'cash' && item.id !== 'card')
  return <>
    {named && <label>Название счёта
      <input value={item.name} maxLength={40} onChange={e=>setAccounts(patchItem(accounts,item.id,{name:e.target.value}))}/>
    </label>}
    <label>{item.id==='card'?'На карте, ₽':`${item.name}, ₽`}
      <input type="number" step="0.01" inputMode="decimal" value={item.balance}
        onChange={e=>setAccounts(patchItem(accounts,item.id,{balance:e.target.value}))}/>
    </label>
  </>
}
function CryptoFields({wallet, child, accounts, setAccounts}) {
  const addresses = wallet.addresses?.length ? wallet.addresses : [wallet.address||'']
  const setWallet = next => setAccounts(patchWallet(accounts,wallet.id,next))
  const named = child || (wallet.id !== 'bybit' && wallet.id !== 'trust')
  return <>
    {named ? <label>Название кошелька
      <input value={wallet.name} maxLength={40} onChange={e=>setWallet({name:e.target.value})}/>
    </label> : <b>{wallet.name}</b>}
    {(wallet.coins||[]).map(coin=><label key={coin.asset}>{coin.asset}
      <input inputMode="decimal" value={coin.amount} onChange={e=>setWallet({coins:wallet.coins.map(row=>row.asset===coin.asset?{...row,amount:e.target.value}:row)})}/>
    </label>)}
    {addresses.map((address,index)=><label key={`${wallet.id}-addr-${index}`}>Публичный адрес
      <input value={address} maxLength={90} placeholder="BTC, TRON или 0x" onChange={e=>{
        const next = [...addresses]
        next[index] = e.target.value
        setWallet({addresses:next, address:next[0]||''})
      }}/>
    </label>)}
    <button type="button" className="link" onClick={()=>setWallet({addresses:[...addresses,'']})}>Добавить адрес</button>
    {wallet.id==='bybit'&&<p>Баланс Bybit лучше вести командами бота: адрес пополнения не равен биржевому счёту.</p>}
  </>
}

function Editor({modal,state,save,go,open,close,exportFile,busy,warning}) {
  const {key,index,kind} = modal
  const day = state.day.value
  const editing = index!=null
  const [income,setIncome] = useState(kind==='income' || (key==='money' && editing && day.money[index]?.kind==='income'))
  const existing = editing && (key==='money'||key==='drinks'||key==='smoking') ? day[key][index] : null
  const [product,setProduct] = useState(existing ? existing.product??'cigarette' : kind || 'neo')
  const guessed = classifyMoney({kind:income?'income':'expense',amount:1,text:existing?.text||'',category:existing?.category,subcategory:existing?.subcategory})
  const [moneyText,setMoneyText] = useState(existing?.text||'')
  const [moneyCategory,setMoneyCategory] = useState(guessed.category)
  const [moneySub,setMoneySub] = useState(guessed.subcategory)
  const [payAccount,setPayAccount] = useState(existing?.account || paySource(existing?.text) || '')
  const purses = normalizeAccounts(state.accounts?.value || defaultAccounts()).items
  const [cost,setCost] = useState(existing?.cost!=null?String(existing.cost/100):'')
  const costCents = cost==='' ? null : Math.round(Number(cost)*100)
  const possibleDuplicate = day.money.some(e=>e.kind==='expense' && e.amount===costCents)
  const [settings,setSettings] = useState(state.settings.value)
  const [timezone,setTimezone] = useState(state.needsTimezone ? suggestedZone() : state.zone)
  const [accounts,setAccounts] = useState(()=>{
    const data = normalizeAccounts(state.accounts?.value || defaultAccounts())
    return {...data, items:data.items.map(item=>({...item,balance:item.balance/100}))}
  })
  const money = key==='money', drinks = key==='drinks', smoke = key==='smoking'
  const addingAccount = key==='accounts' && kind==='add-account'
  const addingWallet = key==='accounts' && kind==='add-wallet'
  const focusId = key==='accounts' && !addingAccount && !addingWallet ? kind : null
  const focusItem = focusId ? accounts.items.find(item=>item.id===focusId) : null
  const focusWallet = focusId ? accounts.wallets.find(wallet=>wallet.id===focusId) : null
  const focusName = addingAccount ? 'Новый счёт' : addingWallet ? 'Новый криптокошелёк' : focusItem ? (focusItem.id==='card'?'На карте':focusItem.name) : focusWallet?.name
  const [newName,setNewName] = useState('')
  const [newBalance,setNewBalance] = useState('0')
  const list = day[key]
  const dialog = useRef()
  useEffect(()=>{dialog.current.showModal()},[])
  function submit(e) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.target))
    const {text='',amount,time,date} = form
    if(key in healthTitles) return save('day',{...day,...healthFields(key,form)})
    if(key==='activities') {
      const next = {...day}
      for (const name of Object.keys(activities)) {
        next[name] = form[name] ? true : day[name] == null ? null : false
        next[`${name}Note`] = form[`${name}Note`].trim()
      }
      return save('day',next)
    }
    if(key==='foodNote') {
      const details = Object.fromEntries(mealKeys.map(k=>[k,form[`${k}Done`]?form[k].trim():null]))
      return save('day',{...day,...mealFields(details),foodNote:text,snacks:form.snacks})
    }
    if(key==='calendar') return go(date)
    if(key==='settings') return save('settings',readSettings(settings,form),timezone)
    if(key==='accounts') {
      const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`
      const next = addingAccount
        ? {...accounts, items:[...accounts.items, {id:`a-${stamp}`, name:newName.trim(), balance:Number(newBalance||0)}]}
        : addingWallet
          ? {...accounts, wallets:[...accounts.wallets, {id:`w-${stamp}`, name:newName.trim(), coins:[{asset:'USDT',amount:'0'},{asset:'BTC',amount:'0'}], address:'', addresses:[]}]}
          : accounts
      return save('accounts',normalizeAccounts({
        ...next,
        items:next.items.map(item=>({...item, name:item.name.trim(), balance:Math.round(Number(item.balance||0)*100)})),
        wallets:next.wallets.map(wallet=>{
          const addresses = walletAddresses({...wallet, addresses:(wallet.addresses||[]).map(address=>address.trim()), address:(wallet.address||'').trim()})
          return {...wallet, name:wallet.name.trim(), address:addresses[0]||'', addresses,
            coins:(wallet.coins||[]).map(coin=>({asset:coin.asset, amount:formatCoin(coin.amount||0)}))}
        })
      }))
    }
    if(key==='goals') {
      const type = kind==='month'?'monthGoals':kind==='year'?'yearGoals':'goals'
      const goals = state[type].value.slice()
      goals[index??goals.length] = {text,done:goals[index]?.done||false}
      return save(type,goals)
    }
    if(key==='hours') {
      const hours = Number(amount)
      const same = Math.abs(hours - (Number(day.hours)||0)) < 0.001
      return save('day',{...day,hours,hoursLogged:true,work:same?(day.work||[]):[]})
    }
    let value = text
    if(money||drinks||smoke) {
      const record = money ? classifyMoney({text,kind:income?'income':'expense',amount:Math.round(Number(amount)*100),category:moneyCategory,subcategory:moneySub,...(payAccount?{account:payAccount}:{})}) : {text,time,amount:Number(amount)}
      if(smoke) record.product=product
      if(drinks) Object.assign(record,{cost:costCents,addExpense:!!costCents && !!form.addExpense})
      value = existing ? list.map((entry,i)=>i===index?record:entry) : [...list,record]
    }
    save('day',{...day,[key]:value})
  }
  return <dialog ref={dialog} onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>
    <form className="stack" onSubmit={submit}>
      <div className="row spread"><h2>{focusName || (key==='goals' ? types[kind==='month'?'monthGoals':kind==='year'?'yearGoals':'goals'] : types[key])}</h2><button type="button" className="close" aria-label="Закрыть" onClick={close}><X size={21}/></button></div>
      {warning}
      {key in healthTitles ? <HealthForm field={key} day={day}/> :
        key==='calendar' ? <label>Дата<input type="date" name="date" defaultValue={state.date} min="1900-01-01" max={state.today} required/></label> :
        key==='accounts' ? <>
          {addingAccount || addingWallet ? <>
            <p>{addingWallet?'Назови кошелёк. Монеты и публичный адрес можно указать потом. Сид-фразу не указывай.':'Назови счёт и при желании укажи текущую сумму.'}</p>
            <label>{addingWallet?'Название кошелька':'Название счёта'}
              <input value={newName} maxLength={40} required onChange={e=>setNewName(e.target.value)} placeholder={addingWallet?'Например, Binance':'Например, вклад'}/>
            </label>
            {addingAccount && <label>Сумма, ₽
              <input type="number" step="0.01" inputMode="decimal" value={newBalance} onChange={e=>setNewBalance(e.target.value)}/>
            </label>}
          </> : focusItem || focusWallet ? <>
            <p>{focusWallet?'Монеты и публичный адрес только этого кошелька. Сид-фразу не указывай.':'Измени сумму только этого счёта.'}</p>
            <div className="accountEdit">
              {focusItem ? <RubFields item={focusItem} child={!!focusItem.parent} accounts={accounts} setAccounts={setAccounts}/>
                : <CryptoFields wallet={focusWallet} child={!!focusWallet.parent} accounts={accounts} setAccounts={setAccounts}/>}
            </div>
          </> : <>
            <p>Рубли впиши как есть. Крипту держи в монетах: USDT, BTC и другие. Для автосверки укажи только публичный адрес, без сид-фразы.</p>
            {accountGroups(accounts).map(group=><div className="accountEdit" key={group.id}>
              <RubFields item={group} accounts={accounts} setAccounts={setAccounts}/>
              {group.children.map(child=><div className="accountChild" key={child.id}>
                <RubFields item={child} child accounts={accounts} setAccounts={setAccounts}/>
              </div>)}
              {group.id==='card'&&<button type="button" className="link" onClick={()=>setAccounts({...accounts,items:[...accounts.items,{id:`save-${Date.now()}`,name:'Накопительный счёт',balance:0,parent:'card'}]})}>Добавить накопительный счёт</button>}
            </div>)}
            {walletGroups(accounts).map(group=><div className="accountEdit" key={group.id}>
              <CryptoFields wallet={group} accounts={accounts} setAccounts={setAccounts}/>
              {group.children.map(child=><div className="accountChild" key={child.id}>
                <CryptoFields wallet={child} child accounts={accounts} setAccounts={setAccounts}/>
              </div>)}
              {group.id==='trust'&&<button type="button" className="link" onClick={()=>setAccounts({...accounts,wallets:[...accounts.wallets,{id:`w-${Date.now()}`,name:'Копилка',parent:'trust',coins:[{asset:'USDT',amount:'0'}],address:'',addresses:[]}]})}>Добавить кошелёк Trust</button>}
            </div>)}
            <div className="accountAdd">
              <button type="button" className="link" onClick={()=>open('accounts',null,'add-account')}>Добавить счёт</button>
              <button type="button" className="link" onClick={()=>open('accounts',null,'add-wallet')}>Добавить криптокошелёк</button>
            </div>
          </>}
        </> : key==='settings' ? <>
          {!state.demo&&<IPhoneSetup/>}
          {state.admin&&<AdminSettings stats={state.adminStats} busy={busy} saveLimit={guestAiLimit=>run('admin',{guestAiLimit})}/>}
          <ZoneSelect value={timezone} onChange={setTimezone}/>
          <label className="row spread"><Bell size={20}/>Напоминать в Telegram<input type="checkbox" checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.target.checked})}/></label>
          <label>Время · {timezone}<input type="time" name="time" required defaultValue={settings.time}/></label>
          <HealthSettings settings={settings}/>
          <button type="button" className="row link" onClick={exportFile}><Download size={18}/>{state.demo?'Скачать CSV':'Отправить CSV в Telegram'}</button>
          <p>{state.demo?'Демо: данные временные, отправка сообщений выключена.':'Данные хранятся на компьютере. Для AI-ответов и распознавания голоса используется OpenRouter.'}</p>
        </> : key==='goals' ? <>
          <label>Что хотите сделать?<input name="text" required pattern=".*\S.*" maxLength={200} defaultValue={state[kind==='month'?'monthGoals':kind==='year'?'yearGoals':'goals'].value[index]?.text}/></label>
          {editing&&<button type="button" className="red" onClick={()=>{
            const type = kind==='month'?'monthGoals':kind==='year'?'yearGoals':'goals'
            save(type,state[type].value.filter((_,i)=>index!==i))
          }}>Удалить цель</button>}
        </> : key==='hours' ? <>
          <p>Нажми «Начал» и «Закончил» на карточке. Здесь можно поправить итог или удалить отрезок.</p>
          {(day.work||[]).map((session,i)=><div className="row spread entry" key={i}>
            <span>{session.start} — {session.end || 'сейчас'}</span>
            <button type="button" aria-label="Удалить отрезок" onClick={()=>{
              const work = day.work.filter((_,j)=>i!==j)
              save('day',{...day,work,hours:work.length?day.hours:0,hoursLogged:true})
            }}><Trash2 size={17}/></button>
          </div>)}
          <label>Часы работы за день
            <input type="number" name="amount" step={0.01} min={0} max={48} required inputMode="decimal" defaultValue={day.hours}/></label>
        </> : money||drinks||smoke ? <>
          {money&&<div className="choice"><button type="button" aria-pressed={!income} onClick={()=>{
            setIncome(false)
            const next = classifyMoney({kind:'expense',amount:1,text:moneyText})
            setMoneyCategory(next.category); setMoneySub(next.subcategory)
          }}>Расход</button><button type="button" aria-pressed={income} onClick={()=>{
            setIncome(true)
            const next = classifyMoney({kind:'income',amount:1,text:moneyText})
            setMoneyCategory(next.category); setMoneySub(next.subcategory)
          }}>Доход</button></div>}
          {smoke&&<div className="choice">{Object.entries(products).map(([k,label])=><button type="button" key={k} aria-pressed={product===k} onClick={()=>setProduct(k)}>{label}</button>)}</div>}
          <label>{money?'Сумма, ₽':smoke?'Количество, шт.':drinks?'Количество':'Часы работы за день'}
            <input type="number" name="amount" step={smoke?1:0.01} min={key==='hours'?0:smoke?1:0.01}
              max={money?1e9:smoke?500:drinks?100000:24} required inputMode={smoke?'numeric':'decimal'} defaultValue={existing?(money?existing.amount/100:existing.amount):(key==='hours'?day.hours:smoke?1:'')}/></label>
          {(money||drinks)&&<label>{money?'Описание':'Напиток и единица измерения'}<input name="text" required={drinks} maxLength={200} value={money?moneyText:undefined} defaultValue={money?undefined:existing?.text} placeholder={money?'Например, продукты в Пятёрочке':'Например, пиво, мл'}
            onChange={money?e=>{
              const text = e.target.value
              setMoneyText(text)
              const next = classifyMoney({kind:income?'income':'expense',amount:1,text})
              setMoneyCategory(next.category); setMoneySub(next.subcategory)
              const source = paySource(text)
              if(source) setPayAccount(source)
            }:undefined}/></label>}
          {money&&<>
            <label>{income?'Зачислить на счёт':'Списать со счёта'}<select value={payAccount} onChange={e=>setPayAccount(e.target.value)}>
              <option value="">{income?'Не зачислять на счёт':'Не списывать со счёта'}</option>
              {purses.map(item=><option key={item.id} value={item.id}>{item.id==='card'?'Карта':item.name}</option>)}
            </select></label>
            <label>Категория<select name="category" value={moneyCategory} onChange={e=>{
              const category = e.target.value
              setMoneyCategory(category)
              setMoneySub(financeCatalog[income?'income':'expense'][category][0])
            }}>{Object.keys(financeCatalog[income?'income':'expense']).map(name=><option key={name}>{name}</option>)}</select></label>
            <label>Подкатегория<select name="subcategory" value={moneySub} onChange={e=>setMoneySub(e.target.value)}>
              {financeCatalog[income?'income':'expense'][moneyCategory].map(name=><option key={name}>{name}</option>)}</select></label>
          </>}
          {(smoke||drinks)&&<label>Время<input name="time" type="time" defaultValue={existing?.time??state.time} required/></label>}
          {drinks&&<>
            <label>Общая стоимость, ₽ (необязательно)<input type="number" min={0} max={1e9} step={0.01} inputMode="decimal" value={cost} onChange={e=>setCost(e.target.value)}/></label>
            {costCents>0&&<><label className="row">Добавить в расходы<input type="checkbox" name="addExpense" defaultChecked={existing?.addExpense??false}/></label>
              <p>{possibleDuplicate?'Расход на такую сумму уже есть. Не отмечай повторно, если это та же покупка.':'Оставь выключенным, если покупка уже есть в финансах.'}</p></>}
          </>}
        </> : key==='foodNote' ? <>
          <p>Впиши блюдо или просто отметь приём пищи галочкой.</p>
          {mealKeys.map(k=><MealInput key={k} name={k} value={mealsFor(day)[k]}/>)}
          <label>Перекусы<textarea rows={2} name="snacks" defaultValue={day.snacks} maxLength={500} placeholder="Например, яблоко и 30 г орехов"/></label>
          <label>Общая заметка о питании<textarea rows={2} name="text" defaultValue={day.foodNote} maxLength={500} placeholder="Необязательно"/></label>
        </> : key==='activities' ? <>
          <p>Отметь, что сделал, или опиши упражнения и самочувствие.</p>
          {Object.entries(activities).map(([name,label])=><ActivityInput key={name} name={name} label={label} day={day}/>)}
        </> : <label>Как прошёл день?
          <textarea rows={5} name="text" defaultValue={list} maxLength={5000}/></label>}
      <button className="primary" disabled={busy || ((addingAccount||addingWallet) && !newName.trim())}>{key==='closed'?'Завершить день':key==='calendar'?'Перейти':addingAccount||addingWallet||(!existing&&(money||drinks||smoke))?'Добавить':'Сохранить'}</button>
      {money&&drinkExpenses(day).map((e,i)=><button className="row spread entry" key={i} type="button" onClick={()=>open('drinks')}>
        − {rub(e.cost)} · {e.text} <small>Из алкоголя</small></button>)}
      {Array.isArray(list)&&list.map((e,i)=><div className="row spread entry" key={i}>
        <span>{money?(e.kind==='income'?'+ ':'− ')+rub(e.amount):`${e.time} · ${e.amount}`} {smoke?products[e.product??'cigarette']:money?`${e.category||''}${e.subcategory?' / '+e.subcategory:''}${e.text?' · '+e.text:''}${e.account?` · ${payLabels[e.account]||e.account}`:''}`:e.text}
          {drinks && e.cost!=null && <small> · {rub(e.cost)}{e.addExpense?' (в расходах)':''}</small>}</span>
        <div className="row">
          {(money||drinks||smoke)&&<button type="button" aria-label="Изменить запись" onClick={()=>open(key,i,money?e.kind:null)}><Pencil size={17}/></button>}
          <button type="button" aria-label="Удалить запись" onClick={()=>save('day',{...day,[key]:list.filter((_,j)=>i!==j)})}><Trash2 size={17}/></button>
        </div></div>)}
    </form>
  </dialog>
}

function App() {
  const [state,setState] = useState(null)
  const [tab,setTab] = useState(0)
  const [modal,setModal] = useState(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const lock = useRef(false)
  const stateRef = useRef(null)
  async function run(path,fields={}) {
    if(lock.current) return false
    lock.current = true
    setBusy(true); setError('')
    try {
      const viewingToday = !state || state.date===state.today
      const date = path==='timezone' || (fields.timezone && viewingToday) ? undefined : state?.date
      const result = await api(path,{date,...fields})
      if(path==='export') {
        if(result.csv) {
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob([result.csv],{type:'text/csv'}))
          a.download = 'life.csv'; a.click()
          setTimeout(()=>URL.revokeObjectURL(a.href),1000)
        } else setError('CSV отправлен в Telegram')
      } else { setState(result); stateRef.current = result }
      if(path!=='admin') setModal(null)
      if(path==='save' && tg?.isVersionAtLeast('6.1')) tg.HapticFeedback?.impactOccurred('light')
      return true
    } catch(e) {
      setError(e.message || 'Ошибка подключения')
      return false
    } finally { lock.current=false; setBusy(false) }
  }
  const go = date=>run('state',{date})
  async function pull() {
    if(lock.current || !stateRef.current) return
    try {
      const result = await api('state',{date:stateRef.current.date})
      setState(result)
      stateRef.current = result
    } catch {}
  }
  useEffect(()=>{go()},[])
  useEffect(()=>{stateRef.current = state},[state])
  useEffect(()=>{
    const refresh = ()=>{if(!document.hidden&&!modal&&state) go(state.date===state.today?undefined:state.date)}
    document.addEventListener('visibilitychange',refresh)
    return ()=>document.removeEventListener('visibilitychange',refresh)
  },[state,modal])
  useEffect(()=>{
    const tick = ()=>{if(!document.hidden) pull()}
    const id = setInterval(tick, 120000)
    return ()=>clearInterval(id)
  },[])
  if(!state) return <div className="start stack"><Sunrise size={54}/><h2>Жизнь</h2>{error?<><p>{error}</p><button className="link" onClick={()=>go()}>Повторить</button></>:'Загружаю дневник…'}</div>
  if(state.needsTimezone) return <Onboarding busy={busy} error={error} save={timezone=>run('timezone',{timezone})}/>
  function navigate(i) {setTab(i);setError('');window.scrollTo(0,0)}
  const common = {state,busy,navigate,go,open:(key,index=null,kind)=>{setError('');setModal({key,index,kind})},
    save:(type,value,timezone)=>run('save',{type,value,version:state[type].version,...(timezone?{timezone}:{})}),
    estimate:()=>run('nutrition',{version:state.day.version}),
    syncCrypto:()=>run('crypto'),
    ask:question=>{navigate(4);return run('ask',{question})},
    openOn:async (date,key,index=null,kind=null)=>{
      if(date && date!==stateRef.current?.date && !await go(date)) return
      setError(''); setModal({key,index,kind})
    }}
  const warning = error&&<div className="notice" role="alert">{error}<button type="button" onClick={()=>go(state.date)}>Обновить</button><button type="button" aria-label="Скрыть" onClick={()=>setError('')}><X size={16}/></button></div>
  return <>
    <header><div className="shell row spread">
      <button className="brand row" onClick={()=>navigate(0)}><Sunrise size={34} strokeWidth={2.4}/>Жизнь</button>
      <nav>{tabs.map(([label,I],i)=><button className={tab===i?'current':''} key={label} onClick={()=>navigate(i)}><I size={20}/>{label}</button>)}</nav>
      <div className="row">{state.demo&&<span className="demo">Демо</span>}<button className="settings" aria-label="Настройки" onClick={()=>common.open('settings')}><Settings2 size={22}/></button></div>
    </div></header>
    <main className="shell">
      <aside><Week {...common}/>{tab!==1&&<Goals preview {...common}/>}
        <div className="hint row"><Mic size={21}/><p>В чате с ботом можно записать голосом: «Потратил 450 на продукты»</p></div>
      </aside>
      <article>
        {!modal&&warning}
        {tab===0?<Diary {...common} runSleep={kind=>run('sleep',{kind,time:new Date().toLocaleTimeString('en-GB',{timeZone:state.zone,hour:'2-digit',minute:'2-digit'})})}/>:tab===1?<Goals {...common}/>:tab===2?<Finance {...common}/>:tab===3?<Stats {...common}/>:<Coach {...common}/>}
      </article>
    </main>
    {modal&&<Editor key={`${modal.key}-${modal.index}-${modal.kind||''}`} {...common} modal={modal} close={()=>{setModal(null);setError('')}} exportFile={()=>run('export')} warning={warning}/>}
  </>
}
createRoot(document.getElementById('root')).render(<App/>)
