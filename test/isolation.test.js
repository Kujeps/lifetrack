import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {handler} from '../api.js'
import {openStore} from '../store.js'
import {blankDay, localDate, monday, ownerAccounts} from '../shared.js'
import {createQuickInput} from '../iphone/access.js'

const date = localDate()
const owner = '123'
const stranger = '456'
const config = {BOT_TOKEN:'test', TELEGRAM_USER_ID:owner, WEBAPP_URL:'https://tracker.example/'}

function signed(id) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)), user:JSON.stringify({id})})
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const data = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash', createHmac('sha256',secret).update(data).digest('hex'))
  return params.toString()
}

function legacyFile() {
  const dir = mkdtempSync(join(tmpdir(), 'life-ship-'))
  const path = join(dir, 'life.sqlite')
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE records(type TEXT, date TEXT, value TEXT, version INTEGER, PRIMARY KEY(type,date));
    CREATE TABLE chat(id INTEGER PRIMARY KEY, date TEXT, question TEXT, answer TEXT);
    CREATE TABLE drafts(id TEXT PRIMARY KEY, date TEXT, value TEXT, expires INTEGER);
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);`)
  const day = {...blankDay(), notes:'дневник владельца после миграции', money:[{kind:'expense', amount:45000, text:'продукты владельца'}]}
  const accounts = ownerAccounts()
  accounts.items = accounts.items.map(item => item.id === 'cash' ? {...item, balance:150000} : item.id === 'card' ? {...item, balance:250000} : item)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('day', date, JSON.stringify(day), 3)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('accounts', '', JSON.stringify(accounts), 2)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('settings', '', JSON.stringify({enabled:true, time:'21:30', weekly:true}), 1)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('goals', monday(date), JSON.stringify([{text:'Прогулка владельца', done:false}]), 1)
  db.prepare('INSERT INTO chat(date,question,answer) VALUES(?,?,?)').run(date, 'как день владельца?', 'нормально')
  db.prepare('INSERT INTO drafts VALUES(?,?,?,?)').run('owner-draft', date, JSON.stringify({kind:'water', amount:250}), Date.now()+1800000)
  db.prepare('INSERT INTO meta VALUES(?,?)').run('offset', '42')
  db.prepare('INSERT INTO meta VALUES(?,?)').run('iphoneHash', 'abc')
  db.close()
  return path
}

async function serve(t, store) {
  const app = {store, coach:{}, config, demo:false, bot:{exportFile:async()=>{}}}
  const server = createServer(handler(app))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}/api/`
  async function post(path, init, body={}, expected=200) {
    const res = await fetch(url+path, {method:'POST', headers:{'Content-Type':'application/json; charset=utf-8', ...(init ? {'x-telegram-init':init} : {})}, body:JSON.stringify(body)})
    assert.equal(res.status, expected)
    return res.json()
  }
  return {post}
}

test('После миграции старые записи владельца остаются на месте', t => {
  const path = legacyFile()
  const store = openStore(path, owner)
  assert.equal(store.get('day', date).value.notes, 'дневник владельца после миграции')
  assert.equal(store.get('day', date).value.money[0].text, 'продукты владельца')
  assert.equal(store.get('accounts').value.items.find(item => item.id === 'cash').balance, 150000)
  assert.equal(store.get('accounts').value.items.find(item => item.id === 'card').balance, 250000)
  assert.equal(store.get('accounts').value.items.some(item => item.id === 'savings'), true)
  assert.equal(store.get('accounts').value.wallets.some(wallet => wallet.id === 'bybit'), true)
  assert.equal(store.get('accounts').value.wallets.some(wallet => wallet.id === 'trust'), true)
  assert.equal(store.get('goals', date).value[0].text, 'Прогулка владельца')
  assert.equal(store.history(5)[0].answer, 'нормально')
  assert.equal(store.getDraft('owner-draft').amount, 250)
  assert.equal(store.meta('offset'), '42')
  store.close()
  const again = openStore(path, owner)
  t.after(() => again.close())
  assert.equal(again.get('day', date).value.notes, 'дневник владельца после миграции')
  assert.equal(again.get('accounts').value.wallets.some(wallet => wallet.id === 'bybit'), true)
})

