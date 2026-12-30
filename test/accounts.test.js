import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {handler} from '../api.js'
import {openStore} from '../store.js'
import {defaultAccounts, localDate, normalizeAccounts, ownerAccounts} from '../shared.js'

const date = localDate()
const config = {BOT_TOKEN:'test', TELEGRAM_USER_ID:'123', WEBAPP_URL:'https://tracker.example/'}

function signed(id) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)), user:JSON.stringify({id})})
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const data = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash', createHmac('sha256',secret).update(data).digest('hex'))
  return params.toString()
}

test('Новый пользователь получает пустые наличку и карту без чужих счетов', t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const guest = store.forUser('456')
  const accounts = guest.get('accounts').value
  assert.deepEqual(accounts.items.map(item => [item.id, item.name, item.balance]), [
    ['cash', 'Наличка', 0],
    ['card', 'Карта', 0]
  ])
  assert.deepEqual(accounts.wallets, [])
  assert.equal(accounts.items.some(item => item.id === 'savings'), false)
  assert.equal(guest.get('accounts').version, 0)
})

test('Счета владельца остаются с Bybit, Trust и накоплениями', t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const accounts = store.get('accounts').value
  assert.equal(accounts.items.some(item => item.id === 'savings' && item.parent === 'card'), true)
  assert.equal(accounts.wallets.some(wallet => wallet.id === 'bybit'), true)
  assert.equal(accounts.wallets.some(wallet => wallet.id === 'trust'), true)
  const kept = ownerAccounts()
  kept.items = kept.items.map(item => item.id === 'cash' ? {...item, balance: 150000} : item)
  store.save({type:'accounts', date, version:0, value: kept})
  const saved = store.get('accounts').value
  assert.equal(saved.items.find(item => item.id === 'cash').balance, 150000)
  assert.equal(saved.items.find(item => item.id === 'card').name, 'Банковская карта')
  assert.equal(saved.wallets.some(wallet => wallet.id === 'bybit'), true)
})

test('normalizeAccounts не дописывает Bybit и Trust', () => {
  const fresh = normalizeAccounts(defaultAccounts())
  assert.deepEqual(fresh.wallets, [])
  assert.equal(fresh.items.some(item => item.id === 'savings'), false)
  const stripped = normalizeAccounts({items: defaultAccounts().items, wallets: []})
  assert.equal(stripped.wallets.some(wallet => wallet.id === 'bybit' || wallet.id === 'trust'), false)
  const owner = normalizeAccounts(ownerAccounts())
  assert.equal(owner.wallets.some(wallet => wallet.id === 'bybit'), true)
  assert.equal(owner.wallets.some(wallet => wallet.id === 'trust'), true)
})

test('Mini App отдаёт новому человеку только наличку и карту', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const app = {store, coach:{}, config, demo:false, bot:{exportFile:async()=>{}}}
  const server = createServer(handler(app))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}/api/`
  async function post(path, init, body={}) {
    const res = await fetch(url+path, {method:'POST', headers:{'Content-Type':'application/json; charset=utf-8', 'x-telegram-init':init}, body:JSON.stringify(body)})
    assert.equal(res.status, 200)
    return res.json()
  }
  const guest = await post('state', signed(456), {date})
  assert.deepEqual(guest.accounts.value.items.map(item => item.name), ['Наличка', 'Карта'])
  assert.deepEqual(guest.accounts.value.wallets, [])
  const owner = await post('state', signed(123), {date})
  assert.equal(owner.accounts.value.wallets.some(wallet => wallet.id === 'bybit'), true)
  assert.equal(owner.accounts.value.items.some(item => item.id === 'savings'), true)
  const added = {
    ...guest.accounts.value,
    items: [...guest.accounts.value.items, {id:'a-vklad', name:'Вклад', balance:0}],
    wallets: [{id:'w-binance', name:'Binance', coins:[{asset:'USDT', amount:'0'}, {asset:'BTC', amount:'0'}], address:'', addresses:[]}]
  }
  const saved = await post('save', signed(456), {date, type:'accounts', version: guest.accounts.version, value: added})
  assert.equal(saved.accounts.value.items.some(item => item.name === 'Вклад'), true)
  assert.equal(saved.accounts.value.wallets.some(wallet => wallet.name === 'Binance'), true)
  assert.equal(saved.accounts.value.wallets.some(wallet => wallet.id === 'bybit'), false)
  const ownerAgain = await post('state', signed(123), {date})
  assert.equal(ownerAgain.accounts.value.wallets.some(wallet => wallet.id === 'bybit'), true)
  assert.equal(ownerAgain.accounts.value.items.some(item => item.name === 'Вклад'), false)
})
