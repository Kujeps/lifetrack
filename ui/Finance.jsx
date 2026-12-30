import React, {useEffect, useMemo, useRef, useState} from 'react'
import {ArrowDownRight, ArrowUpRight, Plus, Search, Wallet} from 'lucide-react'
import {financeBounds, financeRows, financeSeries, financeTotals, financeTree, ledger, sortFinance} from '../shared.js'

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

function Bars({points, bucket}) {
  const max = Math.max(...points.map(p => Math.max(p.income, p.expense)), 1)
  const box = useRef()
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth }, [points])
  return <div className="financeBars" ref={box} role="img" aria-label="Доходы и расходы по периодам">
    {points.map(point => <div className="financeBar" key={point.key} title={`${bucket === 'month' ? monthName(point.key) : short(point.key)} · доход ${rub(point.income)} · расход ${rub(point.expense)}`}>
      <div className="financePair">
        <i className="in" style={{height: point.income ? `${Math.max(point.income * 100 / max, 6)}%` : '0%'}}/>
        <i className="out" style={{height: point.expense ? `${Math.max(point.expense * 100 / max, 6)}%` : '0%'}}/>
      </div>
      {(points.length <= 12 || point.key.endsWith('-01') || point.key.slice(-2) === '01' || bucket === 'month') &&
        <small>{bucket === 'month' ? monthName(point.key) : Number(point.key.slice(-2))}</small>}
    </div>)}
  </div>
}

export default function Finance({state, openOn, busy}) {
  const [period, setPeriod] = useState('month')
  const [kind, setKind] = useState('all')
  const [sort, setSort] = useState('dateDesc')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [subcategory, setSubcategory] = useState('')
  const [groupKind, setGroupKind] = useState('expense')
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

  return <div className="stack financePage">
    <div className="row spread">
      <h2>Финансы</h2>
      <button className="link" disabled={busy} onClick={() => openOn(state.today, 'money')}><Plus size={17}/>Добавить</button>
    </div>
    <div className="choice financePeriods">{periods.map(([id, label]) =>
      <button key={id} aria-pressed={period === id} onClick={() => {setPeriod(id); setCategory(''); setSubcategory('')}}>{label}</button>)}</div>
    <section className="card financeHero">
      <div className="row spread"><span className="row"><Wallet size={18}/>{short(bounds.start)} — {short(bounds.end)}</span>
        <b className={totals.balance < 0 ? 'red' : 'teal'}>{rub(totals.balance)}</b></div>
      <div className="financeTotals">
        <div><span className="row"><ArrowDownRight className="teal" size={16}/>Доход</span><strong className="teal">{rub(totals.income)}</strong>
          <small>{signed(delta(totals.income, prev.income))}</small></div>
        <div><span className="row"><ArrowUpRight className="red" size={16}/>Расход</span><strong className="red">{rub(totals.expense)}</strong>
          <small>{signed(delta(totals.expense, prev.expense))}</small></div>
      </div>
      <p>{totals.count ? `${totals.count} движений в бюджете за период.` : 'За период пока нет доходов и расходов.'} Алкоголь без отметки «в расходы» показан в списке отдельно.</p>
    </section>
    <section className="card stack">
      <div className="row spread"><h3>Динамика</h3><small>зелёный — доход, красный — расход</small></div>
      {series.some(p => p.income || p.expense) ? <Bars points={series} bucket={bucket}/> : <p>Нечего показать на графике.</p>}
    </section>
    <section className="card stack">
      <div className="row spread"><h3>Категории</h3>
        <div className="choice">{[['expense', 'Расходы'], ['income', 'Доходы']].map(([id, label]) =>
          <button key={id} aria-pressed={groupKind === id} onClick={() => {setGroupKind(id); setCategory(''); setSubcategory('')}}>{label}</button>)}</div>
      </div>
      {tree.length ? tree.map(group => <div className={'financeCat ' + groupKind} key={group.name}>
        <button onClick={() => {setCategory(category === group.name && !subcategory ? '' : group.name); setSubcategory('')}}>
          <div className="row spread"><span>{group.name}</span><b>{rub(group.amount)}</b></div>
          <div className="track"><i style={{width: `${group.amount * 100 / tree[0].amount}%`}}/></div>
        </button>
        {group.children.map(child => <button className="financeSub" key={child.name} onClick={() => {setCategory(group.name); setSubcategory(subcategory === child.name ? '' : child.name)}}>
          <span>{child.name}</span><small>{rub(child.amount)}</small>
        </button>)}
      </div>) : <p>Категории появятся после записей.</p>}
    </section>
    <section className="card stack">
      <div className="row spread"><h3>Движения</h3><small>{visible.length}</small></div>
      <label className="financeSearch"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по категории или дате"/></label>
      <div className="choice">
        {[['all', 'Все'], ['income', 'Доход'], ['expense', 'Расход']].map(([id, label]) =>
          <button key={id} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}
      </div>
      <label>Сортировка<select value={sort} onChange={e => setSort(e.target.value)}>{sorts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {(category || subcategory) && <button className="link" onClick={() => {setCategory(''); setSubcategory('')}}>
        {category}{subcategory ? ` / ${subcategory}` : ''} · сбросить</button>}
      {!visible.length && <p>Подходящих записей нет.</p>}
      {visible.map(row => <button className="financeRow" key={row.id} onClick={() => openOn(row.date, row.source === 'drink' ? 'drinks' : 'money', row.index, row.kind)}>
        <span>
          <b>{row.text || `${row.category} / ${row.subcategory}`}</b>
          <small>{short(row.date)} · {row.category} / {row.subcategory}{row.source === 'drink' ? ' · из алкоголя' : ''}{row.inBudget ? '' : ' · не в бюджете'}</small>
        </span>
        <strong className={row.kind === 'income' ? 'teal' : 'red'}>{row.kind === 'income' ? '+' : '−'}{rub(row.amount)}</strong>
      </button>)}
    </section>
  </div>
}
