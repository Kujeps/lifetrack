import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {describe} from '../bot.js'
import {action,Problem} from '../store.js'
import {financeQuestion,localDate,localTime} from '../shared.js'

const hash = (url,key)=>createHash('sha256').update(`${url}\n${key}`).digest()
const entries = z.array(action).max(10)

// The shortcut can submit an utterance and confirm its own preview. It never
// receives Telegram credentials, previous entries, or the general tracker API.
export function createQuickInput({config,store,coach},now=Date.now) {
  const drafts = new Map()
  const requests = []
  const url = ()=>config.WEBAPP_URL?.replace(/\/+$/,'')
  function revoke() {
    store.setMeta('iphoneHash','')
    drafts.clear()
    requests.length=0
  }
  function pair() {
    if (!url()?.startsWith('https://')) throw new Problem('Дождись подключения HTTPS.',503)
    const key = randomBytes(32).toString('base64url')
    revoke()
    store.setMeta('iphoneHash',hash(url(),key).toString('hex'))
    return {url:url(),key}
  }
  function authorized(header) {
    const key = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header??'')?.[1]
    if(!key || !url()) return false
    const expected = Buffer.from(store.meta('iphoneHash')||'','hex')
    return expected.length===32 && timingSafeEqual(expected,hash(url(),key))
  }
  function requireKey(header) {
    if(!authorized(header)) throw new Problem('Обнови подключение в настройках трекера.',401)
  }
  async function preview(header,input) {
    requireKey(header)
    const text = z.string().trim().min(1).max(2000).parse(input?.text)
    const stamp = now()
    while(requests.length && requests[0]<=stamp-60000) requests.shift()
    if(requests.length>=10) throw new Problem('Слишком много запросов. Подожди минуту.',429)
    requests.push(stamp)
    const zone = store.zone?.()
    const date = localDate(new Date(stamp), zone)
    const answer = financeQuestion(text, store.records('day','0000-01-01','9999-12-31'), date)
    if (answer) return {id:'', message: answer}
    const values = entries.parse(await coach.parseEntries(text,localTime(new Date(stamp), zone)))
    requireKey(header)
    if(!values.length) throw new Problem('Не нашёл запись. Например: «Выпил 250 мл воды».')
    const id = randomUUID()
    drafts.set(id,{date,values,expires:now()+300000})
    setTimeout(()=>drafts.delete(id),300000).unref()
    return {id,message:`${date.split('-').reverse().join('.')}\n${values.map(v=>'• '+describe(v)).join('\n')}`}
  }
  function confirm(header,input) {
    requireKey(header)
    const draft = drafts.get(input?.id)
    if(!draft || draft.expires<=now()) throw new Problem('Запись уже обработана или устарела. Повтори ввод.',409)
    store.applyEntries(draft.date,draft.values)
    drafts.delete(input.id)
    return {message:`✓ Сохранено: ${draft.values.length}`}
  }
  return {pair,revoke,preview,confirm,requireKey}
}
