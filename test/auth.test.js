import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {handler} from '../api.js'
import {openStore} from '../store.js'
import {blankDay, localDate} from '../shared.js'

const date = localDate()
const config = {BOT_TOKEN:'test', TELEGRAM_USER_ID:'123', WEBAPP_URL:'https://tracker.example/'}

function signed(id, age=0) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)-age), user:JSON.stringify({id})})
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const data = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash', createHmac('sha256',secret).update(data).digest('hex'))
  return params.toString()
}

async function setup(t) {
  const store = openStore(':memory:', '123')
  t.after(()=>store.close())
  store.save({type:'day', date, version:0, value:{...blankDay(), notes:'дневник владельца'}})
  const app = {store, coach:{}, config, demo:false, bot:{exportFile:async()=>{}}}
  const server = createServer(handler(app))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url = `http://127.0.0.1:${server.address().port}/api/`
  async function post(path, init, body={}, expected=200) {
    const res = await fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json; charset=utf-8', ...(init?{'x-telegram-init':init}:{})}, body:JSON.stringify(body)})
    assert.equal(res.status, expected)
    return res.json()
  }
  return {store, post}
}

test('Mini App пускает любую верную подпись и открывает только дневник этого ID', async t => {
  const {store, post} = await setup(t)
  const owner = await post('state', signed(123), {date})
  assert.equal(owner.day.value.notes, 'дневник владельца')
  const guest = await post('state', signed(456), {date, user_id:'123', userId:'123'})
  assert.equal(guest.day.version, 0)
  assert.equal(guest.day.value.notes, '')
  assert.equal(store.forUser('456').userId, '456')
  await post('save', signed(456), {date, type:'day', version:0, value:{...blankDay(), notes:'чужая запись'}, user_id:'123'})
  assert.equal(store.get('day', date).value.notes, 'дневник владельца')
  assert.equal(store.forUser('456').get('day', date).value.notes, 'чужая запись')
  const again = await post('state', signed(123), {date, userId:'456'})
  assert.equal(again.day.value.notes, 'дневник владельца')
})

test('Чужой или поддельный ID без верной подписи отклоняется', async t => {
  const {store, post} = await setup(t)
  await post('state', '', {date, user_id:'123'}, 401)
  await post('state', signed(123, 86401), {date}, 401)
  const tampered = new URLSearchParams(signed(123))
  tampered.set('user', JSON.stringify({id:456}))
  await post('state', tampered.toString(), {date, user_id:'123'}, 401)
  await post('save', signed(456).replace(/hash=[0-9a-f]+/, 'hash='+'ab'.repeat(32)), {date, type:'day', version:0, value:{...blankDay(), notes:'взлом'}, user_id:'123'}, 401)
  assert.equal(store.get('day', date).value.notes, 'дневник владельца')
  assert.equal(store.forUser('456').get('day', date).version, 0)
})

test('Подключение iPhone пишется в хранилище подписанного ID', async t => {
  const {store, post} = await setup(t)
  const owner = await post('iphone/pair', signed(123))
  const guest = await post('iphone/pair', signed(456))
  assert.notEqual(owner.key, guest.key)
  const ownerHash = store.meta('iphoneHash')
  await post('iphone/revoke', signed(456))
  assert.equal(store.meta('iphoneHash'), ownerHash)
  assert.equal(store.forUser('456').meta('iphoneHash'), '')
})
