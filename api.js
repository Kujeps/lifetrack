import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { z } from 'zod'
import { edit, Problem } from './store.js'
import { financeQuestion, localDate, localTime } from './shared.js'
import { createQuickInput } from './iphone/access.js'
import { createCoach } from './ai.js'

function parseDate(userStore, value) {
  const today = userStore.today ? userStore.today() : localDate()
  const date = z.iso.date().parse(value || today)
  if (date < '1900-01-01' || date > today) throw new Problem('Проверьте данные и длину полей.')
  return date
}

export function telegramProfile(raw, config) {
  if (!config.BOT_TOKEN || !raw) return null
  const params = new URLSearchParams(raw)
  const hash = params.get('hash')
  if (!/^[0-9a-f]{64}$/.test(hash)) return null
  params.delete('hash')
  params.sort()
  const check = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const expected = createHmac('sha256',secret).update(check).digest()
  if (!timingSafeEqual(expected, Buffer.from(hash,'hex'))) return null
  const age = Date.now()/1000 - Number(params.get('auth_date'))
  try {
    const user = JSON.parse(params.get('user'))
    const id = String(user.id)
    if (!(age >= -30 && age <= 86400 && /^\d+$/.test(id))) return null
    return {id, name:[user.first_name, user.last_name].filter(Boolean).join(' ').trim(), username:user.username || ''}
  } catch { return null }
}

export function telegramUser(raw, config) {
  return telegramProfile(raw, config)?.id || null
}

export function authorized(raw, config) {
  return telegramUser(raw, config) != null
}

const mime = {'.js':'text/javascript','.html':'text/html','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml'}
export function handler(app) {
  const {store,coach,config,demo} = app
  const iphone = demo ? null : createQuickInput(app)
  return async (req,res) => {
    let shortcut = false
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors https://web.telegram.org https://*.telegram.org 'self'")
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try {
      const url = new URL(req.url,'http://localhost')
      const path = url.pathname
      if (demo && !/^(127\.0\.0\.1|localhost):4173$/.test(req.headers.host)) throw new Problem('Только локальный доступ',403)
      if (!path.startsWith('/api/')) {
        const file = path==='/' ? '/index.html' : path
        if (file!=='/index.html' && !/^\/assets\/[\w.-]+\.(js|css|woff2|svg)$/.test(file)) throw new Problem('Не найдено',404)
        const bytes = await readFile('dist'+file)
        res.setHeader('Content-Type',mime[extname(file)])
        return res.end(bytes)
      }
      shortcut = path==='/api/iphone/preview' || path==='/api/iphone/confirm'
      if (demo && path.startsWith('/api/iphone/')) throw new Problem('Подключение доступно только в Telegram.',403)
      const profile = demo || shortcut ? null : telegramProfile(req.headers['x-telegram-init'],config)
      const telegramId = profile?.id || null
      if (shortcut) iphone.requireKey(req.headers.authorization)
      else if (!demo && !telegramId)
        throw new Problem('Откройте трекер через кнопку в личном чате с ботом.',401)
      if (profile) {
        store.touch?.(telegramId, profile)
        try { await app.bot?.notifyJoin?.(telegramId, profile) } catch {}
      }
      if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Problem('Ожидается JSON',405)
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > (shortcut?16000:300000)) throw new Problem('Слишком большая запись',413)
        chunks.push(chunk)
      }
      const input = JSON.parse(Buffer.concat(chunks).toString())
      if (shortcut) {
        const result = path==='/api/iphone/preview'
          ? await iphone.preview(req.headers.authorization,input)
          : iphone.confirm(req.headers.authorization,input)
        return res.end(JSON.stringify(result))
      }
      const userStore = demo || !store.forUser ? store : store.forUser(telegramId)
      const userCoach = userStore === store || userStore.userId === store.userId ? coach : createCoach(userStore, config)
      const previousToday = userStore.today ? userStore.today() : localDate()
      const statePayload = (date) => {
        const payload = {...userStore.snapshot(date), demo}
        if (!demo && telegramId === String(config.TELEGRAM_USER_ID)) {
          payload.admin = true
          payload.adminStats = store.stats(new Date(), config.AI_DAILY_LIMIT)
        }
        return payload
      }
      if ((path === '/api/timezone' || path === '/api/save') && input.timezone)
        userStore.setTimezone(z.string().trim().min(1).max(80).parse(input.timezone))
      if (path === '/api/timezone')
        return res.end(JSON.stringify(statePayload(userStore.today())))
      let date = input.timezone && (!input.date || input.date === previousToday)
        ? userStore.today()
        : parseDate(userStore, input.date)
      switch(path) {
        case '/api/iphone/pair': return res.end(JSON.stringify(iphone.pair(userStore)))
        case '/api/iphone/revoke': iphone.revoke(userStore); return res.end('{}')
        case '/api/state': await userStore.refreshMarket().catch(()=>{}); break
        case '/api/save': {
          const saved = edit.parse({...input, date})
          userStore.save(saved)
          if (saved.type === 'accounts') await userStore.refreshMarket({force:true}).catch(()=>{})
          break
        }
        case '/api/crypto': await userStore.refreshMarket({force:true}); break
        case '/api/sleep': {
          const kind = z.enum(['bedtime','wake']).parse(input.kind)
          const stamp = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).parse(input.time || userStore.clock?.() || localTime())
          userStore.applyEntries(date, [{kind, time: stamp}])
          break
        }
        case '/api/nutrition': {
          if (demo) throw new Problem('Оценка КБЖУ доступна в Telegram.')
          const {value,version} = userStore.get('day',date)
          if (version!==input.version) throw new Problem('Меню изменилось. Обновите дневник.',409)
          const estimate = await userCoach.estimate(value)
          userStore.save({type:'day',date,value,version},estimate)
          break
        }
        case '/api/ask': {
          const question = z.string().trim().min(1).max(2500).parse(input.question)
          const answer = financeQuestion(question, userStore.records('day','0000-01-01','9999-12-31'), date)
          if (answer) { userStore.log(date, question, answer); break }
          if (demo) throw new Problem('В деморежиме AI отключён. Откройте трекер в Telegram.')
          await userCoach.ask(date, question)
          break
        }
        case '/api/export':
          if (!demo) { await app.bot.exportFile(telegramId, userStore); return res.end('{}') }
          return res.end(JSON.stringify({csv:userStore.csv()}))
        case '/api/admin': {
          if (demo || telegramId !== String(config.TELEGRAM_USER_ID)) throw new Problem('Недостаточно прав.',403)
          if (input.guestAiLimit != null) store.setGuestAiLimit(input.guestAiLimit)
          if (input.userId && 'aiLimit' in input) store.setUserAiLimit(input.userId, input.aiLimit)
          return res.end(JSON.stringify(statePayload(userStore.today())))
        }
        default: throw new Problem('Не найдено',404)
      }
      if (userStore.today && date > userStore.today()) date = userStore.today()
      res.end(JSON.stringify(statePayload(date)))
    } catch(e) {
      const invalid = e instanceof z.ZodError || e instanceof SyntaxError
      res.statusCode = e instanceof Problem ? e.status : invalid ? 400 : 500
      const error = e instanceof Problem ? e.message : invalid ? 'Проверьте данные и длину полей.' : 'Ошибка сервера. Повторите попытку.'
      res.end(JSON.stringify(shortcut ? {id:'',message:error} : {error}))
    }
  }
}
