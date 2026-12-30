import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { z } from 'zod'
import { dayKey, edit, Problem } from './store.js'
import { financeQuestion, localDate } from './shared.js'
import { createQuickInput } from './iphone/access.js'

export function authorized(raw, config) {
  if (!config.BOT_TOKEN || !raw) return false
  const params = new URLSearchParams(raw)
  const hash = params.get('hash')
  if (!/^[0-9a-f]{64}$/.test(hash)) return false
  params.delete('hash')
  params.sort()
  const check = [...params].map(([k,v])=>`${k}=${v}`).join('\n')
  const secret = createHmac('sha256','WebAppData').update(config.BOT_TOKEN).digest()
  const expected = createHmac('sha256',secret).update(check).digest()
  if (!timingSafeEqual(expected, Buffer.from(hash,'hex'))) return false
  const age = Date.now()/1000 - Number(params.get('auth_date'))
  try {
    return age >= -30 && age <= 86400 && String(JSON.parse(params.get('user')).id) === config.TELEGRAM_USER_ID
  } catch { return false }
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
      if (shortcut) iphone.requireKey(req.headers.authorization)
      else if (!demo && !authorized(req.headers['x-telegram-init'],config))
        throw new Problem('Откройте трекер через кнопку в личном чате с ботом.',401)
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
      const date = dayKey.parse(input.date || localDate())
      switch(path) {
        case '/api/iphone/pair': return res.end(JSON.stringify(iphone.pair()))
        case '/api/iphone/revoke': iphone.revoke(); return res.end('{}')
        case '/api/state': await store.refreshMarket().catch(()=>{}); break
        case '/api/save': {
          const saved = edit.parse(input)
          store.save(saved)
          if (saved.type === 'accounts') await store.refreshMarket({force:true})
          break
        }
        case '/api/crypto': await store.refreshMarket({force:true}); break
        case '/api/nutrition': {
          if (demo) throw new Problem('Оценка КБЖУ доступна в Telegram.')
          const {value,version} = store.get('day',date)
          if (version!==input.version) throw new Problem('Меню изменилось. Обновите дневник.',409)
          const estimate = await coach.estimate(value)
          store.save({type:'day',date,value,version},estimate)
          break
        }
        case '/api/ask': {
          const question = z.string().trim().min(1).max(2500).parse(input.question)
          const answer = financeQuestion(question, store.records('day','0000-01-01','9999-12-31'), date)
          if (answer) { store.log(date, question, answer); break }
          if (demo) throw new Problem('В деморежиме AI отключён. Откройте трекер в Telegram.')
          await coach.ask(date, question)
          break
        }
        case '/api/export':
          if (!demo) { await app.bot.exportFile(); return res.end('{}') }
          return res.end(JSON.stringify({csv:store.csv()}))
        default: throw new Problem('Не найдено',404)
      }
      res.end(JSON.stringify({...store.snapshot(date),demo}))
    } catch(e) {
      const invalid = e instanceof z.ZodError || e instanceof SyntaxError
      res.statusCode = e instanceof Problem ? e.status : invalid ? 400 : 500
      const error = e instanceof Problem ? e.message : invalid ? 'Проверьте данные и длину полей.' : 'Ошибка сервера. Повторите попытку.'
      res.end(JSON.stringify(shortcut ? {id:'',message:error} : {error}))
    }
  }
}
