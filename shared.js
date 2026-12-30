export const blankDay = () => ({
  sleep: null, meals: 0, foodNote: '', warmup: null, warmupNote: '', workout: null, workoutNote: '',
  hours: 0, money: [], drinks: [], smoking: [], notes: '', closed:false,
  bedtime:null, wake:null, sleepQuality:null, water:null, weight:null,
  mood:null, energy:null, stress:null, snacks:'', nutrition:null
})

export const feelings = {mood:'Настроение',energy:'Энергия',stress:'Стресс'}
export const products = {neo:'Стики NEO',cigarette:'Сигареты'}
export const defaultSettings = () => ({
  enabled:true, time:'21:30', weekly:true, waterGoal:2000,
  neoPrice:null, neoSize:20, cigarettePrice:null, cigaretteSize:20
})
export function sleepMinutes({bedtime,wake}) {
  if (!bedtime || !wake || bedtime===wake) return null
  const mins = t=>Number(t.slice(0,2))*60+Number(t.slice(3))
  return (mins(wake)-mins(bedtime)+1440)%1440
}
export function duration(minutes) {
  return minutes==null ? '—' : `${Math.floor(minutes/60)} ч ${minutes%60} мин`
}
export function missing(day) {
  if (day.closed) return []
  return [
    day.sleep==null && !sleepMinutes(day) && 'сон',
    ...mealKeys.filter(k=>mealsFor(day)[k]===null).map(k=>mealLabels[k].toLowerCase()),
    day.water==null && 'вода',...Object.keys(feelings).filter(k=>day[k]==null).map(k=>feelings[k].toLowerCase()),
    !day.hours && !day.hoursLogged && 'часы работы'
  ].filter(Boolean)
}

export const activities = {warmup:'Зарядка', workout:'Основная тренировка'}
export const mealLabels = {breakfast:'Завтрак', lunch:'Обед', dinner:'Ужин'}
export const mealKeys = Object.keys(mealLabels)
// null — не отмечен, пустая строка — отмечен без описания.
export function mealsFor(day) {
  return day.mealDetails ?? Object.fromEntries(mealKeys.map((key,i)=>[key,i<day.meals?'':null]))
}
export function mealFields(mealDetails) {
  return {mealDetails, meals:mealKeys.filter(key=>mealDetails[key]!==null).length}
}
export function stepMeals(day, count) {
  const details = mealsFor(day)
  const add = count > day.meals
  const key = add ? mealKeys.find(k=>details[k]===null) : [...mealKeys].reverse().find(k=>details[k]==='')
  // Не удаляем записанное блюдо по нажатию «−».
  return key ? mealFields({...details,[key]:add?'':null}) : null
}
export function menuFor(day) {
  const items = {...mealsFor(day),snacks:day.snacks}
  return Object.fromEntries(Object.entries(items).filter(([,v])=>v?.trim()).map(([k,v])=>[k,v.trim()]))
}

// У напитка одна цена. В общий расход она входит только по явной отметке.
export const drinkExpenses = d => d.drinks.filter(e=>e.addExpense && e.cost)
export const expenses = d => total(d.money,'expense') + drinkExpenses(d).reduce((n,e)=>n+e.cost,0)
export const smokes = (d,type) => total(d.smoking.filter(e=>(e.product??'cigarette')===type))
export function habitCounts(d) {
  if (!d) return [null,null,null]
  return [smokes(d,'neo'),smokes(d,'cigarette'),d.drinks.length].map(n=>n || d.closed ? n : null)
}
export function habitCosts(records, settings) {
  let tobacco=0, alcohol=0, priced=true, drinksPriced=true
  for (const d of records) {
    for (const k of Object.keys(products)) {
      const n = smokes(d,k)
      if (n && !settings[k+'Price']) priced=false
      else if(n) tobacco+=n*settings[k+'Price']/settings[k+'Size']
    }
    for (const e of d.drinks) {
      if(e.cost==null) drinksPriced=false
      else alcohol+=e.cost
    }
  }
  return {tobacco:priced?Math.round(tobacco):null,alcohol:drinksPriced?alcohol:null}
}
export function weekComparison(days,date,settings) {
  const current=[], past=[]
  for (const d of range(monday(date),7)) {
    const before = days[shift(d,-7)]
    if(d<=date && days[d]?.closed && before?.closed) {
      current.push(days[d]); past.push(before)
    }
  }
  const result = {count:current.length}
  if (!result.count) return result
  const a = habitCosts(current,settings), b = habitCosts(past,settings)
  for(const k of ['tobacco','alcohol']) result[k] = a[k]==null || b[k]==null ? null : b[k]-a[k]
  result.delta = [0,1,2].map(i=>current.reduce((s,d,j)=>s+habitCounts(d)[i]-habitCounts(past[j])[i],0))
  return result
}

