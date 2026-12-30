import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {describe} from '../bot.js'
import {action,Problem} from '../store.js'
import {financeQuestion,localDate,localTime} from '../shared.js'
import {createCoach} from '../ai.js'

const hash = (url,key)=>createHash('sha256').update(`${url}\n${key}`).digest()
const entries = z.array(action).max(10)

// The shortcut can submit an utterance and confirm its own preview. It never
// receives Telegram credentials, previous entries, or the general tracker API.
export function createQuickInput({config,store,coach},now=Date.now) {
  const drafts = new Map()
  const requests = new Map()
  const url = ()=>config.WEBAPP_URL?.replace(/\/+$/,'')
  const people = () => store.listUsers ? store.listUsers() : store.userId ? [store.userId] : []
  const storeOf = id => store.forUser ? store.forUser(String(id)) : store
  function coachFor(userStore) {
    if (!coach || !store.userId || userStore.userId === store.userId) return coach
    if (coach.ask) return createCoach(userStore, config)
    return coach
  }
  function keyOf(header) {
    return /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header??'')?.[1]
  }
  function matches(userStore, key) {
    const expected = Buffer.from(userStore.meta('iphoneHash')||'','hex')
    return expected.length===32 && timingSafeEqual(expected, hash(url(), key))
  }
  function ownerOf(header) {
    const key = keyOf(header)
    if(!key || !url()) return null
    let found = null
    for (const id of people()) {
      const userStore = storeOf(id)
      if (matches(userStore, key)) found = userStore
    }
    if (!found && matches(store, key)) found = store
    return found
  }
  function revoke(userStore = store) {
    userStore.setMeta('iphoneHash','')
    for (const [id, draft] of drafts) if (draft.userId === userStore.userId) drafts.delete(id)
    requests.delete(userStore.userId)
  }
  function pair(userStore = store) {
    if (!url()?.startsWith('https://')) throw new Problem('Дождись подключения HTTPS.',503)
    const key = randomBytes(32).toString('base64url')
    revoke(userStore)
    userStore.setMeta('iphoneHash',hash(url(),key).toString('hex'))
    return {url:url(),key}
  }
  function authorized(header) {
    return !!ownerOf(header)
  }
  function requireKey(header) {
    if(!authorized(header)) throw new Problem('Обнови подключение в настройках трекера.',401)
  }
  function hitLimit(userId, stamp) {
    const list = requests.get(userId) || []
    while(list.length && list[0]<=stamp-60000) list.shift()
    if(list.length>=10) throw new Problem('Слишком много запросов. Подожди минуту.',429)
    list.push(stamp)
    requests.set(userId, list)
  }
  async function preview(header,input) {
    const userStore = ownerOf(header)
    if(!userStore) throw new Problem('Обнови подключение в настройках трекера.',401)
    const text = z.string().trim().min(1).max(2000).parse(input?.text)
    const stamp = now()
    hitLimit(userStore.userId, stamp)
    const zone = userStore.zone?.()
    const date = localDate(new Date(stamp), zone)
    const answer = financeQuestion(text, userStore.records('day','0000-01-01','9999-12-31'), date)
    if (answer) return {id:'', message: answer}
    const userCoach = coachFor(userStore)
    const values = entries.parse(await userCoach.parseEntries(text,localTime(new Date(stamp), zone)))
    if(!ownerOf(header) || ownerOf(header).userId !== userStore.userId)
      throw new Problem('Обнови подключение в настройках трекера.',401)
    if(!values.length) throw new Problem('Не нашёл запись. Например: «Выпил 250 мл воды».')
    const id = randomUUID()
    drafts.set(id,{userId:userStore.userId,date,values,expires:now()+300000})
    setTimeout(()=>drafts.delete(id),300000).unref()
    return {id,message:`${date.split('-').reverse().join('.')}\n${values.map(v=>'• '+describe(v)).join('\n')}`}
  }
  function confirm(header,input) {
    const userStore = ownerOf(header)
    if(!userStore) throw new Problem('Обнови подключение в настройках трекера.',401)
    const draft = drafts.get(input?.id)
    if(!draft || draft.userId !== userStore.userId || draft.expires<=now())
      throw new Problem('Запись уже обработана или устарела. Повтори ввод.',409)
    userStore.applyEntries(draft.date,draft.values)
    drafts.delete(input.id)
    return {message:`✓ Сохранено: ${draft.values.length}`}
  }
  return {pair,revoke,preview,confirm,requireKey}
}
