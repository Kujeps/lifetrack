import React, {useEffect, useMemo, useRef, useState} from 'react'
import {ArrowDownRight, ArrowUpRight, Plus, Search, Wallet, X} from 'lucide-react'
import {accountGroups, accountTotal, financeBounds, financeRows, financeSeries, financeTotals, financeTree, formatCoin, investValue, ledger, payLabels, sortFinance, walletAddresses, walletGroups, walletTotal} from '../shared.js'

const rub = n => `${(n / 100).toLocaleString('ru')} ₽`
const periods = [['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год'], ['all', 'Всё']]
const sorts = [
  ['dateDesc', 'Сначала новые'],
  ['dateAsc', 'Сначала старые'],
  ['amountDesc', 'Сумма по убыванию'],
  ['amountAsc', 'Сумма по возрастанию'],
  ['categoryAsc', 'Категория А–Я']
]
const short = date => new Date(`${date}T12:00:00`).toLocaleDateString('ru', {day: 'numeric', month: 'short'}).replace('.', '')
const monthName = key => new Date(`${key}-01T12:00:00`).toLocaleDateString('ru', {month: 'short'}).replace('.', '')
const pointLabel = (key, bucket) => bucket === 'month' ? monthName(key) : short(key)
const pointRows = (rows, key, bucket) => bucket === 'month' ? rows.filter(row => row.date.startsWith(key)) : rows.filter(row => row.date === key)
const pieColors = ['#6553d9', '#3cb589', '#e07a88', '#5b8def', '#f0b45c', '#9b7bd4', '#5cc4b8', '#f08ea0', '#7d8cff', '#c4b5fd']
const polar = (cx, cy, r, deg) => {
  const rad = (deg - 90) * Math.PI / 180
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]
}
const donutSlice = (cx, cy, r, ri, a0, a1) => {
  if (a1 - a0 >= 359.99) a1 = a0 + 359.99
  const [x0, y0] = polar(cx, cy, r, a1)
  const [x1, y1] = polar(cx, cy, r, a0)
  const [x2, y2] = polar(cx, cy, ri, a0)
  const [x3, y3] = polar(cx, cy, ri, a1)
  const large = a1 - a0 > 180 ? 1 : 0
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 0 ${x1} ${y1} L ${x2} ${y2} A ${ri} ${ri} 0 ${large} 1 ${x3} ${y3} Z`
}

function CategoryPie({groups, kind, total, active, onPick}) {
  const cx = 50
  const cy = 50
  const r = 42
  const ri = 24
  let angle = 0
  const slices = groups.map((group, index) => {
    const sweep = total ? group.amount * 360 / total : 0
    const start = angle
    const end = angle + sweep
    angle = end
    return {group, start, end, color: pieColors[index % pieColors.length], pct: total ? Math.round(group.amount * 100 / total) : 0}
  })
  const activeSlice = slices.find(slice => slice.group.name === active)
  return <div className="financePie">
    <svg viewBox="0 0 100 100" role="img" aria-label="Доли категорий">
      {slices.map(({group, start, end, color, pct}) => end > start + 0.2 && <path key={group.name}
        d={donutSlice(cx, cy, r, ri, start, end)} fill={color}
        className={active && active !== group.name ? 'dim' : ''}
        tabIndex={0} role="button" aria-pressed={active === group.name}
        aria-label={`${group.name}: ${rub(group.amount)}, ${pct}%`}
        onClick={() => onPick(group.name)}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(group.name))}/>)}
      <circle cx="50" cy="50" r="24" fill="#fff"/>
      <text x="50" y="48" textAnchor="middle">{activeSlice ? `${activeSlice.pct}%` : groups.length}</text>
      <text x="50" y="58" textAnchor="middle">{activeSlice ? activeSlice.group.name : (kind === 'income' ? 'доходы' : 'расходы')}</text>
    </svg>
    <div className="financePieLegend">{slices.map(({group, color, pct}) =>
      <button type="button" key={group.name} aria-pressed={active === group.name} onClick={() => onPick(group.name)}>
        <i style={{background: color}}/><span>{group.name}</span><b>{pct}% · {rub(group.amount)}</b>
      </button>)}</div>
  </div>
}

function Bars({points, bucket, selected, onPick}) {
  const max = Math.max(...points.map(p => Math.max(p.income, p.expense)), 1)
  const box = useRef()
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth }, [points])
  return <div className="financeBars" ref={box} role="list" aria-label="Доходы и расходы по периодам">
    {points.map(point => <button type="button" className={'financeBar' + (selected === point.key ? ' active' : '')} key={point.key}
      aria-pressed={selected === point.key} onClick={() => onPick(point.key)}
      title={`${pointLabel(point.key, bucket)} · доход ${rub(point.income)} · расход ${rub(point.expense)}`}>
      <div className="financePair">
        <i className="in" style={{height: point.income ? `${Math.max(point.income * 100 / max, 6)}%` : '0%'}}/>
        <i className="out" style={{height: point.expense ? `${Math.max(point.expense * 100 / max, 6)}%` : '0%'}}/>
      </div>
      {(points.length <= 12 || point.key.endsWith('-01') || point.key.slice(-2) === '01' || bucket === 'month') &&
        <small>{bucket === 'month' ? monthName(point.key) : Number(point.key.slice(-2))}</small>}
    </button>)}
  </div>
}

function Movement({row, openOn}) {
  return <button className="financeRow" onClick={() => openOn(row.date, row.source === 'drink' ? 'drinks' : 'money', row.index, row.kind)}>
    <span>
      <b>{row.text || `${row.category} / ${row.subcategory}`}</b>
      <small>{short(row.date)} · {row.category} / {row.subcategory}{row.account ? ` · ${payLabels[row.account] || row.account}` : ''}{row.source === 'drink' ? ' · из алкоголя' : ''}{row.inBudget ? '' : ' · не в бюджете'}</small>
    </span>
    <strong className={row.kind === 'income' ? 'teal' : 'red'}>{row.kind === 'income' ? '+' : '−'}{rub(row.amount)}</strong>
  </button>
}

export default function Finance({state, openOn, open, busy, syncCrypto}) {
  const [period, setPeriod] = useState('month')
  const [kind, setKind] = useState('all')
  const [sort, setSort] = useState('dateDesc')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [subcategory, setSubcategory] = useState('')
  const [groupKind, setGroupKind] = useState('expense')
  const [picked, setPicked] = useState(null)
  const [focusKind, setFocusKind] = useState(null)
  const [pickedPoint, setPickedPoint] = useState(null)
  const bounds = financeBounds(period, state.date, state.today)
  const all = useMemo(() => ledger(state.days), [state.days])
  const current = financeRows(all, bounds.start, bounds.end)
  const previous = bounds.prevStart ? financeRows(all, bounds.prevStart, bounds.prevEnd) : []
  const totals = financeTotals(current)
  const prev = financeTotals(previous)
  const tree = financeTree(current, groupKind)
  const bucket = period === 'year' || period === 'all' ? 'month' : 'day'
  const series = financeSeries(current, bounds.start, bounds.end, bucket)
  const visible = sortFinance(current.filter(row => {
    if (kind !== 'all' && row.kind !== kind) return false
    if (category && row.category !== category) return false
    if (subcategory && row.subcategory !== subcategory) return false
    const hay = `${row.text} ${row.category} ${row.subcategory} ${row.date}`.toLowerCase()
    return hay.includes(query.trim().toLowerCase())
  }), sort)
  const delta = (now, before) => bounds.prevStart ? now - before : null
  const signed = n => n == null ? 'без сравнения' : `${n > 0 ? '+' : ''}${rub(n)} к прошлому периоду`
  const wealth = accountTotal(state.accounts?.value)
  const wallets = accountGroups(state.accounts?.value)
  const crypto = walletGroups(state.accounts?.value)
  const rates = state.accounts?.value?.rates || {}
  const invested = investValue(state.accounts?.value || {})
  const signedRub = n => `${n > 0 ? '+' : ''}${rub(n)}`
  const tiles = [
    ...wallets.flatMap(group => [
      {id: group.id, kind: 'rub', name: group.id === 'card' ? 'На карте' : group.name, hint: group.id === 'cash' ? 'Наличные' : group.id === 'card' ? 'Карта' : 'Счёт', total: group.balance, item: group},
      ...group.children.map(child => ({id: child.id, kind: 'rub', name: child.name, hint: 'Накопительный', total: child.balance, item: child}))
    ]),
    ...crypto.flatMap(group => [
      {id: group.id, kind: 'crypto', name: group.name, hint: group.coins?.length ? group.coins.map(coin => `${formatCoin(coin.amount)} ${coin.asset}`).join(' · ') : 'Криптосчёт', total: walletTotal(group, rates), item: group, invest: investValue(state.accounts?.value || {}, group.id)},
      ...group.children.map(child => ({id: child.id, kind: 'crypto', name: child.name, hint: child.coins?.length ? child.coins.map(coin => `${formatCoin(coin.amount)} ${coin.asset}`).join(' · ') : 'Криптосчёт', total: walletTotal(child, rates), item: child, invest: investValue(state.accounts?.value || {}, child.id)}))
    ])
  ]
  const detail = tiles.find(tile => tile.id === picked)
  const focusRows = focusKind ? current.filter(row => row.inBudget && row.kind === focusKind) : []
  const focusTree = focusKind ? financeTree(current, focusKind) : []
  const focusTop = focusRows.slice().sort((a, b) => b.amount - a.amount)[0]
  const point = series.find(item => item.key === pickedPoint)
  const dayRows = point ? sortFinance(pointRows(current, point.key, bucket), 'amountDesc') : []
  const dayTree = point ? financeTree(dayRows, 'expense') : []
  const pieTotal = tree.reduce((sum, group) => sum + group.amount, 0)
  const activeGroup = tree.find(group => group.name === category)
  const choosePeriod = id => {setPeriod(id); setCategory(''); setSubcategory(''); setPickedPoint(null); setFocusKind(null); setKind('all')}
  const chooseKind = next => {
    const value = focusKind === next ? null : next
    setFocusKind(value)
    setKind(value || 'all')
    if (value) setGroupKind(value)
    setCategory('')
    setSubcategory('')
  }
  const pickCategory = name => {
    const next = category === name && !subcategory ? '' : name
    setCategory(next)
    setSubcategory('')
    setPickedPoint(null)
    setFocusKind(null)
    if (next) setKind(groupKind)
  }
  const pickSubcategory = (cat, sub) => {
    setCategory(cat)
    setSubcategory(subcategory === sub ? '' : sub)
    setKind(groupKind)
    setFocusKind(null)
  }

  return <div className="stack financePage">
    <div className="row spread">
      <h2>Финансы</h2>
      <button className="link" disabled={busy} onClick={() => openOn(state.today, 'money')}><Plus size={17}/>Добавить</button>
    </div>
    <div className="choice financePeriods">{periods.map(([id, label]) =>
      <button key={id} aria-pressed={period === id} onClick={() => choosePeriod(id)}>{label}</button>)}</div>
    <section className="card financeHero">
      <div className="row spread"><span className="row"><Wallet size={18}/>{short(bounds.start)} — {short(bounds.end)}</span>
        <b className={totals.balance < 0 ? 'red' : 'teal'}>за период {rub(totals.balance)}</b></div>
      <div className="financeTotals">
        <button type="button" aria-pressed={focusKind === 'income'} onClick={() => chooseKind('income')}>
          <span className="row"><ArrowDownRight className="teal" size={16}/>Доход</span><strong className="teal">{rub(totals.income)}</strong>
          <small>{signed(delta(totals.income, prev.income))}</small>
        </button>
        <button type="button" aria-pressed={focusKind === 'expense'} onClick={() => chooseKind('expense')}>
          <span className="row"><ArrowUpRight className="red" size={16}/>Расход</span><strong className="red">{rub(totals.expense)}</strong>
          <small>{signed(delta(totals.expense, prev.expense))}</small>
        </button>
      </div>
      <p>{totals.count ? `${totals.count} движений в бюджете за период.` : 'За период пока нет доходов и расходов.'} Нажмите доход или расход, чтобы увидеть состав. Алкоголь без отметки «в расходы» показан в списке отдельно.</p>
    </section>
    {focusKind && <div className="accountSheet" onClick={() => setFocusKind(null)}>
      <div className="card stack" onClick={e => e.stopPropagation()}>
        <div className="row spread"><h3>{focusKind === 'income' ? 'Доход' : 'Расход'} за период</h3>
          <button type="button" className="close" aria-label="Закрыть" onClick={() => setFocusKind(null)}><X size={21}/></button></div>
        <strong className={focusKind === 'income' ? 'teal' : 'red'}>{rub(focusKind === 'income' ? totals.income : totals.expense)}</strong>
        <p>{signed(delta(focusKind === 'income' ? totals.income : totals.expense, focusKind === 'income' ? prev.income : prev.expense))}</p>
        <div className="row spread"><span>Записей</span><b>{focusRows.length}</b></div>
        {focusTop && <div className="row spread"><span>Самая крупная</span><b>{rub(focusTop.amount)}</b></div>}
        {focusTop && <p>{focusTop.text || `${focusTop.category} / ${focusTop.subcategory}`} · {short(focusTop.date)}</p>}
        {focusTree.slice(0, 4).map(group => <div className="row spread" key={group.name}><span>{group.name}</span><b>{rub(group.amount)}</b></div>)}
        {!focusRows.length && <p>За период таких записей нет.</p>}
      </div>
    </div>}
    <section className="card stack">
      <div className="row spread"><h3>Движения</h3><small>{visible.length}</small></div>
      <label className="financeSearch"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по категории или дате"/></label>
      <div className="choice">
        {[['all', 'Все'], ['income', 'Доход'], ['expense', 'Расход']].map(([id, label]) =>
          <button key={id} aria-pressed={kind === id} onClick={() => {setKind(id); setFocusKind(id === 'all' ? null : id)}}>{label}</button>)}
      </div>
      <label>Сортировка<select value={sort} onChange={e => setSort(e.target.value)}>{sorts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {(category || subcategory) && <button className="link" onClick={() => {setCategory(''); setSubcategory('')}}>
        {category}{subcategory ? ` / ${subcategory}` : ''} · сбросить</button>}
      {!visible.length && <p>Подходящих записей нет.</p>}
      {visible.map(row => <Movement row={row} openOn={openOn} key={row.id}/>)}
    </section>
    <section className="card stack">
      <div className="row spread"><h3>Динамика</h3><small>нажмите столбец</small></div>
      {series.some(p => p.income || p.expense) ? <Bars points={series} bucket={bucket} selected={pickedPoint} onPick={key => setPickedPoint(pickedPoint === key ? null : key)}/> : <p>Нечего показать на графике.</p>}
      {point && <div className="financePoint">
        <div className="row spread"><b>{bucket === 'month' ? monthName(point.key) : short(point.key)}</b>
          <button type="button" className="link" onClick={() => setPickedPoint(null)}>Скрыть</button></div>
        <div className="row spread"><span>Доход</span><b className="teal">{rub(point.income)}</b></div>
        <div className="row spread"><span>Расход</span><b className="red">{rub(point.expense)}</b></div>
        <div className="row spread"><span>Итог</span><b className={point.balance < 0 ? 'red' : 'teal'}>{rub(point.balance)}</b></div>
        <div className="row spread"><span>Записей</span><b>{point.count}</b></div>
        {dayTree[0] && <p>Больше всего ушло на {dayTree[0].name}: {rub(dayTree[0].amount)}.</p>}
        {dayRows.length ? dayRows.map(row => <Movement row={row} openOn={openOn} key={row.id}/>) : <p>В этот период записей нет.</p>}
      </div>}
    </section>
    <section className="card stack">
      <div className="row spread"><h3>Категории</h3>
        <div className="choice">{[['expense', 'Расходы'], ['income', 'Доходы']].map(([id, label]) =>
          <button key={id} aria-pressed={groupKind === id} onClick={() => {setGroupKind(id); setCategory(''); setSubcategory(''); setKind(id); setFocusKind(null)}}>{label}</button>)}</div>
      </div>
      <p>Кольцевая диаграмма: нажмите сектор или строку справа — движения отфильтруются.</p>
      {tree.length ? <>
        <CategoryPie groups={tree} kind={groupKind} total={pieTotal} active={category} onPick={pickCategory}/>
        {activeGroup && <div className={'financeCat ' + groupKind}>
          <h3>{activeGroup.name} · {pieTotal ? Math.round(activeGroup.amount * 100 / pieTotal) : 0}%</h3>
          <p>{rub(activeGroup.amount)} за период. Подкатегории:</p>
          {activeGroup.children.map(child => <button type="button" className="financeSub" key={child.name} aria-pressed={subcategory === child.name}
            onClick={() => pickSubcategory(activeGroup.name, child.name)}>
            <span>{child.name}</span><small>{rub(child.amount)}</small>
          </button>)}
        </div>}
      </> : <p>Категории появятся после записей.</p>}
    </section>
    <section className="card financeWealth">
      <div className="row spread">
        <span className="row"><Wallet size={18}/>Общий баланс</span>
        <div className="row">
          <button className="link" disabled={busy} onClick={() => syncCrypto?.()}>Сверить</button>
          <button className="link" disabled={busy} onClick={() => open('accounts')}>Обновить</button>
        </div>
      </div>
      <strong className={wealth < 0 ? 'red' : 'teal'}>{rub(wealth)}</strong>
      {invested.cost > 0 && <p className={invested.pnl < 0 ? 'red' : 'teal'}>Инвестиции {signedRub(invested.pnl)} к цене входа</p>}
      <div className="accountTiles">{tiles.map(tile =>
        <button type="button" className="accountTile" key={tile.id} onClick={() => setPicked(tile.id)}>
          <small>{tile.hint}</small>
          <b>{tile.name}</b>
          <strong className={tile.total < 0 ? 'red' : ''}>{rub(tile.total)}</strong>
          {tile.invest?.cost > 0 && <small className={tile.invest.pnl < 0 ? 'red' : 'teal'}>{signedRub(tile.invest.pnl)}</small>}
        </button>)}</div>
      <div className="accountAdd">
        <button type="button" className="link" disabled={busy} onClick={() => open('accounts', null, 'add-account')}>Добавить счёт</button>
        <button type="button" className="link" disabled={busy} onClick={() => open('accounts', null, 'add-wallet')}>Добавить криптокошелёк</button>
      </div>
      <p>{rates.USDT ? `1 USDT = ${rates.USDT.toLocaleString('ru')} ₽. ` : 'Курс подтянется при открытии. '}Криптосчета с адресом сверяются сами каждые 10 минут.{state.cryptoSynced ? ` Последняя сверка ${new Date(state.cryptoSynced).toLocaleTimeString('ru', {hour:'2-digit', minute:'2-digit'})}.` : ''} Нажмите на плитку, чтобы увидеть состав счёта.</p>
    </section>
    {detail && <div className="accountSheet" onClick={() => setPicked(null)}>
      <div className="card stack" onClick={e => e.stopPropagation()}>
        <div className="row spread"><h3>{detail.name}</h3><button type="button" className="close" aria-label="Закрыть" onClick={() => setPicked(null)}><X size={21}/></button></div>
        <strong className={detail.total < 0 ? 'red' : 'teal'}>{rub(detail.total)}</strong>
        {detail.kind === 'rub' ? <div className="row spread"><span>На счёте</span><b>{rub(detail.item.balance)}</b></div> : <>
          {(detail.item.coins || []).length ? detail.item.coins.map(coin =>
            <div className="row spread" key={coin.asset}><span>{formatCoin(coin.amount)} {coin.asset}</span><b>{rub(walletTotal({coins:[coin]}, rates))}</b></div>)
            : <p>Монет пока нет.</p>}
          {detail.invest?.cost > 0 && <>
            <div className="row spread"><span>Цена входа</span><b>{rub(detail.invest.cost)}</b></div>
            <div className="row spread"><span>Сейчас</span><b>{rub(detail.invest.current)}</b></div>
            <div className="row spread"><span>Результат</span><b className={detail.invest.pnl < 0 ? 'red' : 'teal'}>{signedRub(detail.invest.pnl)}</b></div>
          </>}
          {walletAddresses(detail.item).map(address => <p className="accountAddress" key={address}>{address}</p>)}
        </>}
        <button type="button" className="link" onClick={() => {setPicked(null); open('accounts', null, detail.id)}}>Изменить</button>
      </div>
    </div>}
  </div>
}
