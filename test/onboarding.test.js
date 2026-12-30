import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {handler} from '../api.js'
import {createBot, startGuide} from '../bot.js'
import {createCoach} from '../ai.js'
import {openStore} from '../store.js'
import {blankDay, localDate, localTime, localWeekday} from '../shared.js'

const config = {BOT_TOKEN:'test', TELEGRAM_USER_ID:'123', WEBAPP_URL:'https://tracker.example/', OPENROUTER_API_KEY:'test', AI_DAILY_LIMIT:'2'}

function signed(id) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)), user:JSON.stringify({id})})
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const data = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash', createHmac('sha256',secret).update(data).digest('hex'))
  return params.toString()
}

test('Часовой пояс меняет дату и время относительно одного момента', () => {
  const instant = new Date('2026-06-15T21:30:00Z')
  assert.equal(localDate(instant, 'Europe/Samara'), '2026-06-16')
  assert.equal(localTime(instant, 'Europe/Samara'), '01:30')
  assert.equal(localDate(instant, 'America/New_York'), '2026-06-15')
  assert.equal(localTime(instant, 'America/New_York'), '17:30')
  assert.equal(localWeekday(instant, 'Pacific/Kiritimati'), 2)
})

test('/start сохраняет Telegram ID и присылает инструкцию', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const bot = createBot(store, createCoach(store, config), config)
  const telegram = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    telegram.push([url.split('/').pop(), JSON.parse(options.body)])
    return Response.json({result: true})
  })
  await bot.handle({message:{text:'/start', chat:{id:456, type:'private'}, from:{id:456}}})
  const text = telegram.at(-1)[1].text
  assert.equal(store.forUser('456').userId, '456')
  assert.match(text, /дневник/i)
  assert.match(text, /голос/i)
  assert.match(text, /финанс/i)
  assert.match(text, /цел/i)
  assert.match(text, /AI/)
  assert.match(text, /только ты/)
  assert.equal(text, startGuide)
  assert.equal(telegram.at(-1)[1].reply_markup.inline_keyboard[0][0].web_app.url, config.WEBAPP_URL)
})

test('Первое открытие Mini App просит пояс, даты идут в поясе человека', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const date = localDate()
  store.save({type:'day', date, version:0, value:{...blankDay(), notes:'дневник владельца'}})
  const app = {store, coach:{}, config, demo:false, bot:{exportFile:async()=>{}}}
  const server = createServer(handler(app))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}/api/`
  async function post(path, init, body={}, expected=200) {
    const res = await fetch(url+path, {method:'POST', headers:{'Content-Type':'application/json; charset=utf-8', 'x-telegram-init':init}, body:JSON.stringify(body)})
    assert.equal(res.status, expected)
    return res.json()
  }
  const first = await post('state', signed(456), {date})
  assert.equal(first.needsTimezone, true)
  await post('timezone', signed(456), {timezone:'Not/AZone'}, 400)
  const chosen = await post('timezone', signed(456), {timezone:'Pacific/Honolulu', date: first.today})
  assert.equal(chosen.needsTimezone, false)
  assert.equal(chosen.zone, 'Pacific/Honolulu')
  assert.equal(chosen.today, localDate(new Date(), 'Pacific/Honolulu'))
  assert.equal(chosen.date, chosen.today)
  assert.equal(chosen.time, localTime(new Date(), 'Pacific/Honolulu'))
  const changed = await post('save', signed(456), {date: chosen.today, type:'settings', version:0, value: store.forUser('456').get('settings').value, timezone:'Asia/Tokyo'})
  assert.equal(changed.zone, 'Asia/Tokyo')
  assert.equal(changed.today, localDate(new Date(), 'Asia/Tokyo'))
  assert.equal(changed.date, changed.today)
  const owner = await post('state', signed(123), {date})
  assert.equal(owner.needsTimezone, false)
  assert.equal(owner.zone, process.env.TZ || 'Europe/Samara')
  assert.equal(owner.day.value.notes, 'дневник владельца')
})

test('Дневной лимит AI считается отдельно для каждого человека', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const owner = createCoach(store, config)
  const guestStore = store.forUser('456')
  const guest = createCoach(guestStore, config)
  t.mock.method(globalThis, 'fetch', async () => Response.json({choices:[{message:{content:'ответ коуча'}}]}))
  const date = localDate()
  assert.equal(await owner.ask(date, 'как день?'), 'ответ коуча')
  assert.equal(await owner.ask(date, 'ещё вопрос'), 'ответ коуча')
  assert.equal(await owner.ask(date, 'третий'), 'ответ коуча')
  assert.equal(await guest.ask(date, 'вопрос гостя'), 'ответ коуча')
  assert.equal(await guest.ask(date, 'ещё вопрос гостя'), 'ответ коуча')
  await assert.rejects(() => guest.ask(date, 'третий вопрос гостя'), /лимит запросов/)
  store.setTimezone('Pacific/Honolulu')
  assert.equal(store.today(), localDate(new Date(), 'Pacific/Honolulu'))
})

test('Напоминание смотрит на пояс владельца, а не на общий TZ процесса', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  store.setTimezone('Pacific/Honolulu')
  const bot = createBot(store, createCoach(store, config), config)
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/sendMessage')) sent.push(JSON.parse(options.body))
    return Response.json({result:true})
  })
  const honoluluMorning = new Date('2026-06-16T07:30:00Z')
  assert.equal(localTime(honoluluMorning, 'Pacific/Honolulu'), '21:30')
  await bot.remind(honoluluMorning)
  await bot.remind(honoluluMorning)
  assert.equal(sent.filter(item => item.text?.includes('Заполни день')).length, 1)
  assert.equal(sent[0].chat_id, 123)
})
