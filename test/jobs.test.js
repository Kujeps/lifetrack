import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {handler} from '../api.js'
import {createBot} from '../bot.js'
import {createCoach} from '../ai.js'
import {openStore} from '../store.js'
import {blankDay, defaultAccounts, localDate, localTime, localWeekday} from '../shared.js'
import {createQuickInput} from '../iphone/access.js'

const config = {BOT_TOKEN:'test', TELEGRAM_USER_ID:'123', WEBAPP_URL:'https://tracker.example/', OPENROUTER_API_KEY:'test'}
const ownerBtc = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'
const guestBtc = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'

function signed(id) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)), user:JSON.stringify({id})})
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const data = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash', createHmac('sha256',secret).update(data).digest('hex'))
  return params.toString()
}

function ratesResponse(url) {
  const href = String(url)
  if (href.includes('cbr-xml-daily')) return Response.json({Valute:{USD:{Value:80}}})
  if (href.includes('coingecko')) return Response.json({tether:{rub:80}, bitcoin:{rub:8000000}, ethereum:{rub:1}, tron:{rub:1}, binancecoin:{rub:1}})
  if (href.includes('binance.com')) return Response.json([])
  if (href.includes('bybit.com')) return Response.json({result:{list:[]}})
  if (href.includes('mempool.space/api/address/') || href.includes('blockstream.info/api/address/')) {
    const sats = href.includes(ownerBtc) ? 100000000 : href.includes(guestBtc) ? 25000000 : 0
    return Response.json({chain_stats:{funded_txo_sum:sats, spent_txo_sum:0}, mempool_stats:{funded_txo_sum:0, spent_txo_sum:0}})
  }
  return null
}

test('Напоминание и воскресный разбор идут каждому в его поясе и только по его дневнику', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  store.setTimezone('Pacific/Honolulu')
  const guest = store.forUser('456')
  guest.setTimezone('Asia/Tokyo')
  const sundayTokyo = new Date('2026-06-14T13:00:00Z')
  assert.equal(localWeekday(sundayTokyo, 'Asia/Tokyo'), 0)
  assert.equal(localTime(sundayTokyo, 'Asia/Tokyo'), '22:00')
  assert.equal(localTime(sundayTokyo, 'Pacific/Honolulu'), '03:00')
  const tokyoDate = localDate(sundayTokyo, 'Asia/Tokyo')
  const honoluluDate = localDate(sundayTokyo, 'Pacific/Honolulu')
  guest.save({type:'day', date:tokyoDate, version:0, value:{...blankDay(), notes:'дневник гостя'}})
  store.save({type:'day', date:honoluluDate, version:0, value:{...blankDay(), notes:'дневник владельца'}})
  const bot = createBot(store, createCoach(store, config), config)
  const sent = []
  const asks = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('https://openrouter.ai/')) {
      asks.push(JSON.parse(options.body))
      return Response.json({choices:[{message:{content:'итоги гостя'}}]})
    }
    if (String(url).endsWith('/sendMessage')) sent.push(JSON.parse(options.body))
    return Response.json({result:true})
  })
  await bot.remind(sundayTokyo)
  await bot.remind(sundayTokyo)
  assert.equal(sent.filter(item => item.chat_id === 456 && item.text === 'итоги гостя').length, 1)
  assert.equal(sent.some(item => item.chat_id === 123), false)
  assert.match(asks[0].messages.at(-1).content, /дневник гостя/)
  assert.doesNotMatch(asks[0].messages.at(-1).content, /дневник владельца/)
  assert.equal(guest.history(1)[0].answer, 'итоги гостя')
  assert.deepEqual(store.history(1), [])

  const honoluluEvening = new Date('2026-06-16T07:30:00Z')
  assert.equal(localTime(honoluluEvening, 'Pacific/Honolulu'), '21:30')
  assert.notEqual(localTime(honoluluEvening, 'Asia/Tokyo'), '21:30')
  sent.length = 0
  await bot.remind(honoluluEvening)
  assert.equal(sent.filter(item => item.chat_id === 123 && item.text?.includes('Заполни день')).length, 1)
  assert.equal(sent.some(item => item.chat_id === 456), false)

  const tokyoEvening = new Date('2026-06-16T12:30:00Z')
  assert.equal(localTime(tokyoEvening, 'Asia/Tokyo'), '21:30')
  sent.length = 0
  await bot.remind(tokyoEvening)
  assert.equal(sent.filter(item => item.chat_id === 456 && item.text?.includes('Заполни день')).length, 1)
  assert.equal(sent.some(item => item.chat_id === 123 && item.text?.includes('Заполни день')), false)
})

