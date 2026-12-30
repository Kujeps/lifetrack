import { createServer } from 'node:http'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { openStore, Problem } from './store.js'
import { createCoach } from './ai.js'
import { createBot } from './bot.js'
import { handler } from './api.js'

process.umask(0o077)
const demo = process.argv.includes('--demo')
function readConfig() {
  return {...(existsSync('.env') ? parseEnv(readFileSync('.env','utf8')) : {}), ...process.env}
}
const config = readConfig()
process.env.TZ = config.TZ || 'Europe/Samara'
const port = demo ? 4173 : Number(config.PORT || 3180)
const address = `http://127.0.0.1:${port}`
mkdirSync('data',{recursive:true})
const dbPath = demo ? ':memory:' : 'data/life.sqlite'
function ownerId() {
  return demo ? 'demo' : String(config.TELEGRAM_USER_ID || '')
}
let store, coach, app, child
function startRuntime(userId) {
  store = openStore(dbPath, userId)
  coach = createCoach(store,config)
  app = {store,coach,config,demo}
  const server = createServer(handler(app))
  server.listen(port,'127.0.0.1',()=>console.log(demo ? 'Демо: '+address : 'Mini App: '+address))
  const syncCrypto = () => {
    const ids = store.listUsers ? store.listUsers() : [store.userId]
    return Promise.all(ids.map(id => (store.forUser ? store.forUser(id) : store).refreshMarket().catch(()=>{})))
      .catch(()=>console.warn('Не удалось сверить криптосчета'))
  }
  syncCrypto()
  setInterval(syncCrypto, 10 * 60 * 1000)
  if (!demo) {
    if (config.WEBAPP_URL) connect().catch(()=>{console.error('Проверьте WEBAPP_URL');process.exit(1)})
    else tunnel()
  }
}
process.on('exit',()=>child?.kill())
for (const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>process.exit())
function tunnel() {
  const nul = process.platform==='win32' ? 'NUL' : '/dev/null'
  child = spawn('ssh',['-T','-F',nul,'-o','BatchMode=yes','-o','IdentityAgent=none',
    '-o','IdentityFile=none','-o','ConnectTimeout=12','-o','ServerAliveInterval=30','-o','ExitOnForwardFailure=yes',
    '-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile=./data/tunnel_hosts',
    '-R',`80:127.0.0.1:${port}`,'nokey@localhost.run'],{
    env:{PATH:process.env.PATH,HOME:process.env.HOME || process.env.USERPROFILE}
  })
  let active = ''
  let failures = 0
  createInterface({input:child.stdout}).on('line',line=>{
    const link = line.match(/https:\/\/[a-z0-9.-]+\.lhr\.life/)?.[0]
    if (!link || link===active) return
    active = link
    failures = 0
    const first = !config.WEBAPP_URL
    config.WEBAPP_URL = link
    if (first) connect()
    else {
      console.log('Новый HTTPS:',link)
      app.bot?.refreshMenu().catch(()=>console.warn('Не удалось обновить меню. Используйте /start.'))
    }
  })
  child.stderr.resume()
  const check = setInterval(async()=>{
    const url = active
    let ok = false
    try {
      if (url) {
        const response = await fetch(url+'/api/state',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000)})
        ok = response.status===401
        await response.body?.cancel()
      }
    } catch {}
    if (active!==url) return
    failures = ok ? 0 : failures+1
    if (failures>=2) child.kill()
  },30000)
  child.once('error',()=>console.error('Не удалось запустить SSH'))
  child.once('close',()=>{
    active = ''
    clearInterval(check)
    console.warn('Переподключаю HTTPS-туннель')
    setTimeout(tunnel,3000)
  })
}
async function connect() {
  if (!config.WEBAPP_URL.startsWith('https://')) throw new Problem('WEBAPP_URL должен начинаться с https://')
  console.log('HTTPS:',config.WEBAPP_URL)
  async function activate() {
    const env = readConfig()
    config.OPENROUTER_API_KEY = env.OPENROUTER_API_KEY
    config.BOT_TOKEN = env.BOT_TOKEN
    if (!config.BOT_TOKEN || !/^\d+$/.test(config.TELEGRAM_USER_ID)) {
      setTimeout(activate,3000)
      return
    }
    app.bot = createBot(store,coach,config)
    try { await app.bot.start() }
    catch(e) {
      console.error(e instanceof Problem ? e.message : 'Не удалось запустить бота')
      setTimeout(activate,30000)
    }
  }
  if (!config.BOT_TOKEN) console.log('Ожидаю BOT_TOKEN в .env')
  setInterval(()=>{
    const env = readConfig()
    config.OPENROUTER_API_KEY = env.OPENROUTER_API_KEY
    config.MODEL = env.MODEL
    config.MODELS_FALLBACK = env.MODELS_FALLBACK
  },10000)
  await activate()
}
if (demo) startRuntime('demo')
else if (/^\d+$/.test(ownerId())) startRuntime(ownerId())
else {
  console.log('Ожидаю TELEGRAM_USER_ID в .env')
  const waitOwner = setInterval(()=>{
    const env = readConfig()
    config.TELEGRAM_USER_ID = env.TELEGRAM_USER_ID
    if (/^\d+$/.test(ownerId())) {
      clearInterval(waitOwner)
      startRuntime(ownerId())
    }
  },3000)
}