export function localDate(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}
export const localTime = (now = new Date()) => now.toTimeString().slice(0, 5)
export const atNoon = date => new Date(`${date}T12:00:00`)
export function shift(date, n) {
  const d = atNoon(date)
  d.setDate(d.getDate() + n)
  return localDate(d)
}
export const monday = date => shift(date, -((atNoon(date).getDay() + 6) % 7))
export const range = (start, length) => Array.from({length}, (_, i) => shift(start, i))
export const total = (entries, kind) => entries.reduce((s, e) => s + (!kind || e.kind === kind ? e.amount : 0), 0)
export const prompts = {
  day: 'Разбери мой день: успехи, трудности и 1–2 конкретных совета.',
  week: 'Разбери последние 7 дней, сравни с предыдущими 7. Оцени цели, привычки, доходы и расходы. Отметь возможные связи сна, питания, энергии и работы, только если достаточно наблюдений. Не выдавай совпадения за причины. Дай два конкретных совета.',
  plan: 'Составь план на день с учётом вчерашних записей и целей.',
  work: 'Предложи идеи для роста дохода по моим рабочим часам и заметкам.',
  habits: 'Оцени частоту курения и алкоголя, отметь прогресс и предложи мягкий шаг к отказу.'
}

export const financeCatalog = {
  expense: {
    'Еда': ['Продукты', 'Кафе', 'Доставка', 'Перекусы'],
    'Жильё': ['Аренда', 'Коммуналка', 'Быт'],
    'Транспорт': ['Общественный', 'Такси', 'Авто', 'Топливо'],
    'Здоровье': ['Аптека', 'Врачи', 'Спорт'],
    'Привычки': ['NEO', 'Сигареты', 'Алкоголь'],
    'Связь': ['Телефон', 'Интернет', 'Подписки'],
    'Покупки': ['Одежда', 'Техника', 'Для дома'],
    'Досуг': ['Развлечения', 'Хобби'],
    'Другое': ['Другое']
  },
  income: {
    'Работа': ['Зарплата', 'Подработка', 'Фриланс'],
    'Подарки': ['Подарки'],
    'Возвраты': ['Кэшбэк', 'Возврат'],
    'Другое': ['Другое']
  }
}
const moneyRules = {
  expense: [
    [/нео|стик/, 'Привычки', 'NEO'], [/сигар/, 'Привычки', 'Сигареты'],
    [/пиво|вино|алко|водк|коньяк|виски/, 'Привычки', 'Алкоголь'],
    [/кафе|ресторан|кофейн|столов/, 'Еда', 'Кафе'], [/доставк|яндекс.?еда/, 'Еда', 'Доставка'],
    [/перекус|снек|шоколад/, 'Еда', 'Перекусы'],
    [/продукт|магазин|пят[её]роч|магнит|лента|ашан|перекр[её]ст|молок|хлеб|еда/, 'Еда', 'Продукты'],
    [/аренда|квартир|ипотек/, 'Жильё', 'Аренда'], [/коммунал|жкх|электри|квартплат/, 'Жильё', 'Коммуналка'],
    [/быт|порошок|бытов/, 'Жильё', 'Быт'], [/такси|uber|яндекс.?го/, 'Транспорт', 'Такси'],
    [/метро|автобус|трамва|проезд|транспорт/, 'Транспорт', 'Общественный'],
    [/бензин|топлив|заправ/, 'Транспорт', 'Топливо'], [/авто|машин|парков/, 'Транспорт', 'Авто'],
    [/аптек|лекар/, 'Здоровье', 'Аптека'], [/врач|клиник|стомат/, 'Здоровье', 'Врачи'],
    [/спорт|зал|фитнес/, 'Здоровье', 'Спорт'], [/телефон|мобил|мтс|билайн|мегафон|теле2/, 'Связь', 'Телефон'],
    [/интернет/, 'Связь', 'Интернет'], [/подписк|netflix|spotify|кинопоиск/, 'Связь', 'Подписки'],
    [/одежд|обув/, 'Покупки', 'Одежда'], [/техник|ноут|гаджет/, 'Покупки', 'Техника'],
    [/для дома|мебел|посуд/, 'Покупки', 'Для дома'], [/кино|театр|игр|развлеч/, 'Досуг', 'Развлечения'],
    [/хобби/, 'Досуг', 'Хобби'], [/кафе/, 'Еда', 'Кафе']
  ],
  income: [
    [/зарплат|оклад|аванс|работ/, 'Работа', 'Зарплата'], [/подработ/, 'Работа', 'Подработка'],
    [/фриланс|заказ/, 'Работа', 'Фриланс'], [/подар/, 'Подарки', 'Подарки'],
    [/кэшб|кешб/, 'Возвраты', 'Кэшбэк'], [/возврат/, 'Возвраты', 'Возврат']
  ]
}
export const moneyLabel = text => (text || '').trim() || 'Без категории'
export function classifyMoney(entry) {
  const kind = entry.kind === 'income' ? 'income' : 'expense'
  const catalog = financeCatalog[kind]
  const hay = `${entry.category || ''} ${entry.subcategory || ''} ${entry.text || ''}`.toLowerCase()
  let category = catalog[entry.category] ? entry.category : null
  let subcategory = category && catalog[category].includes(entry.subcategory) ? entry.subcategory : null
  if (!category || !subcategory) {
    const hit = moneyRules[kind].find(([rule]) => rule.test(hay))
    category ||= hit?.[1] || 'Другое'
    subcategory ||= hit && hit[1] === category ? hit[2] : catalog[category][0]
  }
  if (!catalog[category]) category = 'Другое'
  if (!catalog[category].includes(subcategory)) subcategory = catalog[category][0]
  return {...entry, kind, category, subcategory}
}
export function ledger(days) {
  const rows = []
  for (const date of Object.keys(days || {}).sort()) {
    const day = days[date]
    if (!day) continue
    ;(day.money || []).forEach((entry, index) => {
      const item = classifyMoney(entry)
      rows.push({
        id: `${date}:money:${index}`, date, index, source: 'money', kind: item.kind,
        amount: item.amount, text: item.text || '', category: item.category, subcategory: item.subcategory, inBudget: true
      })
    })
    ;(day.drinks || []).forEach((entry, index) => {
      if (entry.cost == null) return
      rows.push({
        id: `${date}:drink:${index}`, date, index, source: 'drink', kind: 'expense',
        amount: entry.cost, text: entry.text || 'Алкоголь', category: 'Привычки', subcategory: 'Алкоголь', inBudget: !!entry.addExpense
      })
    })
  }
  return rows
}
export function financeBounds(period, date, today) {
  if (period === 'week') {
    const start = monday(date)
    const end = shift(start, 6)
    return {start, end: end > today ? today : end, prevStart: shift(start, -7), prevEnd: shift(start, -1)}
  }
  if (period === 'month') {
    const start = `${date.slice(0, 7)}-01`
    const next = `${shift(`${date.slice(0, 7)}-28`, 4).slice(0, 7)}-01`
    const end = shift(next, -1)
    const prevEnd = shift(start, -1)
    return {start, end: end > today ? today : end, prevStart: `${prevEnd.slice(0, 7)}-01`, prevEnd}
  }
  if (period === 'year') {
    const year = date.slice(0, 4)
    return {start: `${year}-01-01`, end: `${year}-12-31` > today ? today : `${year}-12-31`,
      prevStart: `${Number(year) - 1}-01-01`, prevEnd: `${Number(year) - 1}-12-31`}
  }
  return {start: '1900-01-01', end: today, prevStart: null, prevEnd: null}
}
export function financeRows(rows, start, end) {
  return rows.filter(row => row.date >= start && row.date <= end)
}
export function financeTotals(rows) {
  const budget = rows.filter(row => row.inBudget)
  const income = total(budget, 'income')
  const expense = total(budget, 'expense')
  return {income, expense, balance: income - expense, count: budget.length}
}
export function financeGroups(rows, key = 'category', kind = 'expense') {
  const map = new Map()
  for (const row of rows.filter(item => item.inBudget && item.kind === kind))
    map.set(row[key], (map.get(row[key]) || 0) + row.amount)
  return [...map].map(([name, amount]) => ({name, amount})).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'ru'))
}
export function financeTree(rows, kind = 'expense') {
  return financeGroups(rows, 'category', kind).map(group => ({
    ...group,
    children: financeGroups(rows.filter(row => row.category === group.name), 'subcategory', kind)
  }))
}
export function financeSeries(rows, start, end, bucket = 'day') {
  const points = []
  if (bucket === 'month') {
    for (let cursor = `${start.slice(0, 7)}-01`; cursor <= end; cursor = `${shift(`${cursor.slice(0, 7)}-28`, 4).slice(0, 7)}-01`) {
      const from = cursor < start ? start : cursor
      const next = `${shift(`${cursor.slice(0, 7)}-28`, 4).slice(0, 7)}-01`
      const to = shift(next, -1) > end ? end : shift(next, -1)
      points.push({key: cursor.slice(0, 7), ...financeTotals(financeRows(rows, from, to))})
    }
    return points
  }
  for (const date of range(start, Math.round((atNoon(end) - atNoon(start)) / 86400000) + 1))
    points.push({key: date, ...financeTotals(rows.filter(row => row.date === date))})
  return points
}
export function sortFinance(rows, sort) {
  const list = rows.slice()
  const dir = sort.endsWith('Asc') ? 1 : -1
  list.sort((a, b) => {
    if (sort.startsWith('amount')) return (a.amount - b.amount) * dir || b.date.localeCompare(a.date)
    if (sort.startsWith('category')) return a.category.localeCompare(b.category, 'ru') * (sort.endsWith('Asc') ? 1 : -1) || b.date.localeCompare(a.date)
    return a.date.localeCompare(b.date) * dir || b.amount - a.amount
  })
  return list
}

export function summary(days, dates) {
  const records = dates.map(d => days[d]).filter(Boolean)
  const pct = fn => {
    const answers = records.map(fn).filter(v=>v!=null)
    return answers.length ? Math.round(100 * answers.filter(Boolean).length / answers.length) : null
  }
  const sum = fn => records.reduce((s, d) => s + fn(d), 0)
  return {
    count: records.length, sleep: pct(d => d.sleep), food: pct(d => d.closed || d.meals===3 ? d.meals===3 : null),
    warmup: pct(d => d.warmup ?? (d.closed?false:null)), training: pct(d => d.workout ?? (d.closed?false:null)), income: sum(d => total(d.money, 'income')),
    expense: sum(expenses), hours: sum(d => d.hours * 100) / 100,
    neo:sum(d=>smokes(d,'neo')), cigarettes: sum(d => smokes(d,'cigarette')), drinks: sum(d => d.drinks.length)
  }
}
