import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHmac} from 'node:crypto'
import {once} from 'node:events'
import {handler} from '../api.js'
import {createBot} from '../bot.js'
import {openStore} from '../store.js'
import {localDate} from '../shared.js'
import {createQuickInput} from '../iphone/access.js'

function setup(t) {
  const store=openStore(':memory:', '123')
  t.after(()=>store.close())
  const config={BOT_TOKEN:'test',TELEGRAM_USER_ID:'123',WEBAPP_URL:'https://tracker.example/'}
  const coach={parseEntries:async()=>[{kind:'water',amount:250},{kind:'expense',amount:45000,text:'продукты'}]}
  return {config,store,coach}
}

test('iPhone: привязка через Mini App, проверка перед записью, отзыв и однократное сохранение',async t=>{
  const app=setup(t)
  const server=createServer(handler(app))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url=`http://127.0.0.1:${server.address().port}/api/`
  const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:'{"id":123}'})
  const secret=createHmac('sha256','WebAppData').update('test').digest()
  const data=[...params].map(([k,v])=>`${k}=${v}`).join('\n')
  params.set('hash',createHmac('sha256',secret).update(data).digest('hex'))
  const owner={'x-telegram-init':params.toString()}
  async function post(path,headers,body={},expected=200) {
    const res=await fetch(url+path,{method:'POST',headers:{...headers,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify(body)})
    assert.equal(res.status,expected)
    return res.json()
  }
  const connection=await post('iphone/pair',owner)
  assert.equal(connection.url,'https://tracker.example')
  const phone={authorization:`Bearer ${connection.key}`}
  await post('state',phone,{},401)
  await post('iphone/pair',phone,{},401)
  await post('iphone/preview',phone,{text:'  '},400)
  const {message,id}=await post('iphone/preview',phone,{text:'Вода 250 мл и продукты за 450'})
  assert.match(message,/Вода: 250 мл/)
  assert.match(message,/Расход: 450 ₽ продукты/)
  assert.equal(app.store.get('day',localDate()).version,0)
  const saved=await post('iphone/confirm',phone,{id})
  assert.match(saved.message,/Сохранено: 2/)
  await post('iphone/confirm',phone,{id},409)
  const day=app.store.get('day',localDate()).value
  assert.equal(day.water,250)
  assert.equal(day.money.length,1)
  await post('iphone/revoke',owner)
  await post('iphone/preview',phone,{text:'Вода 250 мл'},401)
})

test('iPhone: срок черновика, замена подключения и откат всего пакета при ошибке',async t=>{
  const app=setup(t)
  let now=Date.now()
  const quick=createQuickInput(app,()=>now)
  const key=()=>`Bearer ${quick.pair().key}`
  const first=key()
  const body={text:'Тест'}
  const draft=await quick.preview(first,body)
  now+=301000
  assert.throws(()=>quick.confirm(first,draft),/устарела/)
  const second=key()
  await assert.rejects(quick.preview(first,body),/Обнови/)
  const date=localDate(new Date(now))
  app.store.save({type:'goals',date,version:0,value:Array(5).fill({text:'Цель',done:false})})
  app.coach.parseEntries=async()=>[{kind:'water',amount:500},{kind:'goal',text:'Шестая'}]
  const group=await quick.preview(second,body)
  assert.throws(()=>quick.confirm(second,group),/5 целей/)
  assert.equal(app.store.get('day',date).version,0)
  app.config.WEBAPP_URL='https://new.example'
  await assert.rejects(quick.preview(second,body),/Обнови/)
})

test('Команда /iphone выдаёт владельцу подписанный файл через Telegram',async t=>{
  const {config,store,coach}=setup(t)
  const bot=createBot(store,coach,config)
  let document
  t.mock.method(globalThis,'fetch',async (url,{body})=>{
    assert.ok(url.endsWith('/sendDocument'))
    document=body.get('document')
    return Response.json({result:true})
  })
  await bot.handle({message:{text:'/iphone',chat:{id:123,type:'private'},from:{id:123}}})
  assert.equal(document.name,'Жизнь.shortcut')
  assert.equal(await document.slice(0,4).text(),'AEA1')
})
