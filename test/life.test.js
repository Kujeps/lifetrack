import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { authorized, telegramUser } from '../api.js'
import { dayKey, openStore } from '../store.js'
import { localDate, monday, shift, summary, mealsFor, stepMeals, ledger, financeBounds, financeRows, financeTotals, financeTree, financeQuestion, sortFinance, classifyMoney, defaultAccounts, ownerAccounts, accountTotal, accountGroups, parseCrypto, applyCrypto, fromUnits, detectChain, walletAddresses, investValue, normalizeAccounts, paySource, startWork, finishWork, workMinutes, formatWork, blankDay } from '../shared.js'
import { createBot, describe } from '../bot.js'
import { createCoach } from '../ai.js'

const config = {TELEGRAM_USER_ID:'123', BOT_TOKEN:'test', OPENROUTER_API_KEY:'test',WEBAPP_URL:'https://example.org'}
const date = localDate()
const fixture = t => {
  const db = openStore(':memory:', '123')
  t.after(()=>db.close())
  return db
}
function signed(id, age=0) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)-age),user:JSON.stringify({id})})
  const key = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const hash = createHmac('sha256',key).update(`auth_date=${params.get('auth_date')}\nuser=${params.get('user')}`).digest('hex')
  params.set('hash',hash)
  return params.toString()
}
test('Вход по актуальной подписи Telegram, ID берётся из подписанных данных',()=>{
  assert.equal(authorized(signed(123),config),true)
  assert.equal(authorized(signed(456),config),true)
  assert.equal(telegramUser(signed(456),config),'456')
  assert.equal(authorized(signed(123,86401),config),false)
  assert.equal(authorized('',config),false)
  const tampered = new URLSearchParams(signed(123))
  tampered.set('user', JSON.stringify({id:456}))
  assert.equal(authorized(tampered.toString(),config),false)
  assert.equal(telegramUser(tampered.toString(),config),null)
})
test('Границы дат, ограничение целей и версия при одновременном вводе',t=>{
  const db = fixture(t)
  assert.equal(monday('2026-01-01'),'2025-12-29')
  assert.equal(dayKey.safeParse(shift(date,1)).success,false)
  assert.equal(dayKey.safeParse('2025-02-29').success,false)
  const goal = {text:'Прогулка',done:false}
  db.save({type:'goals',date,value:[goal],version:0})
  assert.deepEqual(db.get('goals',monday(date)).value,[goal])
  assert.deepEqual(db.get('goals',shift(monday(date),-1)).value,[])
  assert.throws(()=>db.save({type:'goals',date,value:[],version:0}),/изменились/)
  assert.throws(()=>db.save({type:'goals',date,value:Array(6).fill(goal),version:1}))
  db.save({type:'monthGoals',date,value:[{text:'Спортзал',done:false}],version:0})
  db.save({type:'yearGoals',date,value:[{text:'Подушка безопасности',done:false}],version:0})
  assert.equal(db.get('monthGoals',date).value[0].text,'Спортзал')
  assert.equal(db.get('yearGoals',date).value[0].text,'Подушка безопасности')
  assert.equal(db.snapshot(date).monthGoals.value[0].text,'Спортзал')
  assert.equal(db.get('monthGoals',shift(date,-40)).value.length,0)
})
test('Финансы: журнал, категории, период и сортировка движений',()=>{
  const days = {
    '2026-12-02': {money:[{kind:'expense',amount:45000,text:'продукты'},{kind:'income',amount:100000,text:'работа'}], drinks:[]},
    '2026-12-10': {money:[{kind:'expense',amount:20000,text:''}], drinks:[{text:'пиво',cost:18000,addExpense:true},{text:'вино',cost:9000,addExpense:false}]}
  }
  const rows = ledger(days)
  assert.equal(rows.length,5)
  const month = financeBounds('month','2026-12-10','2026-12-30')
  assert.deepEqual(month,{start:'2026-12-01',end:'2026-12-30',prevStart:'2026-11-01',prevEnd:'2026-11-30'})
  const current = financeRows(rows,month.start,month.end)
  assert.deepEqual(financeTotals(current),{income:100000,expense:83000,balance:17000,count:4})
  assert.deepEqual(financeTree(current).map(g=>[g.name,g.children.map(c=>c.name)]),[['Еда',['Продукты']],['Другое',['Другое']],['Привычки',['Алкоголь']]])
  assert.equal(classifyMoney({kind:'income',amount:1,text:'работа'}).subcategory,'Зарплата')
  assert.deepEqual(classifyMoney({kind:'expense',amount:1,text:'продукты в магните'}),{kind:'expense',amount:1,text:'продукты в магните',category:'Еда',subcategory:'Продукты'})
  assert.equal(classifyMoney({kind:'expense',amount:1,text:'такси'}).subcategory,'Такси')
  assert.equal(classifyMoney({kind:'income',amount:1,text:'зарплата'}).category,'Работа')
  assert.equal(classifyMoney({kind:'income',amount:1,text:'возврат долга'}).subcategory,'Возврат')
  assert.equal(sortFinance(current,'amountDesc')[0].amount,100000)
  assert.equal(sortFinance(current,'dateAsc')[0].date,'2026-12-02')
})
test('Вопросы о тратах считаются локально по категории и периоду',()=>{
  const days = {
    '2026-03-02': {money:[{kind:'expense',amount:300000,text:'заправка'},{kind:'expense',amount:50000,text:'парковка'},{kind:'expense',amount:80000,text:'такси'}], drinks:[]},
    '2026-12-10': {money:[{kind:'expense',amount:45000,text:'продукты'},{kind:'expense',amount:120000,text:'бензин'}], drinks:[]},
    '2025-12-10': {money:[{kind:'expense',amount:99900,text:'продукты'}], drinks:[]}
  }
  assert.match(financeQuestion('сколько я потратил на машину за год', days, '2026-12-30'), /на машину: 4\s?700 ₽/)
  assert.match(financeQuestion('сколько я потратил на бензин за год', days, '2026-12-30'), /на бензин: 4\s?200 ₽/)
  assert.match(financeQuestion('сколько я потратил на продукты за год', days, '2026-12-30'), /на продукты: 450 ₽/)
  assert.match(financeQuestion('сколько ушло на еду в декабре', days, '2026-12-30'), /декабрь 2026/)
  assert.equal(financeQuestion('потратил 3000 на бензин', days, '2026-12-30'), null)
  assert.match(financeQuestion('сколько потратил на продукты за прошлый год', days, '2026-12-30'), /999 ₽/)
})
test('Счета: общий баланс, карта с накоплениями и сохранение',t=>{
  const db = fixture(t)
  const start = ownerAccounts()
  assert.equal(accountTotal(start),0)
  assert.deepEqual(accountGroups(start).map(group=>[group.name,group.children.map(child=>child.name)]),[
    ['Наличка',[]],['Банковская карта',['Накопительный счёт']]
  ])
  const items = start.items.map(item => item.id==='cash'?{...item,balance:1500000}:
    item.id==='card'?{...item,balance:13500000}:item.id==='savings'?{...item,balance:40000000}:item)
  db.save({type:'accounts',date,value:{items, wallets:start.wallets},version:0})
  const saved = db.snapshot(date).accounts
  assert.equal(saved.version,1)
  assert.equal(accountTotal(saved.value),55000000)
  assert.equal(accountGroups(saved.value).find(group=>group.id==='card').total,53500000)
  assert.equal(saved.value.wallets.some(wallet=>wallet.id==='bybit'), true)
})
test('Работа считается по кнопкам начал и закончил',()=>{
  let day = startWork(blankDay(),'10:05')
  assert.equal(day.work[0].start,'10:05')
  assert.equal(workMinutes(day,'10:50'),45)
  day = finishWork(day,'10:50')
  assert.equal(day.hours,0.75)
  assert.equal(formatWork(workMinutes(day)),'45 мин')
  day = finishWork(startWork(day,'14:00'),'15:10')
  assert.equal(workMinutes(day),115)
  assert.equal(formatWork(115),'1 ч 55 мин')
  assert.equal(workMinutes({hours:2,work:[]}),120)
})
test('Названный счёт списывается с расхода и возвращается при удалении',t=>{
  const db = fixture(t)
  const start = defaultAccounts()
  db.save({type:'accounts',date,value:{items:start.items.map(item=>item.id==='cash'?{...item,balance:100000}:item.id==='card'?{...item,balance:500000}:item), wallets:[]},version:0})
  assert.equal(paySource('купил стики за 220 рублей наличкой'),'cash')
  assert.equal(paySource('продукты 450 картой'),'card')
  assert.equal(paySource('продукты 450'),null)
  db.applyEntries(date,[{kind:'expense',amount:22000,text:'стики',account:'cash'}])
  assert.equal(db.get('accounts').value.items.find(item=>item.id==='cash').balance,78000)
  assert.equal(db.get('day',date).value.money[0].account,'cash')
  db.applyEntries(date,[{kind:'expense',amount:45000,text:'продукты'}])
  assert.equal(db.get('accounts').value.items.find(item=>item.id==='cash').balance,78000)
  const day = db.get('day',date)
  db.save({type:'day',date,value:{...day.value,money:day.value.money.filter(item=>item.account!=='cash')},version:day.version})
  assert.equal(db.get('accounts').value.items.find(item=>item.id==='cash').balance,100000)
  db.applyEntries(date,[{kind:'income',amount:30000,text:'возврат',account:'card'}])
  assert.equal(db.get('accounts').value.items.find(item=>item.id==='card').balance,530000)
})
test('Крипта: фразы бота, перевод, покупка и точность монет',t=>{
  const db = fixture(t)
  assert.deepEqual(parseCrypto('получил оплату 300 долларов на байбит').map(row=>row.kind),['crypto_income'])
  assert.equal(parseCrypto('перевел 300 долларов с байбита на траствалет кошелёк копилка')[0].to,'копилка')
  assert.deepEqual(parseCrypto('купил биткоина на 100$ на байбите и перевел их на траствалет кошелек копилка').map(row=>row.kind),['crypto_trade','crypto_transfer'])
  assert.equal(parseCrypto('купил эфира на 50$ на байбите')[0].asset,'ETH')
  assert.equal(parseCrypto('купил 0.01 биткоина на байбите')[0].amount,'0.01')
  assert.equal(parseCrypto('конвертировал 100 usdt в биткоин на байбите получил 0.00205')[0].amount,'0.00205')
  assert.equal(fromUnits(1234567n,'USDT'),'1.234567')
  let accounts = ownerAccounts()
  accounts.rates = {USD:80, USDT:80, BTC:4000000, ETH:0, BNB:0, TRX:0, updated:'2026-12-30'}
  accounts = applyCrypto(accounts, {kind:'crypto_income', asset:'USDT', amount:'300.123456', wallet:'bybit'}).accounts
  assert.equal(accounts.wallets.find(wallet=>wallet.id==='bybit').coins[0].amount,'300.123456')
  accounts = applyCrypto(accounts, {kind:'crypto_transfer', asset:'USDT', amount:'300.123456', from:'bybit', to:'копилка'}).accounts
  assert.equal(accounts.wallets.find(wallet=>wallet.name==='Копилка' || wallet.name==='копилка').coins[0].amount,'300.123456')
  db.save({type:'accounts',date,value:accounts,version:0})
  db.resolve(db.draft(date, parseCrypto('получил оплату 10 usdt на байбит')[0]), true)
  assert.equal(db.get('accounts').value.wallets.find(wallet=>wallet.id==='bybit').coins.find(coin=>coin.asset==='USDT').amount,'10')
  assert.equal(db.get('day',date).value.money[0].amount,80000)
  assert.equal(detectChain('BC1QXY2KGDYGJRSQTZQ2N0YRF2493P83KKFJHX0WLH'),'btc')
  assert.equal(parseCrypto('BC1QXY2KGDYGJRSQTZQ2N0YRF2493P83KKFJHX0WLH')[0].wallet,'биткоин')
  accounts = applyCrypto(accounts, {kind:'crypto_address', wallet:'копилка', address:'0xd48ce6ca69c1cc3430b0c863d94a6b5ef6ca1285'}).accounts
  accounts = applyCrypto(accounts, {kind:'crypto_address', wallet:'копилка', address:'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'}).accounts
  assert.deepEqual(walletAddresses(accounts.wallets.find(wallet=>wallet.name==='Копилка' || wallet.name==='копилка')), ['0xd48ce6ca69c1cc3430b0c863d94a6b5ef6ca1285','bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'])
  accounts.rates = {USD:80, USDT:80, BTC:4000000, ETH:200000, BNB:0, TRX:0, updated:'2026-12-30'}
  accounts = applyCrypto(accounts, {kind:'crypto_income', asset:'USDT', amount:'200', wallet:'bybit'}).accounts
  accounts.rates.BYBIT_BTC = 50000
  accounts = applyCrypto(accounts, {kind:'crypto_trade', asset:'BTC', spend:'100', wallet:'bybit'}).accounts
  const bought = accounts.wallets.find(wallet=>wallet.id==='bybit').coins.find(coin=>coin.asset==='BTC').amount
  assert.equal(bought,'0.002')
  assert.equal(investValue(accounts,'bybit').cost,800000)
  accounts.rates = {...accounts.rates, BTC:5000000}
  assert.equal(investValue(normalizeAccounts(accounts),'bybit').pnl,200000)
  accounts = applyCrypto(accounts, {kind:'crypto_transfer', asset:'BTC', amount:'0.002', from:'bybit', to:'копилка'}).accounts
  assert.equal(investValue(accounts,'bybit').cost,0)
  assert.equal(investValue(accounts, accounts.wallets.find(wallet=>wallet.name==='Копилка' || wallet.name==='копилка').id).cost,800000)
  accounts = applyCrypto(accounts, {kind:'crypto_income', asset:'USDT', amount:'100', wallet:'bybit'}).accounts
  accounts = applyCrypto(accounts, {kind:'crypto_trade', asset:'BTC', spend:'100', amount:'0.0019', wallet:'bybit'}).accounts
  assert.equal(accounts.wallets.find(wallet=>wallet.id==='bybit').coins.find(coin=>coin.asset==='BTC').amount,'0.0019')
})
test('Криптосчета сверяются сами, пока интервал не вышел сеть не нужна',async t=>{
  const db = fixture(t)
  const accounts = ownerAccounts()
  accounts.rates = {USD:80, USDT:80, BTC:4000000, ETH:0, BNB:0, TRX:0, BYBIT_BTC:0, BYBIT_ETH:0, BYBIT_BNB:0, BYBIT_TRX:0, updated:new Date().toISOString()}
  db.save({type:'accounts',date,value:accounts,version:0})
  db.setMeta('cryptoSync', Date.now())
  const before = db.snapshot(date)
  const after = await db.refreshMarket()
  assert.equal(after.version, before.accounts.version)
  assert.equal(before.cryptoSynced > 0, true)
})
test('Старые денежные записи получают категорию при чтении',t=>{
  const db = fixture(t)
  db.save({type:'day',date,value:{...db.get('day',date).value,money:[{kind:'expense',amount:32000,text:'такси'}]},version:0})
  const stored = db.get('day',date).value.money[0]
  assert.equal(stored.category,'Транспорт')
  assert.equal(stored.subcategory,'Такси')
  assert.equal(db.snapshot(date).days[date].money[0].category,'Транспорт')
})
test('Питание: старые записи, отдельный ужин, быстрый счётчик, статистика и CSV',t=>{
  const db = fixture(t)
  const write = changes=>{
    const {value,version} = db.get('day',date)
    db.save({type:'day',date,value:{...value,...changes},version})
    return db.snapshot(date).day.value
  }
  const old = write({meals:1,foodNote:'Без сахара'})
  assert.deepEqual(mealsFor(old),{breakfast:'',lunch:null,dinner:null})
  const dinner = write({mealDetails:{breakfast:null,lunch:null,dinner:'Рыба'}})
  assert.equal(dinner.meals,1)
  assert.equal(stepMeals(dinner,0),null)
  const two = write(stepMeals(dinner,2))
  assert.equal(two.meals,2)
  assert.deepEqual(stepMeals(two,1).mealDetails,dinner.mealDetails)
  const full = write({mealDetails:{...two.mealDetails,breakfast:'Каша',lunch:'Суп'}})
  assert.equal(full.meals,3)
  assert.equal(summary(db.snapshot(date).days,[date]).food,100)
  assert.match(db.csv(),/Без сахара.*"Каша";"Суп";"Рыба"/)
  assert.throws(()=>write({mealDetails:{...full.mealDetails,lunch:'а'.repeat(501)}}))
})
test('Зарядка и основная тренировка: независимые отметки, заметки и статистика',t=>{
  const db = fixture(t)
  const yesterday = shift(date,-1)
  const {warmup,warmupNote,...oldDay} = db.get('day',yesterday).value
  db.save({type:'day',date:yesterday,version:0,value:{...oldDay,workout:true,workoutNote:'Бег'}})
  assert.equal(db.get('day',yesterday).value.warmup,null)
  const entry = {kind:'warmup',text:'Растяжка 10 минут'}
  assert.equal(describe(entry),'Зарядка: Растяжка 10 минут')
  db.resolve(db.draft(date,entry),true)
  const today = db.get('day',date).value
  assert.equal(today.warmup,true)
  assert.equal(today.workout,null)
  const stats = ()=>summary(db.records('day',yesterday,date),[yesterday,date])
  // Незавершённый день без отметки теперь исключён из знаменателя.
  assert.equal(stats().warmup,100)
  assert.equal(stats().training,100)
  db.resolve(db.draft(date,{kind:'workout',text:'Плавание'}),true)
  assert.equal(stats().warmup,100)
  assert.equal(stats().training,100)
  assert.match(db.csv(),/"Да";"Плавание".*"Да";"Растяжка 10 минут"/)
  const {value,version} = db.get('day',date)
  db.save({type:'day',date,version,value:{...value,warmup:false}})
  assert.equal(stats().warmup,0)
  assert.equal(db.get('day',date).value.warmupNote,entry.text)
  assert.equal(stats().training,100)
})
test('Голосовые записи: отмена, однократное подтверждение, суммы и экспорт',t=>{
  const db = fixture(t)
  const income = {kind:'income',amount:300000,text:'работа'}
  db.resolve(db.draft(date,income),false)
  assert.equal(db.get('day',date).version,0)
  for(const value of [income,{kind:'expense',amount:45000,text:'продукты'},{kind:'smoke',amount:5,time:'10:10'},
    {kind:'drink',amount:2,text:'пиво, бутылки',time:'21:00'},{kind:'note',text:'=Строка "один"'},
    {kind:'workout',text:'бег'},{kind:'goal',text:'зарядка'}]) {
    const id = db.draft(date,value)
    db.resolve(id,true)
    assert.throws(()=>db.resolve(id,true))
  }
  const {days,goals} = db.snapshot(date)
  assert.equal(goals.value[0].text,'зарядка')
  assert.deepEqual(summary(days,[shift(date,-1),date]),{count:1, sleep:null, food:null,warmup:null,training:100,income:300000,expense:45000,hours:0,neo:0,cigarettes:5,drinks:1})
  assert.match(db.csv(),/3000.*450.*продукты.*10:10 5.*21:00 2 пиво.*'=Строка ""один""/)
})

test('OpenRouter: если основная модель молчит, отвечает резервная',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  const seen = []
  t.mock.method(globalThis,'fetch',async (_url,options)=>{
    const body = JSON.parse(options.body)
    seen.push(body.models || [body.model])
    assert.ok(!body.models || body.models.length <= 3)
    if(body.model==='google/gemini-3.5-flash-lite') return new Response(JSON.stringify({error:{message:"'models' array must have 3 items or fewer."}}),{status:400})
    return Response.json({choices:[{message:{content:'{"entries":[{"kind":"expense","amount":3000,"text":"заправка"}]}'}}]})
  })
  const entries = await coach.parseEntries('заправился на 3000 рублей','12:00')
  assert.equal(entries[0].amount,300000)
  assert.equal(entries[0].subcategory,'Топливо')
  assert.deepEqual(seen[0],['google/gemini-3.5-flash-lite','google/gemini-3.5-flash','google/gemini-3.8-flash'])
  assert.equal(seen[1][0],'google/gemini-3.5-flash')
})
test('Завтрак без kind всё равно пишется в питание',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"text":"100г овсяных хлопьев на молоке с 1 столовой ложкой сахара и 1 яйцо, чай"}]}'}}]}))
  const phrase = 'позавтракал сварил 100г овсяных хлопьев на молоке с 1 столовой ложкой сахара и 1 яйцо сьел и чай попил'
  const entries = await coach.parseEntries(phrase,'09:00')
  assert.equal(entries.length,1)
  assert.equal(entries[0].kind,'breakfast')
  assert.match(entries[0].text,/овсян/)
  db.applyEntries(date,entries)
  assert.match(db.get('day',date).value.mealDetails.breakfast,/овсян/)
})
test('Покупка стиков пишется расходом, без выдуманного курения',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"kind":"smoke","product":"neo"},{"kind":"expense","amount":220,"text":"стики для гло кент"}]}'}}]}))
  const phrase = 'купил стики для гло кент за 220 рублей наличкой'
  const entries = await coach.parseEntries(phrase,'10:20')
  assert.equal(entries.length,1)
  assert.equal(entries[0].kind,'expense')
  assert.equal(entries[0].amount,22000)
  assert.equal(entries[0].category,'Привычки')
  assert.equal(entries[0].subcategory,'NEO')
  assert.equal(entries[0].account,'cash')
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"question":"Сколько стиков?"}'}}]}))
  const fallback = await coach.parseEntries(phrase,'10:20')
  assert.equal(fallback[0].kind,'expense')
  assert.equal(fallback[0].amount,22000)
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"kind":"smoke","product":"neo","amount":2}]}'}}]}))
  const smoked = await coach.parseEntries('выкурил два стика','10:20')
  assert.equal(smoked[0].kind,'smoke')
  assert.equal(smoked[0].amount,2)
})
test('Покурил стик пишется даже если модель не указала kind',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"amount":1,"product":"neo","time":"10:34"}]}'}}]}))
  const entries = await coach.parseEntries('покурил 1 стик','10:34')
  assert.equal(entries.length,1)
  assert.equal(entries[0].kind,'smoke')
  assert.equal(entries[0].amount,1)
  assert.equal(entries[0].product,'neo')
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"question":"Сколько стиков?"}'}}]}))
  const fallback = await coach.parseEntries('покурил один стик','10:34')
  assert.equal(fallback[0].kind,'smoke')
  assert.equal(fallback[0].amount,1)
  assert.equal(fallback[0].product,'neo')
})
test('Молоко и вода не пишутся алкоголем',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"kind":"drink","amount":300,"text":"молоко теплое, мл","time":"22:59"}]}'}}]}))
  const milk = await coach.parseEntries('выпил 300мл тёплого молока перед сном','22:59')
  assert.equal(milk.length,1)
  assert.equal(milk[0].kind,'snacks')
  assert.match(milk[0].text,/молок/)
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"kind":"drink","amount":250,"text":"вода, мл","time":"10:00"}]}'}}]}))
  const water = await coach.parseEntries('выпил 250 мл воды','10:00')
  assert.equal(water[0].kind,'water')
  assert.equal(water[0].amount,250)
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[{"kind":"drink","amount":2,"text":"пиво, бутылки","time":"21:00"}]}'}}]}))
  const beer = await coach.parseEntries('выпил 2 бутылки пива','21:00')
  assert.equal(beer[0].kind,'drink')
  assert.equal(beer[0].amount,2)
})
test('Ложусь спать и проснулся распознаются без модели',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[]}'}}]}))
  assert.equal((await coach.parseEntries('ложусь спать','23:40'))[0].kind,'bedtime')
  assert.equal((await coach.parseEntries('проснулся','07:15'))[0].kind,'wake')
})
test('Начал и закончил работу распознаются без модели',async t=>{
  const db = fixture(t)
  const coach = createCoach(db,{OPENROUTER_API_KEY:'test', MODEL:'google/gemini-3.5-flash-lite'})
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"entries":[]}'}}]}))
  assert.equal((await coach.parseEntries('начал работать','10:05'))[0].kind,'work_start')
  assert.equal((await coach.parseEntries('закончил работу','10:50'))[0].kind,'work_end')
  db.applyEntries(date,[{kind:'work_start',time:'10:05'}])
  db.applyEntries(date,[{kind:'work_end',time:'10:50'}])
  assert.equal(db.get('day',date).value.hours,0.75)
})
test('Бот: команды, голосовое → распознавание → подтверждение, AI-контекст и напоминание',async t=>{
  const db = fixture(t)
  const bot = createBot(db,createCoach(db,config),config)
  const telegram = []
  const requests = []
  const replies = ['потратил 450 на продукты','{"kind":"expense","amount":450,"text":"продукты"}','План дня']
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url.startsWith('https://openrouter.ai/')) {
      requests.push(JSON.parse(options.body))
      return Response.json({choices:[{message:{content:replies.shift()}}]})
    }
    if(url.includes('/file/bot')) return new Response('audio')
    telegram.push([url.split('/').pop(),JSON.parse(options.body)])
    return Response.json({result:{file_path:'test.ogg'}})
  })
  const from = {id:123}
  const chat = {id:123,type:'private'}
  const send = fields=>bot.handle({message:{chat,from,...fields}})
  await send({text:'/start',from:{id:456}})
  await send({text:'/start',chat:{...chat,type:'group'}})
  assert.equal(telegram.length,0)
  await bot.handle({message:{text:'/start',chat:{id:456,type:'private'},from:{id:456}}})
  assert.equal(telegram.at(-1)[1].chat_id,456)
  db.forUser('456').applyEntries(date,[{kind:'note',text:'чужая заметка'}])
  assert.equal(db.get('day',date).version,0)
  assert.equal(db.forUser('456').get('day',date).value.notes,'чужая заметка')
  await send({text:'/start'})
  assert.equal(telegram.at(-1)[1].reply_markup.inline_keyboard[0][0].web_app.url,config.WEBAPP_URL)
  await send({text:'/week'})
  assert.match(telegram.at(-1)[1].text,/Цели недели/)
  assert.match(telegram.at(-1)[1].text,/Цели месяца/)
  assert.match(telegram.at(-1)[1].text,/Цели года/)
  db.applyEntries(shift(date,-1),[{kind:'expense',amount:300000,text:'заправка'}])
  await send({text:'сколько я потратил на бензин за год'})
  assert.match(telegram.at(-1)[1].text,/на бензин: 3\s?000 ₽/)
  assert.equal(requests.length,0)
  await send({voice:{duration:4,file_id:'file'},date:Math.floor(Date.now()/1000)})
  const proposal = telegram.at(-1)[1]
  assert.match(proposal.text,/Расход: 450 ₽ продукты Еда \/ Продукты/)
  assert.equal(db.get('day',date).version,0)
  await bot.handle({callback_query:{from,id:'1',message:{chat,text:proposal.text,message_id:100},data:proposal.reply_markup.inline_keyboard[0][0].callback_data}})
  assert.equal(db.get('day',date).value.money[0].amount,45000)
  db.resolve(db.draft(shift(date,-14),{kind:'note',text:'старые данные'}),true)
  await send({text:'/plan'})
  assert.match(requests[2].messages.at(-1).content,/продукты/)
  assert.doesNotMatch(requests[2].messages.at(-1).content,/старые данные/)
  assert.equal(db.history(1)[0].answer,'План дня')
  const now = new Date(`${date}T21:30:00`)
  await bot.remind(now)
  await bot.remind(now)
  const reminders = telegram.filter(([,p])=>p.text?.includes('Заполни день'))
  assert.equal(reminders.length,2)
  assert.deepEqual(reminders.map(([,p])=>p.chat_id).sort(),[123,456])
})