test('Чужой Telegram ID не читает и не пишет данные другого человека', async t => {
  const path = legacyFile()
  const store = openStore(path, owner)
  t.after(() => store.close())
  const {post} = await serve(t, store)
  const guest = await post('state', signed(Number(stranger)), {date, user_id:owner, userId:owner})
  assert.equal(guest.day.version, 0)
  assert.equal(guest.day.value.notes, '')
  assert.equal(guest.goals.value.length, 0)
  assert.deepEqual(guest.history, [])
  assert.doesNotMatch(JSON.stringify(guest), /дневник владельца|продукты владельца|Прогулка владельца/)
  await post('save', signed(Number(stranger)), {date, type:'day', version:0, value:{...blankDay(), notes:'чужая запись'}, user_id:owner})
  await post('save', signed(Number(stranger)), {date, type:'goals', version:0, value:[{text:'Чужая цель', done:false}]})
  const ownerState = await post('state', signed(Number(owner)), {date, userId:stranger})
  assert.equal(ownerState.day.value.notes, 'дневник владельца после миграции')
  assert.equal(ownerState.goals.value[0].text, 'Прогулка владельца')
  assert.equal(store.get('day', date).value.notes, 'дневник владельца после миграции')
  assert.equal(store.forUser(stranger).get('day', date).value.notes, 'чужая запись')
  assert.doesNotMatch(store.csv(), /чужая запись|Чужая цель/)
  assert.match(store.forUser(stranger).csv(), /чужая запись/)
  await post('state', signed(Number(owner)).replace(/hash=[0-9a-f]+/, 'hash='+'cd'.repeat(32)), {date, user_id:owner}, 401)
})

test('Новый пользователь не видит счета владельца', async t => {
  const path = legacyFile()
  const store = openStore(path, owner)
  t.after(() => store.close())
  const {post} = await serve(t, store)
  const guest = await post('state', signed(Number(stranger)), {date})
  assert.deepEqual(guest.accounts.value.items.map(item => [item.id, item.name, item.balance]), [
    ['cash', 'Наличка', 0],
    ['card', 'Карта', 0]
  ])
  assert.deepEqual(guest.accounts.value.wallets, [])
  assert.equal(guest.accounts.value.items.some(item => item.id === 'savings'), false)
  const ownerState = await post('state', signed(Number(owner)), {date})
  assert.equal(ownerState.accounts.value.items.find(item => item.id === 'cash').balance, 150000)
  assert.equal(ownerState.accounts.value.items.some(item => item.id === 'savings'), true)
  assert.equal(ownerState.accounts.value.wallets.some(wallet => wallet.id === 'bybit'), true)
  assert.equal(ownerState.accounts.value.wallets.some(wallet => wallet.id === 'trust'), true)
  const added = {
    ...guest.accounts.value,
    items: [...guest.accounts.value.items, {id:'a-vklad', name:'Вклад', balance:0}]
  }
  await post('save', signed(Number(stranger)), {date, type:'accounts', version:guest.accounts.version, value:added})
  const ownerAgain = await post('state', signed(Number(owner)), {date})
  assert.equal(ownerAgain.accounts.value.items.some(item => item.name === 'Вклад'), false)
  assert.equal(ownerAgain.accounts.value.wallets.some(wallet => wallet.id === 'bybit'), true)
})

test('Ключ iPhone привязан к одному человеку', async t => {
  const path = legacyFile()
  const store = openStore(path, owner)
  t.after(() => store.close())
  const guest = store.forUser(stranger)
  const coach = {parseEntries: async text => [{kind:'water', amount: text.includes('гостя') ? 250 : 500}]}
  const quick = createQuickInput({config, store, coach})
  const ownerKey = `Bearer ${quick.pair(store).key}`
  const guestKey = `Bearer ${quick.pair(guest).key}`
  assert.notEqual(ownerKey, guestKey)
  const ownerDraft = await quick.preview(ownerKey, {text:'вода владельца'})
  const guestDraft = await quick.preview(guestKey, {text:'вода гостя'})
  assert.throws(() => quick.confirm(guestKey, ownerDraft), /устарела|обработана/)
  assert.throws(() => quick.confirm(ownerKey, guestDraft), /устарела|обработана/)
  assert.equal(store.get('day', date).value.water, null)
  assert.equal(guest.get('day', guest.today()).value.water, null)
  quick.confirm(ownerKey, ownerDraft)
  quick.confirm(guestKey, guestDraft)
  assert.equal(store.get('day', date).value.water, 500)
  assert.equal(guest.get('day', guest.today()).value.water, 250)
  assert.equal(store.get('day', date).value.notes, 'дневник владельца после миграции')
  const {post} = await serve(t, store)
  const ownerPair = await post('iphone/pair', signed(Number(owner)))
  const guestPair = await post('iphone/pair', signed(Number(stranger)))
  assert.notEqual(ownerPair.key, guestPair.key)
  await post('iphone/revoke', signed(Number(stranger)))
  assert.equal(store.meta('iphoneHash') !== '', true)
  assert.equal(guest.meta('iphoneHash'), '')
})
