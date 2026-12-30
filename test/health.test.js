import test from 'node:test'
import assert from 'node:assert/strict'
import {createCoach} from '../ai.js'
import {createBot} from '../bot.js'
import {openStore} from '../store.js'
import {blankDay,bedtimeTargetDate,defaultSettings,expenses,habitCosts,habitCounts,missing,shift,sleepMinutes,summary,weekComparison} from '../shared.js'

const date = '2026-01-04'
const config = {BOT_TOKEN:'test',TELEGRAM_USER_ID:'123',OPENROUTER_API_KEY:'test'}
function fixture(t) {
  const db = openStore(':memory:', '123')
  t.after(()=>db.close())
  function write(fields,estimate) {
    const {version,value}=db.get('day',date)
    db.save({type:'day',date,version,value:{...value,...fields}},estimate)
    return db.get('day',date).value
  }
  return {db,write}
}
function responses(t,replies) {
  const sent = []
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    const body=JSON.parse(opts.body)
    if(url.startsWith('https://openrouter.ai/')) {
      const content=replies.shift()
      return Response.json({choices:[{message:{content}}]})
    }
    if(url.endsWith('/sendMessage')) sent.push(body)
    return Response.json({result:true})
  })
  return sent
}
test('Сон через полночь, вес и оценки. Пропуски не считаются нулями', t=>{
  const {write,db}=fixture(t)
  const d=write({bedtime:'23:45',wake:'07:15',weight:73.6,water:750,mood:4,stress:2,energy:5,sleepQuality:3})
  assert.equal(sleepMinutes(d),450)
  assert.equal(sleepMinutes({bedtime:'00:15',wake:'06:00'}),345)
  assert.equal(sleepMinutes({wake:'06:00'}),null)
  assert.equal(bedtimeTargetDate('2026-01-04','23:40','2026-01-04','23:40'),'2026-01-05')
  assert.equal(bedtimeTargetDate('2026-01-05','00:30','2026-01-05','00:30'),'2026-01-05')
  assert.equal(bedtimeTargetDate('2026-01-05','23:40','2026-01-05','08:00'),'2026-01-05')
  assert.equal(bedtimeTargetDate('2026-01-03','23:40','2026-01-04','23:40'),'2026-01-03')
  assert.throws(()=>write({stress:6}))
  assert.throws(()=>write({weight:-1}))
  assert.throws(()=>write({water:-1}))
  assert.equal(summary({[date]:d},[date]).training,null)
  assert.deepEqual(habitCounts(d),[null,null,null])
  const closed=write({closed:true})
  assert.deepEqual(missing(closed),[])
  assert.deepEqual(habitCounts(closed),[0,0,0])
  assert.equal(summary({[date]:closed},[date]).training,0)
  assert.match(db.csv(),/"23:45";"07:15";"450";"3";"750";"73.6";"4";"5";"2"/)
})
test('Кнопки сна пишут вечерний отход на день подъёма', t=>{
  const {db}=fixture(t)
  t.mock.timers.enable({now: new Date('2026-01-04T19:40:00Z')})
  db.setTimezone('Europe/Samara')
  db.applyEntries('2026-01-04',[{kind:'bedtime',time:'23:40'}])
  assert.equal(db.get('day','2026-01-04').value.bedtime, null)
  assert.equal(db.get('day','2026-01-05').value.bedtime, '23:40')
  t.mock.timers.reset()
  t.mock.timers.enable({now: new Date('2026-01-05T03:15:00Z')})
  db.applyEntries('2026-01-05',[{kind:'wake',time:'07:15'}])
  assert.equal(db.get('day','2026-01-05').value.wake, '07:15')
  assert.equal(sleepMinutes(db.get('day','2026-01-05').value), 455)
})
test('Стоимость напитка списывается только один раз и только по выбору', t=>{
  const {write,db}=fixture(t)
  const drink={amount:2,time:'20:00',text:'пиво',cost:40000}
  const d=write({drinks:[drink]})
  assert.equal(expenses(d),0)
  assert.equal(habitCosts([d],defaultSettings()).alcohol,40000)
  const withExpense=write({drinks:[{...drink,addExpense:true}]})
  assert.equal(summary({[date]:withExpense},[date]).expense,40000)
  assert.equal(expenses(write({mood:3})),40000)
  assert.match(db.csv(),/"400"/)
  assert.equal(expenses(write({drinks:[]})),0)
})
test('NEO и сигареты: отдельные цены и экономия только для пар завершённых дней', t=>{
  const {db,write}=fixture(t)
  const d=write({smoking:[{amount:2,time:'11:15',product:'neo'},{amount:1,time:'12:30'}]})
  assert.deepEqual(habitCounts(d),[2,1,null])
  assert.equal(habitCosts([d],defaultSettings()).tobacco,null)
  const settings={...defaultSettings(),neoPrice:20000,cigarettePrice:30000}
  assert.equal(habitCosts([d],settings).tobacco,3500)
  db.save({type:'day',date:shift(date,-7),value:{...blankDay(),closed:true,smoking:[{amount:5,time:'22:00',product:'neo'}]},version:0})
  assert.equal(weekComparison(db.snapshot(date).days,date,settings).count,0)
  write({closed:true})
  assert.deepEqual(weekComparison(db.snapshot(date).days,date,settings),{count:1,delta:[-3,1,0],tobacco:1500,alcohol:0})
})
test('КБЖУ привязаны к блюдам и перекусам, при редактировании меню оценка сбрасывается',async t=>{
  const {db,write}=fixture(t)
  const coach=createCoach(db,config)
  const macros={kcal:400,protein:20,fat:15,carbs:45,assumptions:'Порция 250 г'}
  responses(t,[JSON.stringify(macros),'{"error":true}'])
  await assert.rejects(()=>coach.estimate(blankDay()),/блюдо/)
  const day=write({mealDetails:{breakfast:'Каша',lunch:null,dinner:null},snacks:'Яблоко'})
  const estimate=await coach.estimate(day)
  assert.deepEqual(write({},estimate).nutrition,macros)
  assert.deepEqual(write({weight:80}).nutrition,macros)
  assert.equal(write({snacks:'Банан'}).nutrition,null)
  await assert.rejects(()=>coach.estimate(day),/КБЖУ/)
})
test('Текстовые события подтверждаются отдельно, категория меняется без повторного ввода',async t=>{
  const {db}=fixture(t)
  const entries=[{kind:'water',amount:250},{kind:'smoke',product:'neo',amount:2},{kind:'expense',amount:150,text:'еда'},{kind:'lunch',text:'Салат'}]
  const sent=responses(t,[JSON.stringify({entries})])
  const bot=createBot(db,createCoach(db,config),config)
  const chat={id:123,type:'private'},from={id:123}
  await bot.handle({message:{text:'Вода 250 мл, два стика, 150 на салат в обед',chat,from,date:new Date(date+'T14:00:00').getTime()/1000}})
  assert.equal(sent.length,4)
  assert.equal(db.get('day',date).version,0)
  for (const [i,msg] of sent.entries()) {
    const buttons=msg.reply_markup.inline_keyboard
    const data=(i===2?buttons[1][0]:buttons[0][0]).callback_data
    await bot.handle({callback_query:{id:String(i),from,data,message:{chat,message_id:i,text:msg.text}}})
  }
  const d=db.get('day',date).value
  assert.equal(d.water,250)
  assert.equal(d.smoking[0].product,'neo')
  assert.equal(d.money[0].amount,15000)
  assert.equal(d.money[0].text,'еда')
  assert.equal(d.money[0].category,'Еда')
  assert.equal(d.mealDetails.lunch,'Салат')
})
test('Завершение отключает напоминание, но не воскресный разбор. Повтор не отправляется',async t=>{
  const {db,write}=fixture(t)
  const sent=responses(t,['Итоги недели'])
  const bot=createBot(db,createCoach(db,config),config)
  write({closed:true})
  await bot.remind(new Date(date+'T21:30:00'))
  assert.equal(sent.length,0)
  await bot.remind(new Date(date+'T22:00:00'))
  await bot.remind(new Date(date+'T22:10:00'))
  assert.deepEqual(sent.map(m=>m.text),['Итоги недели'])
})
