export const blankDay = () => ({
  sleep: null, meals: 0, foodNote: '', warmup: null, warmupNote: '', workout: null, workoutNote: '',
  hours: 0, work: [], money: [], drinks: [], smoking: [], notes: '', closed:false,
  bedtime:null, wake:null, sleepQuality:null, water:null, weight:null,
  mood:null, energy:null, stress:null, snacks:'', nutrition:null
})

export const feelings = {mood:'Настроение',energy:'Энергия',stress:'Стресс'}
export const products = {neo:'Стики NEO',cigarette:'Сигареты'}
export const defaultSettings = () => ({
  enabled:true, time:'21:30', weekly:true, waterGoal:2000,
  neoPrice:null, neoSize:20, cigarettePrice:null, cigaretteSize:20
})
export const coinInfo = {
  USDT: {decimals: 6, name: 'USDT'}, USD: {decimals: 6, name: 'USDT'},
  BTC: {decimals: 8, name: 'BTC'}, ETH: {decimals: 18, name: 'ETH'},
  BNB: {decimals: 18, name: 'BNB'}, TRX: {decimals: 6, name: 'TRX'}
}
const emptyRates = () => ({USD:0, USDT:0, BTC:0, ETH:0, BNB:0, TRX:0, BYBIT_BTC:0, BYBIT_ETH:0, BYBIT_BNB:0, BYBIT_TRX:0, updated:null})
export const defaultAccounts = () => ({
  items: [
    {id:'cash', name:'Наличка', balance:0},
    {id:'card', name:'Карта', balance:0}
  ],
  wallets: [],
  rates: emptyRates(),
  lots: []
})
export const ownerAccounts = () => ({
  items: [
    {id:'cash', name:'Наличка', balance:0},
    {id:'card', name:'Банковская карта', balance:0},
    {id:'savings', name:'Накопительный счёт', balance:0, parent:'card'}
  ],
  wallets: [
    {id:'bybit', name:'Bybit', coins:[{asset:'USDT', amount:'0'}, {asset:'BTC', amount:'0'}], address:'', addresses:[]},
    {id:'trust', name:'Trust Wallet', coins:[{asset:'USDT', amount:'0'}, {asset:'BTC', amount:'0'}], address:'', addresses:[]}
  ],
  rates: emptyRates(),
  lots: []
})
export const investAssets = ['BTC', 'ETH', 'BNB', 'TRX']
const cleanAmount = value => String(value ?? '0').trim().replace(',', '.')
export function coinUnits(amount, asset) {
  const decimals = coinInfo[asset]?.decimals ?? 8
  const [whole, frac = ''] = cleanAmount(amount).split('.')
  if (!/^\d+$/.test(whole) || (frac && !/^\d+$/.test(frac))) throw new Error('Некорректная сумма монеты')
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0')
}
export function fromUnits(units, asset) {
  const decimals = coinInfo[asset]?.decimals ?? 8
  const sign = units < 0n ? '-' : ''
  const value = units < 0n ? -units : units
  const base = 10n ** BigInt(decimals)
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return sign + (value / base).toString() + (frac ? '.' + frac : '')
}
export function addCoins(left, right, asset) {
  return fromUnits(coinUnits(left, asset) + coinUnits(right, asset), asset)
}
export function subCoins(left, right, asset) {
  const next = coinUnits(left, asset) - coinUnits(right, asset)
  if (next < 0n) throw new Error('Недостаточно монет на счёте')
  return fromUnits(next, asset)
}
export function formatCoin(amount) {
  const value = cleanAmount(amount)
  if (!value.includes('.')) return value.replace(/^0+(?=\d)/, '') || '0'
  return value.replace(/0+$/, '').replace(/\.$/, '') || '0'
}
export function coinRate(asset, rates = {}) {
  if (asset === 'USD') return rates.USDT || rates.USD || 0
  return rates[asset] || 0
}
export function coinsToRub(amount, asset, rates) {
  return Math.round(Number(cleanAmount(amount)) * coinRate(asset, rates) * 100)
}
export function walletTotal(wallet, rates) {
  return (wallet?.coins || []).reduce((sum, coin) => sum + coinsToRub(coin.amount, coin.asset, rates), 0)
}
const lotId = () => `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
function cleanLots(raw = []) {
  return (Array.isArray(raw) ? raw : []).filter(lot => investAssets.includes(lot.asset) && coinUnits(lot.amount || 0, lot.asset) > 0n)
    .map(lot => ({id: lot.id || lotId(), wallet: lot.wallet, asset: lot.asset, amount: formatCoin(lot.amount), cost: Math.max(0, Math.round(Number(lot.cost) || 0))}))
}
function lotsOf(accounts, wallet, asset) {
  return (accounts.lots || []).filter(lot => lot.wallet === wallet && lot.asset === asset)
}
function lotAmount(lots, asset) {
  return lots.reduce((sum, lot) => addCoins(sum, lot.amount, asset), '0')
}
function lotCost(lots) {
  return lots.reduce((sum, lot) => sum + (lot.cost || 0), 0)
}
export function investValue(accounts, walletId = null) {
  const data = accounts.lots ? accounts : normalizeAccounts(accounts)
  const lots = (data.lots || []).filter(lot => !walletId || lot.wallet === walletId)
  const cost = lotCost(lots)
  const current = lots.reduce((sum, lot) => sum + coinsToRub(lot.amount, lot.asset, data.rates), 0)
  return {cost, current, pnl: current - cost}
}
export function reconcileLots(accounts) {
  const lots = cleanLots(accounts.lots)
  for (const wallet of accounts.wallets) {
    for (const asset of investAssets) {
      const held = wallet.coins.find(coin => coin.asset === asset)?.amount || '0'
      const own = lots.filter(lot => lot.wallet === wallet.id && lot.asset === asset)
      const tracked = lotAmount(own, asset)
      const diff = coinUnits(held, asset) - coinUnits(tracked, asset)
      if (diff > 0n) {
        const amount = fromUnits(diff, asset)
        lots.push({id: lotId(), wallet: wallet.id, asset, amount, cost: coinsToRub(amount, asset, accounts.rates)})
      } else if (diff < 0n) {
        let left = -diff
        for (const lot of own) {
          if (left <= 0n) break
          const units = coinUnits(lot.amount, asset)
          if (units <= left) {
            lot.amount = '0'
            left -= units
          } else {
            const remain = units - left
            lot.cost = Math.round(lot.cost * Number(remain) / Number(units))
            lot.amount = fromUnits(remain, asset)
            left = 0n
          }
        }
      }
    }
  }
  accounts.lots = lots.filter(lot => coinUnits(lot.amount, lot.asset) > 0n && accounts.wallets.some(wallet => wallet.id === lot.wallet))
  return accounts
}
function addLot(accounts, wallet, asset, amount, cost) {
  if (!investAssets.includes(asset) || coinUnits(amount, asset) <= 0n) return
  accounts.lots = [...(accounts.lots || []), {id: lotId(), wallet, asset, amount: formatCoin(amount), cost: Math.max(0, Math.round(cost || 0))}]
}
function moveLots(accounts, from, to, asset, amount) {
  if (!investAssets.includes(asset)) return
  let left = coinUnits(amount, asset)
  const moved = []
  for (const lot of accounts.lots || []) {
    if (left <= 0n || lot.wallet !== from || lot.asset !== asset) continue
    const units = coinUnits(lot.amount, asset)
    if (units <= left) {
      lot.wallet = to
      left -= units
    } else {
      const take = left
      const remain = units - take
      const takeCost = Math.round(lot.cost * Number(take) / Number(units))
      moved.push({id: lotId(), wallet: to, asset, amount: fromUnits(take, asset), cost: takeCost})
      lot.amount = fromUnits(remain, asset)
      lot.cost -= takeCost
      left = 0n
    }
  }
  accounts.lots = [...(accounts.lots || []).filter(lot => coinUnits(lot.amount, lot.asset) > 0n), ...moved]
}
export function normalizeAccounts(raw = {}) {
  const base = defaultAccounts()
  const items = (raw.items?.length ? raw.items : base.items)
    .filter(item => item.id !== 'crypto' || item.balance)
    .map(item => ({...item, balance: Number(item.balance) || 0}))
  for (const item of base.items) if (!items.some(row => row.id === item.id)) items.push({...item})
  const wallets = (Array.isArray(raw.wallets) ? raw.wallets : base.wallets).map(wallet => {
    const addresses = walletAddresses(wallet)
    return {
      id: wallet.id, name: wallet.name, parent: wallet.parent, address: addresses[0] || '', addresses,
      coins: (wallet.coins || []).map(coin => ({asset: coin.asset === 'USD' ? 'USDT' : coin.asset, amount: formatCoin(coin.amount)}))
    }
  })
  return reconcileLots({items, wallets, rates: {...base.rates, ...raw.rates}, lots: cleanLots(raw.lots)})
}
export function accountTotal(accounts) {
  const data = normalizeAccounts(accounts)
  return data.items.reduce((sum, item) => sum + (item.balance || 0), 0)
    + data.wallets.reduce((sum, wallet) => sum + walletTotal(wallet, data.rates), 0)
}
export function accountGroups(accounts) {
  const items = normalizeAccounts(accounts).items
  return items.filter(item => !item.parent).map(root => {
    const children = items.filter(item => item.parent === root.id)
    return {...root, children, total: (root.balance || 0) + children.reduce((sum, item) => sum + (item.balance || 0), 0)}
  })
}
export function walletGroups(accounts) {
  const wallets = normalizeAccounts(accounts).wallets
  return wallets.filter(wallet => !wallet.parent).map(root => {
    const children = wallets.filter(wallet => wallet.parent === root.id)
    return {...root, children, total: walletTotal(root, accounts.rates) + children.reduce((sum, wallet) => sum + walletTotal(wallet, accounts.rates), 0)}
  })
}
const walletAlias = text => {
  const value = text.toLowerCase()
  if (/байбит|bybit/.test(value)) return 'bybit'
  if (/траст|trust/.test(value)) return 'trust'
  return null
}
export function findWallet(accounts, hint) {
  const data = normalizeAccounts(accounts)
  const raw = String(hint || '').trim()
  const alias = walletAlias(raw)
  if (alias) return data.wallets.find(wallet => wallet.id === alias)
  const name = raw.toLowerCase().replace(/ё/g, 'е')
  return data.wallets.find(wallet => wallet.id === raw || wallet.name.toLowerCase().replace(/ё/g, 'е') === name)
}
export function ensureWallet(accounts, hint, parent = 'trust') {
  const data = normalizeAccounts(accounts)
  const found = findWallet(data, hint)
  if (found) return {accounts: data, wallet: found}
  const name = String(hint || 'Кошелёк').trim() || 'Кошелёк'
  const parentId = parent && data.wallets.some(wallet => wallet.id === parent) ? parent : undefined
  const wallet = {id: `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name, parent: parentId, coins: [], address: '', addresses: []}
  data.wallets.push(wallet)
  return {accounts: data, wallet}
}
function coinOf(wallet, asset) {
  return wallet.coins.find(coin => coin.asset === asset) || {asset, amount: '0'}
}
function setCoin(wallet, asset, amount) {
  const next = formatCoin(amount)
  const coins = wallet.coins.map(coin => coin.asset === asset ? {...coin, amount: next} : coin)
  if (!coins.some(coin => coin.asset === asset) && coinUnits(next, asset) > 0n) coins.push({asset, amount: next})
  wallet.coins = coins.filter(coin => coinUnits(coin.amount, coin.asset) > 0n || ['USDT','BTC'].includes(coin.asset))
}
export function applyCrypto(accounts, op) {
  let data = normalizeAccounts(accounts)
  const touch = hint => {
    const next = ensureWallet(data, hint, walletAlias(hint) ? undefined : 'trust')
    data = next.accounts
    return data.wallets.find(wallet => wallet.id === next.wallet.id)
  }
  if (op.kind === 'crypto_income') {
    const wallet = touch(op.wallet)
    setCoin(wallet, op.asset, addCoins(coinOf(wallet, op.asset).amount, op.amount, op.asset))
    const rub = coinsToRub(op.amount, op.asset, data.rates)
    addLot(data, wallet.id, op.asset, op.amount, rub)
    return {accounts: reconcileLots(data), money: rub ? {kind:'income', amount: rub, text: op.text || `${formatCoin(op.amount)} ${op.asset} · ${wallet.name}`, category:'Работа', subcategory:'Фриланс'} : null}
  }
  if (op.kind === 'crypto_trade') {
    const wallet = touch(op.wallet)
    const spendAsset = op.spendAsset || 'USDT'
    if (!coinRate(op.asset, data.rates) || !coinRate(spendAsset, data.rates)) throw new Error('Нет курса для покупки. Подождите обновления курса.')
    const bybitPx = wallet.id === 'bybit' ? Number(data.rates[`BYBIT_${op.asset}`] || 0) : 0
    const unitPx = bybitPx || coinRate(op.asset, data.rates) / coinRate(spendAsset, data.rates)
    const bought = op.amount || formatCoin(Number(op.spend) / unitPx)
    const spend = op.spend || formatCoin(Number(bought) * unitPx)
    setCoin(wallet, spendAsset, subCoins(coinOf(wallet, spendAsset).amount, spend, spendAsset))
    setCoin(wallet, op.asset, addCoins(coinOf(wallet, op.asset).amount, bought, op.asset))
    addLot(data, wallet.id, op.asset, bought, coinsToRub(spend, spendAsset, data.rates))
    return {accounts: reconcileLots(data), bought, spend}
  }
  if (op.kind === 'crypto_transfer') {
    const fromId = touch(op.from).id
    const toId = touch(op.to).id
    const from = data.wallets.find(wallet => wallet.id === fromId)
    const to = data.wallets.find(wallet => wallet.id === toId)
    const amount = op.all ? coinOf(from, op.asset).amount : op.amount
    setCoin(from, op.asset, subCoins(coinOf(from, op.asset).amount, amount, op.asset))
    setCoin(to, op.asset, addCoins(coinOf(to, op.asset).amount, amount, op.asset))
    moveLots(data, from.id, to.id, op.asset, amount)
    return {accounts: reconcileLots(data)}
  }
  if (op.kind === 'crypto_address') {
    const wallet = touch(op.wallet)
    const address = normalizeAddress(op.address)
    const addresses = walletAddresses(wallet)
    if (address && !addresses.includes(address)) addresses.push(address)
    wallet.addresses = addresses
    wallet.address = addresses[0] || ''
    return {accounts: data}
  }
  return {accounts: data}
}
export function normalizeAddress(address) {
  const value = String(address || '').trim()
  return /^bc1/i.test(value) ? value.toLowerCase() : value
}
export function walletAddresses(wallet) {
  return [...new Set([...(wallet?.addresses || []), wallet?.address].map(normalizeAddress).filter(Boolean))]
}
export function findPublicAddress(text) {
  const raw = String(text || '')
  return raw.match(/\b(0x[a-fA-F0-9]{40})\b/)?.[1]
    || raw.match(/\b(T[1-9A-HJ-NP-Za-km-z]{33})\b/)?.[1]
    || raw.match(/\b((?:bc1)[a-zA-HJ-NP-Z0-9]{25,87})\b/i)?.[1]
    || raw.match(/\b([13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/)?.[1]
    || ''
}
export function detectChain(address) {
  const value = normalizeAddress(address)
  if (/^bc1[a-z0-9]{25,87}$/.test(value) || /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(value)) return 'btc'
  if (/^0x[a-fA-F0-9]{40}$/.test(value)) return 'evm'
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value)) return 'tron'
  return null
}
export function looksLikeSecret(text) {
  const value = String(text || '').trim()
  if (/^(?:[a-z]+\s+){11,23}[a-z]+$/i.test(value)) return true
  if (/^(0x)?[a-fA-F0-9]{64}$/.test(value)) return true
  return false
}
export function parseCrypto(text) {
  const raw = String(text || '').trim()
  if (!raw || looksLikeSecret(raw)) return looksLikeSecret(raw) ? [{kind:'crypto_secret'}] : []
  const hay = raw.toLowerCase().replace(/ё/g, 'е')
  const address = findPublicAddress(raw)
  if (address && (/(адрес|привяз|кошел|биткоин|bitcoin|\bbtc\b)/.test(hay) || raw === address || raw.toLowerCase() === address.toLowerCase())) {
    const named = hay.match(/кошел[её]к[а-я]*\s+([a-zа-я0-9-]+)/) || hay.match(/(байбит|bybit|траст[а-я]*|копилк[а-я]*|биткоин|bitcoin)/)
    const wallet = named?.[1] || (detectChain(address) === 'btc' ? 'биткоин' : 'trust')
    return [{kind:'crypto_address', wallet, address: normalizeAddress(address)}]
  }
  if (/(проверь|сверь|обнови).{0,20}крипт/.test(hay) || hay === 'проверь крипту') return [{kind:'crypto_sync'}]
  const amount = hay.match(/(\d+(?:[.,]\d+)?)\s*(\$|usd|usdt|юсдт|доллар)/)
  const walletHint = hay.match(/кошел[её]к[а-я]*\s+([a-zа-я0-9-]+)/)?.[1]
  const onBybit = /байбит|bybit/.test(hay)
  const onTrust = /траст|trust/.test(hay)
  const buyAsset = /эфир|ethereum|\beth\b/.test(hay) ? 'ETH' : /биткоин|bitcoin|\bbtc\b/.test(hay) ? 'BTC' : /\bbnb\b|бнб/.test(hay) ? 'BNB' : /\btrx\b|трон/.test(hay) ? 'TRX' : null
  const coinBuy = buyAsset && hay.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:${buyAsset === 'BTC' ? 'btc|биткоин\\w*' : buyAsset === 'ETH' ? 'eth|эфир\\w*' : buyAsset === 'BNB' ? 'bnb|бнб' : 'trx|трон\\w*'})`))
  const entries = []
  if (/(купил|покуп|инвест|конверт)/.test(hay) && buyAsset && (amount || coinBuy)) {
    const trade = {kind:'crypto_trade', wallet: onBybit || !onTrust ? 'bybit' : 'trust', spendAsset:'USDT', asset: buyAsset, text: raw}
    const got = hay.match(/(?:получ[а-я]*|пришл[а-я]*|зачисл[а-я]*|вышл[а-я]*)\s+(\d+(?:[.,]\d+)?)/)
    if (amount) trade.spend = amount[1].replace(',', '.')
    if (got) trade.amount = got[1].replace(',', '.')
    else if (coinBuy) trade.amount = coinBuy[1].replace(',', '.')
    entries.push(trade)
    if (/(перевел|перевёл|отправ)/.test(hay)) entries.push({kind:'crypto_transfer', asset: buyAsset, from: onBybit || !onTrust ? 'bybit' : 'trust', to: walletHint || (onTrust ? 'trust' : 'копилка'), all:true, text: raw})
    return entries
  }
  if (/(перевел|перевёл|отправ)/.test(hay) && amount) {
    const from = /с байбит|с bybit/.test(hay) || onBybit && !/на байбит|на bybit/.test(hay) ? 'bybit' : onTrust ? 'trust' : 'bybit'
    const to = walletHint || (onTrust ? 'trust' : onBybit && /на байбит|на bybit/.test(hay) ? 'bybit' : 'trust')
    return [{kind:'crypto_transfer', asset:'USDT', amount: amount[1].replace(',', '.'), from, to, text: raw}]
  }
  if (/(получ|оплат|пришл|зачисл)/.test(hay) && amount) {
    return [{kind:'crypto_income', asset:'USDT', amount: amount[1].replace(',', '.'), wallet: onTrust ? (walletHint || 'trust') : 'bybit', text: raw}]
  }
  return []
}
export function sleepMinutes({bedtime,wake}) {
  if (!bedtime || !wake || bedtime===wake) return null
  const mins = t=>Number(t.slice(0,2))*60+Number(t.slice(3))
  return (mins(wake)-mins(bedtime)+1440)%1440
}
const clockMinutes = value => Number(value.slice(0,2))*60+Number(value.slice(3))
export function bedtimeTargetDate(date, bedtime, today, clock) {
  if (date !== today) return date
  if (clockMinutes(bedtime) >= 12 * 60 && clockMinutes(clock) >= 12 * 60) return shift(date, 1)
  return date
}
export function openSleep(day) {
  return !!(day?.bedtime && !day?.wake)
}
export function startSleep(day, time) {
  return {...day, bedtime: time, wake: null}
}
export function finishSleep(day, time) {
  return {...day, wake: time}
}
export function duration(minutes) {
  return minutes==null ? '—' : `${Math.floor(minutes/60)} ч ${minutes%60} мин`
}
export function sessionMinutes(session, now) {
  if (!session?.start) return 0
  const end = session.end || now
  if (!end) return 0
  return (clockMinutes(end) - clockMinutes(session.start) + 1440) % 1440
}
export function workMinutes(day, now) {
  const sessions = day?.work || []
  if (!sessions.length) return Math.round((Number(day?.hours) || 0) * 60)
  return sessions.reduce((sum, session) => sum + sessionMinutes(session, session.end ? null : now), 0)
}
export function workHours(day) {
  return Math.round(workMinutes(day) / 60 * 100) / 100
}
export function formatWork(minutes) {
  const total = Math.max(0, Math.round(minutes || 0))
  const hours = Math.floor(total / 60), mins = total % 60
  if (!hours) return `${mins} мин`
  if (!mins) return `${hours} ч`
  return `${hours} ч ${mins} мин`
}
export function openWork(day) {
  return (day?.work || []).find(session => session.start && !session.end) || null
}
export function startWork(day, time) {
  if (openWork(day)) return day
  const work = [...(day.work || []), {start: time, end: null}]
  return {...day, work, hours: workHours({...day, work}), hoursLogged: true}
}
export function finishWork(day, time) {
  const work = (day.work || []).map(session => ({...session}))
  const open = [...work].reverse().find(session => session.start && !session.end)
  if (!open) return day
  open.end = time
  return {...day, work, hours: workHours({...day, work}), hoursLogged: true}
}
export function missing(day) {
  if (day.closed) return []
  return [
    day.sleep==null && !sleepMinutes(day) && 'сон',
    ...mealKeys.filter(k=>mealsFor(day)[k]===null).map(k=>mealLabels[k].toLowerCase()),
    day.water==null && 'вода',...Object.keys(feelings).filter(k=>day[k]==null).map(k=>feelings[k].toLowerCase()),
    !day.hours && !day.hoursLogged && !openWork(day) && 'часы работы'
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

export const fallbackZone = 'Europe/Samara'
export const defaultAiLimit = 40
export function validZone(zone) {
  const value = String(zone || '').trim()
  if (!value) return false
  try {
    Intl.DateTimeFormat('en-US', {timeZone: value})
    return true
  } catch {
    return false
  }
}
function zonedParts(now, zone, options) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23', ...options})
    .formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
}
export function localDate(now = new Date(), zone) {
  if (!validZone(zone))
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const part = zonedParts(now, zone, {year: 'numeric', month: '2-digit', day: '2-digit'})
  return `${part.year}-${part.month}-${part.day}`
}
export function localTime(now = new Date(), zone) {
  if (!validZone(zone)) return now.toTimeString().slice(0, 5)
  const part = zonedParts(now, zone, {hour: '2-digit', minute: '2-digit'})
  const hour = part.hour === '24' ? '00' : String(part.hour).padStart(2, '0')
  return `${hour}:${part.minute}`
}
export function localWeekday(now = new Date(), zone) {
  if (!validZone(zone)) return now.getDay()
  return {Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6}[zonedParts(now, zone, {weekday: 'short'}).weekday]
}
export function zoneList() {
  let list
  try { list = Intl.supportedValuesOf('timeZone') }
  catch { list = [fallbackZone, 'Europe/Moscow'] }
  return [...new Set(['UTC', fallbackZone, ...list])]
}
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
export const payLabels = {cash:'наличка', card:'карта', savings:'накопительный счёт'}
export function paySource(text) {
  const hay = String(text || '').toLowerCase().replaceAll('ё', 'е')
  const marks = []
  const add = (id, rule) => {
    const match = hay.match(rule)
    if (match) marks.push({id, at: match.index})
  }
  add('savings', /накопит/)
  add('cash', /наличк|наличн|налом|(^|[^а-я])нал([^а-я]|$)|кэш|кешем|cash/)
  add('card', /карт(ой|е|ы|у|очк)|с карты|безнал|visa|mastercard|(^|[^а-я])мир([^а-я]|$)/)
  if (!marks.length) return null
  return marks.sort((a, b) => a.at - b.at).at(-1).id
}
export function payDelta(entries = []) {
  const delta = {}
  for (const entry of entries) {
    if (!entry?.account || !(entry.amount > 0)) continue
    const sign = entry.kind === 'income' ? 1 : -1
    delta[entry.account] = (delta[entry.account] || 0) + sign * entry.amount
  }
  return delta
}
export function applyPayDelta(accounts, before = {}, after = {}) {
  const next = normalizeAccounts(accounts)
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const change = (after[id] || 0) - (before[id] || 0)
    const item = next.items.find(row => row.id === id)
    if (item && change) item.balance += change
  }
  return next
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
        amount: item.amount, text: item.text || '', category: item.category, subcategory: item.subcategory, account: item.account, inBudget: true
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
const foldAsk = text => String(text || '').toLowerCase().replaceAll('ё', 'е')
const rubAsk = amount => `${(amount / 100).toLocaleString('ru')} ₽`
const askMonths = [
  ['январ', 1, 'январь'], ['феврал', 2, 'февраль'], ['март', 3, 'март'], ['апрел', 4, 'апрель'],
  ['ма[йяе]', 5, 'май'], ['июн', 6, 'июнь'], ['июл', 7, 'июль'], ['август', 8, 'август'],
  ['сентябр', 9, 'сентябрь'], ['октябр', 10, 'октябрь'], ['ноябр', 11, 'ноябрь'], ['декабр', 12, 'декабрь']
]
const askTargets = [
  [/бензин|топлив|заправ|азс|дизел/, {kind:'expense', category:'Транспорт', subcategory:'Топливо', title:'бензин'}],
  [/такси|uber|яндекс.?го/, {kind:'expense', category:'Транспорт', subcategory:'Такси', title:'такси'}],
  [/метро|автобус|трамва|проездн|общественн/, {kind:'expense', category:'Транспорт', subcategory:'Общественный', title:'общественный транспорт'}],
  [/машин|автомобил|парковк|(^|[^а-я])авто([^а-я]|$)/, {kind:'expense', car:true, title:'машину'}],
  [/транспорт/, {kind:'expense', category:'Транспорт', title:'транспорт'}],
  [/продукт|магазин|пятероч|магнит|лент[аеуы]|ашан|перекресток/, {kind:'expense', category:'Еда', subcategory:'Продукты', title:'продукты'}],
  [/кафе|ресторан|кофейн|столов/, {kind:'expense', category:'Еда', subcategory:'Кафе', title:'кафе'}],
  [/доставк|яндекс.?еда/, {kind:'expense', category:'Еда', subcategory:'Доставка', title:'доставку'}],
  [/перекус|снек/, {kind:'expense', category:'Еда', subcategory:'Перекусы', title:'перекусы'}],
  [/еда|питани|поесть/, {kind:'expense', category:'Еда', title:'еду'}],
  [/аренда|квартир|ипотек/, {kind:'expense', category:'Жильё', subcategory:'Аренда', title:'аренду'}],
  [/коммунал|жкх|квартплат|электри/, {kind:'expense', category:'Жильё', subcategory:'Коммуналка', title:'коммуналку'}],
  [/быт|порошок/, {kind:'expense', category:'Жильё', subcategory:'Быт', title:'быт'}],
  [/жилье|квартир/, {kind:'expense', category:'Жильё', title:'жильё'}],
  [/аптек|лекар/, {kind:'expense', category:'Здоровье', subcategory:'Аптека', title:'аптеку'}],
  [/врач|клиник|стомат/, {kind:'expense', category:'Здоровье', subcategory:'Врачи', title:'врачей'}],
  [/спорт|зал|фитнес/, {kind:'expense', category:'Здоровье', subcategory:'Спорт', title:'спорт'}],
  [/здоров/, {kind:'expense', category:'Здоровье', title:'здоровье'}],
  [/нео|стик/, {kind:'expense', category:'Привычки', subcategory:'NEO', title:'NEO'}],
  [/сигар/, {kind:'expense', category:'Привычки', subcategory:'Сигареты', title:'сигареты'}],
  [/пиво|вино|алко|водк|коньяк|виски|алкогол/, {kind:'expense', category:'Привычки', subcategory:'Алкоголь', title:'алкоголь'}],
  [/привыч/, {kind:'expense', category:'Привычки', title:'привычки'}],
  [/телефон|мобил|мтс|билайн|мегафон|теле2/, {kind:'expense', category:'Связь', subcategory:'Телефон', title:'телефон'}],
  [/интернет/, {kind:'expense', category:'Связь', subcategory:'Интернет', title:'интернет'}],
  [/подписк|netflix|spotify|кинопоиск/, {kind:'expense', category:'Связь', subcategory:'Подписки', title:'подписки'}],
  [/связ/, {kind:'expense', category:'Связь', title:'связь'}],
  [/одежд|обув/, {kind:'expense', category:'Покупки', subcategory:'Одежда', title:'одежду'}],
  [/техник|ноут|гаджет/, {kind:'expense', category:'Покупки', subcategory:'Техника', title:'технику'}],
  [/для дома|мебел|посуд/, {kind:'expense', category:'Покупки', subcategory:'Для дома', title:'дом'}],
  [/покупк/, {kind:'expense', category:'Покупки', title:'покупки'}],
  [/кино|театр|игр|развлеч/, {kind:'expense', category:'Досуг', subcategory:'Развлечения', title:'развлечения'}],
  [/хобби/, {kind:'expense', category:'Досуг', subcategory:'Хобби', title:'хобби'}],
  [/досуг/, {kind:'expense', category:'Досуг', title:'досуг'}],
  [/зарплат|оклад|аванс/, {kind:'income', category:'Работа', subcategory:'Зарплата', title:'зарплату'}],
  [/подработ/, {kind:'income', category:'Работа', subcategory:'Подработка', title:'подработку'}],
  [/фриланс/, {kind:'income', category:'Работа', subcategory:'Фриланс', title:'фриланс'}],
  [/подар/, {kind:'income', category:'Подарки', title:'подарки'}],
  [/кэшб|кешб/, {kind:'income', category:'Возвраты', subcategory:'Кэшбэк', title:'кэшбэк'}]
]
function askTarget(text) {
  const hit = askTargets.find(([rule]) => rule.test(text))
  if (hit) return hit[1]
  for (const [kind, groups] of Object.entries(financeCatalog)) {
    for (const [category, children] of Object.entries(groups)) {
      const sub = children.find(name => text.includes(foldAsk(name)))
      if (sub) return {kind, category, subcategory: sub, title: sub.toLowerCase()}
      if (text.includes(foldAsk(category))) return {kind, category, title: category.toLowerCase()}
    }
  }
  return null
}
function askPeriod(text, today) {
  if (/сегодня/.test(text)) return {start: today, end: today, label: 'сегодня'}
  if (/вчера/.test(text)) {
    const day = shift(today, -1)
    return {start: day, end: day, label: 'вчера'}
  }
  if (/прошл[а-я]*\s+недел/.test(text)) {
    const start = monday(shift(today, -7))
    return {start, end: shift(start, 6), label: 'прошлую неделю'}
  }
  if (/недел/.test(text)) {
    const bounds = financeBounds('week', today, today)
    return {start: bounds.start, end: bounds.end, label: 'эту неделю'}
  }
  if (/прошл[а-я]*\s+месяц/.test(text)) {
    const prev = financeBounds('month', today, today)
    return {start: prev.prevStart, end: prev.prevEnd, label: 'прошлый месяц'}
  }
  const named = askMonths.find(([name]) => new RegExp(name).test(text))
  if (named) {
    const year = Number((text.match(/20\d\d/) || [today.slice(0, 4)])[0])
    const start = `${year}-${String(named[1]).padStart(2, '0')}-01`
    const bounds = financeBounds('month', start, today)
    return {start: bounds.start, end: bounds.end, label: `${named[2]} ${year}`}
  }
  if (/месяц/.test(text)) {
    const bounds = financeBounds('month', today, today)
    return {start: bounds.start, end: bounds.end, label: 'этот месяц'}
  }
  if (/прошл[а-я]*\s+год/.test(text)) {
    const year = Number(today.slice(0, 4)) - 1
    return {start: `${year}-01-01`, end: `${year}-12-31`, label: `${year} год`}
  }
  const year = text.match(/20\d\d/)
  if (year) return {start: `${year[0]}-01-01`, end: `${year[0]}-12-31` > today ? today : `${year[0]}-12-31`, label: `${year[0]} год`}
  if (/все время|всё время|за все|за всё/.test(text)) return {start: '1900-01-01', end: today, label: 'всё время'}
  const bounds = financeBounds('year', today, today)
  return {start: bounds.start, end: bounds.end, label: `${today.slice(0, 4)} год`}
}
export function financeQuestion(text, days, today) {
  const hay = foldAsk(text)
  if (/(потратил|заплатил|купил|отдал)\s+\d/.test(hay) && !/(сколько|какой|какая|какие|итого)/.test(hay)) return null
  const target = askTarget(hay)
  if (!/(сколько|какой|какая|какие|итого|сумм)/.test(hay)) return null
  if (!target && !/(потрат|ушло|ушел|расход|трат|заработ|доход|стоим|обошл|заплат|получ)/.test(hay)) return null
  const kind = target?.kind || (/доход|заработ|получ|зарплат/.test(hay) && !/(потрат|расход|ушло)/.test(hay) ? 'income' : 'expense')
  const period = askPeriod(hay, today)
  const rows = financeRows(ledger(days), period.start, period.end).filter(row => row.inBudget && row.kind === kind)
  const picked = rows.filter(row => {
    if (!target) return true
    if (target.car) return row.category === 'Транспорт' && ['Авто', 'Топливо'].includes(row.subcategory)
    if (target.subcategory) return row.category === target.category && row.subcategory === target.subcategory
    return row.category === target.category
  })
  const sum = picked.reduce((total, row) => total + row.amount, 0)
  const title = target?.title || (kind === 'income' ? 'доходы' : 'расходы')
  if (!picked.length) return `За ${period.label} записей про ${title} нет.`
  const parts = target?.car || (target?.category && !target.subcategory)
    ? financeGroups(picked, 'subcategory', kind).map(item => `${item.name}: ${rubAsk(item.amount)}`).join(' · ')
    : ''
  return [`За ${period.label} ${kind === 'income' ? 'по статье' : 'на'} ${title}: ${rubAsk(sum)}.`,
    parts, `Записей: ${picked.length}.`].filter(Boolean).join('\n')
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
    expense: sum(expenses), hours: sum(d => workHours(d) * 100) / 100,
    neo:sum(d=>smokes(d,'neo')), cigarettes: sum(d => smokes(d,'cigarette')), drinks: sum(d => d.drinks.length)
  }
}