test('Сверка крипты обновляет кошельки каждого человека отдельно', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const ownerAccounts = store.get('accounts').value
  ownerAccounts.wallets = ownerAccounts.wallets.map(wallet => wallet.id === 'bybit' ? {...wallet, address: ownerBtc, addresses:[ownerBtc]} : wallet)
  store.save({type:'accounts', date: localDate(), version:0, value: ownerAccounts})
  const guest = store.forUser('456')
  const guestAccounts = defaultAccounts()
  guestAccounts.wallets = [{id:'w-btc', name:'Bitcoin', coins:[{asset:'USDT', amount:'0'}, {asset:'BTC', amount:'0'}], address: guestBtc, addresses:[guestBtc]}]
  guest.save({type:'accounts', date: localDate(), version:0, value: guestAccounts})
  t.mock.method(globalThis, 'fetch', async url => ratesResponse(url) || Response.json({result:true}))
  const bot = createBot(store, createCoach(store, config), config)
  await bot.syncCrypto()
  assert.equal(store.get('accounts').value.wallets.find(wallet => wallet.id === 'bybit').coins.find(coin => coin.asset === 'BTC').amount, '1')
  assert.equal(guest.get('accounts').value.wallets.find(wallet => wallet.id === 'w-btc').coins.find(coin => coin.asset === 'BTC').amount, '0.25')
  assert.equal(store.get('accounts').value.wallets.some(wallet => wallet.id === 'w-btc'), false)
  assert.equal(guest.get('accounts').value.wallets.some(wallet => wallet.id === 'bybit'), false)
})

test('Ключ iPhone пишет и читает только дневник своего владельца', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const date = localDate()
  store.save({type:'day', date, version:0, value:{...blankDay(), money:[{kind:'expense', amount:300000, text:'заправка владельца'}]}})
  const guest = store.forUser('456')
  guest.setTimezone('Asia/Tokyo')
  guest.save({type:'day', date: guest.today(), version:0, value:{...blankDay(), money:[{kind:'expense', amount:45000, text:'продукты гостя'}]}})
  const coach = {parseEntries: async () => [{kind:'water', amount:250}]}
  const app = {store, coach, config, demo:false}
  const server = createServer(handler(app))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}/api/`
  async function post(path, headers, body={}, expected=200) {
    const res = await fetch(url+path, {method:'POST', headers:{...headers, 'Content-Type':'application/json; charset=utf-8'}, body:JSON.stringify(body)})
    assert.equal(res.status, expected)
    return res.json()
  }
  const ownerPair = await post('iphone/pair', {'x-telegram-init': signed(123)})
  const guestPair = await post('iphone/pair', {'x-telegram-init': signed(456)})
  assert.notEqual(ownerPair.key, guestPair.key)
  const ownerPhone = {authorization:`Bearer ${ownerPair.key}`}
  const guestPhone = {authorization:`Bearer ${guestPair.key}`}
  const ownerAsk = await post('iphone/preview', ownerPhone, {text:'сколько я потратил на заправку'})
  assert.match(ownerAsk.message, /3\s?000/)
  assert.doesNotMatch(ownerAsk.message, /продукт/)
  const guestAsk = await post('iphone/preview', guestPhone, {text:'сколько я потратил на продукты'})
  assert.match(guestAsk.message, /450/)
  assert.doesNotMatch(guestAsk.message, /заправк/)
  const guestDraft = await post('iphone/preview', guestPhone, {text:'Вода 250 мл'})
  await post('iphone/confirm', ownerPhone, {id: guestDraft.id}, 409)
  const saved = await post('iphone/confirm', guestPhone, {id: guestDraft.id})
  assert.match(saved.message, /Сохранено: 1/)
  assert.equal(guest.get('day', guest.today()).value.water, 250)
  assert.equal(store.get('day', date).value.water, null)
  const ownerDraft = await post('iphone/preview', ownerPhone, {text:'Вода 250 мл'})
  await post('iphone/confirm', guestPhone, {id: ownerDraft.id}, 409)
  await post('iphone/confirm', ownerPhone, {id: ownerDraft.id})
  assert.equal(store.get('day', date).value.water, 250)
  assert.equal(guest.get('day', guest.today()).value.water, 250)
  await post('iphone/revoke', {'x-telegram-init': signed(456)})
  await post('iphone/preview', guestPhone, {text:'Вода 250 мл'}, 401)
  const stillOwner = await post('iphone/preview', ownerPhone, {text:'Вода 250 мл'})
  assert.match(stillOwner.message, /Вода: 250 мл/)
})

test('Черновик iPhone нельзя подтвердить чужим ключом', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const guest = store.forUser('456')
  const coach = {parseEntries: async () => [{kind:'note', text:'только владелец ключа'}]}
  const quick = createQuickInput({config, store, coach})
  const ownerKey = `Bearer ${quick.pair(store).key}`
  const guestKey = `Bearer ${quick.pair(guest).key}`
  const draft = await quick.preview(ownerKey, {text:'заметка'})
  assert.throws(() => quick.confirm(guestKey, draft), /устарела|обработана/)
  assert.equal(store.get('day', localDate()).version, 0)
  assert.equal(guest.get('day', guest.today()).version, 0)
  quick.confirm(ownerKey, draft)
  assert.equal(store.get('day', localDate()).value.notes, 'только владелец ключа')
  assert.equal(guest.get('day', guest.today()).value.notes, '')
})
