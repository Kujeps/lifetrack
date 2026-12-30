import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {handler} from '../api.js'
import {createBot, startGuide, adminGuide} from '../bot.js'
import {createCoach} from '../ai.js'
import {openStore} from '../store.js'
import {blankDay, localDate} from '../shared.js'

const date = localDate()
const config = {BOT_TOKEN:'test', TELEGRAM_USER_ID:'123', WEBAPP_URL:'https://tracker.example/', OPENROUTER_API_KEY:'test', AI_DAILY_LIMIT:'2'}

function signed(id, extra={}) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)), user:JSON.stringify({id, first_name: extra.name || 'Гость', username: extra.username})})
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const data = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash', createHmac('sha256',secret).update(data).digest('hex'))
  return params.toString()
}

async function setupApi(t, bot) {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  store.save({type:'day', date, version:0, value:{...blankDay(), notes:'дневник владельца'}})
  const app = {store, coach:{}, config, demo:false, bot: bot || {exportFile:async()=>{}}}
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
  return {store, post}
}

test('Новый пользователь уведомляет администратора один раз', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const bot = createBot(store, createCoach(store, config), config)
  const telegram = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    telegram.push([url.split('/').pop(), JSON.parse(options.body)])
    return Response.json({result:true})
  })
  await bot.handle({message:{text:'/start', chat:{id:456, type:'private'}, from:{id:456, first_name:'Анна', username:'anna'}}})
  const notice = telegram.find(item => item[1].chat_id === 123)
  const guide = telegram.find(item => item[1].chat_id === 456)
  assert.match(notice[1].text, /Новый пользователь/)
  assert.match(notice[1].text, /Анна/)
  assert.match(notice[1].text, /@anna/)
  assert.match(notice[1].text, /ID: 456/)
  assert.equal(guide[1].text, startGuide)
  telegram.length = 0
  await bot.handle({message:{text:'/start', chat:{id:456, type:'private'}, from:{id:456, first_name:'Анна', username:'anna'}}})
  assert.equal(telegram.some(item => item[1].chat_id === 123), false)
  await bot.handle({message:{text:'/start', chat:{id:123, type:'private'}, from:{id:123, first_name:'Хозяин'}}})
  assert.equal(telegram.at(-1)[1].text, adminGuide)
  assert.equal(telegram.some(item => /Новый пользователь/.test(item[1].text)), false)
})

test('Статистика, лимит и рассылка доступны только администратору', async t => {
  const store = openStore(':memory:', '123')
  t.after(() => store.close())
  const bot = createBot(store, createCoach(store, config), config)
  const telegram = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('https://openrouter.ai/')) return Response.json({choices:[{message:{content:'ответ коуча'}}]})
    telegram.push([String(url).split('/').pop(), JSON.parse(options.body)])
    return Response.json({result:true})
  })
  await bot.handle({message:{text:'/start', chat:{id:456, type:'private'}, from:{id:456, first_name:'Анна'}}})
  await bot.handle({message:{text:'/stats', chat:{id:456, type:'private'}, from:{id:456}}})
  assert.match(telegram.at(-1)[1].text, /только для администратора/)
  await bot.handle({message:{text:'/limit 5', chat:{id:456, type:'private'}, from:{id:456}}})
  assert.match(telegram.at(-1)[1].text, /только для администратора/)
  await bot.handle({message:{text:'/broadcast Привет', chat:{id:456, type:'private'}, from:{id:456}}})
  assert.match(telegram.at(-1)[1].text, /только для администратора/)
  await bot.handle({message:{text:'/stats', chat:{id:123, type:'private'}, from:{id:123}}})
  assert.match(telegram.at(-1)[1].text, /Пользователи: 2/)
  assert.match(telegram.at(-1)[1].text, /Анна/)
  await bot.handle({message:{text:'/limit 5', chat:{id:123, type:'private'}, from:{id:123}}})
  assert.equal(store.guestAiLimit(), 5)
  await bot.handle({message:{text:'/limit 456 1', chat:{id:123, type:'private'}, from:{id:123}}})
  const guest = createCoach(store.forUser('456'), config)
  assert.equal(await guest.ask(date, 'вопрос'), 'ответ коуча')
  await assert.rejects(() => guest.ask(date, 'ещё'), /лимит запросов/)
  await bot.handle({message:{text:'/broadcast Всем привет', chat:{id:123, type:'private'}, from:{id:123}}})
  const preview = telegram.at(-1)[1]
  assert.match(preview.text, /Всем привет/)
  await bot.handle({callback_query:{from:{id:123}, id:'b1', message:{chat:{id:123, type:'private'}, text:preview.text, message_id:10}, data:'bcast:yes'}})
  assert.equal(telegram.some(item => item[0] === 'sendMessage' && item[1].chat_id === 456 && item[1].text === 'Всем привет'), true)
  assert.equal(telegram.some(item => item[0] === 'sendMessage' && item[1].chat_id === 123 && item[1].text === 'Всем привет'), false)
})

test('Mini App отдаёт админку только владельцу и не пускает гостя к лимиту', async t => {
  const {store, post} = await setupApi(t)
  const owner = await post('state', signed(123, {name:'Хозяин'}), {date})
  assert.equal(owner.admin, true)
  assert.equal(owner.adminStats.users >= 1, true)
  const guest = await post('state', signed(456, {name:'Анна', username:'anna'}), {date})
  assert.equal(guest.admin, undefined)
  assert.equal(guest.adminStats, undefined)
  assert.equal(guest.day.value.notes, '')
  await post('admin', signed(456), {guestAiLimit: 7}, 403)
  const saved = await post('admin', signed(123), {guestAiLimit: 7})
  assert.equal(saved.admin, true)
  assert.equal(saved.adminStats.guestAiLimit, 7)
  assert.equal(store.guestAiLimit(), 7)
  const ownerAgain = await post('state', signed(123), {date})
  assert.equal(ownerAgain.day.value.notes, 'дневник владельца')
})
