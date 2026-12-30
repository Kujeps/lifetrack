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
