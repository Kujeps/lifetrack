import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { applyCrypto, applyPayDelta, bedtimeTargetDate, blankDay, classifyMoney, defaultAccounts, defaultAiLimit, defaultSettings, expenses, finishSleep, finishWork, habitCounts, localDate, localTime, looksLikeSecret, mealFields, mealKeys, mealLabels, mealsFor, menuFor, monday, normalizeAccounts, ownerAccounts, payDelta, shift, sleepMinutes, startSleep, startWork, total, validZone, walletAddresses, workHours } from './shared.js'
import { syncAccounts } from './crypto.js'

export class Problem extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}
export const dayKey = z.iso.date().refine(d => d >= '1900-01-01' && d <= localDate())
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const label = z.string().trim().min(1).max(200)
const money = z.object({kind: z.enum(['income','expense']), amount: z.int().positive().max(1e11), text: z.string().max(200),
  category: z.string().max(40).optional(), subcategory: z.string().max(40).optional(), account: z.string().trim().min(1).max(40).optional()})
const price = z.int().min(0).max(1e11)
const drink = z.object({time, amount: z.number().positive().max(100000), text: label,
  cost:price.nullish(),addExpense:z.boolean().default(false)})
const smoke = z.object({time, amount: z.int().positive().max(500),product:z.enum(['neo','cigarette']).default('cigarette')})
const rating = z.int().min(1).max(5)
const weight = z.number().positive().max(1000)
const water = z.int().min(0).max(50000)
const nutrient = z.number().nonnegative().max(5000)
export const nutrition = z.object({kcal:z.number().positive().max(40000),protein:nutrient,fat:nutrient,carbs:nutrient,
  assumptions:z.string().max(500).default('')})
const day = z.object({
  sleep: z.boolean().nullable(), meals: z.int().min(0).max(3), foodNote: z.string().max(500),
  bedtime:time.nullish(),wake:time.nullish(),sleepQuality:rating.nullish(),water:water.nullish(),weight:weight.nullish(),
  mood:rating.nullish(),energy:rating.nullish(),stress:rating.nullish(),closed:z.boolean().default(false),
  hoursLogged:z.boolean().default(false),snacks:z.string().trim().max(500).default(''),nutrition:nutrition.nullish(),
  mealDetails: z.record(z.enum(mealKeys),z.string().trim().max(500).nullable()).optional(),
  warmup: z.boolean().nullable().default(null), warmupNote: z.string().max(500).default(''),
  workout: z.boolean().nullable(), workoutNote: z.string().max(500),
  hours: z.number().min(0).max(48), work: z.array(z.object({start: time, end: time.nullable()})).max(20).default([]),
  money: z.array(money).max(300),
  drinks: z.array(drink).max(100), smoking: z.array(smoke).max(500), notes: z.string().max(5000)
}).refine(d=>!d.bedtime || d.bedtime!==d.wake).transform(d=>d.mealDetails ? {...d,...mealFields(d.mealDetails)} : d)
const packSize = z.int().min(1).max(500)
const schemas = {
  day, goals: z.array(z.object({text: label, done: z.boolean()})).max(5),
  monthGoals: z.array(z.object({text: label, done: z.boolean()})).max(7),
  yearGoals: z.array(z.object({text: label, done: z.boolean()})).max(10),
  settings: z.object({enabled: z.boolean(), time,weekly:z.boolean().default(true),waterGoal:z.int().min(100).max(20000).default(2000),
    neoPrice:price.positive().nullable().default(null),neoSize:packSize.default(20),
    cigarettePrice:price.positive().nullable().default(null),cigaretteSize:packSize.default(20)}),
  accounts: z.object({
    items: z.array(z.object({
      id: z.string().trim().min(1).max(40),
      name: label,
      balance: z.int().min(-1e11).max(1e11),
      parent: z.string().trim().min(1).max(40).optional()
    })).max(40),
    wallets: z.array(z.object({
      id: z.string().trim().min(1).max(40),
      name: label,
      parent: z.string().trim().min(1).max(40).optional(),
      address: z.string().trim().max(90).default(''),
      addresses: z.array(z.string().trim().min(20).max(90)).max(6).default([]),
      coins: z.array(z.object({
        asset: z.enum(['USDT','BTC','ETH','BNB','TRX']),
        amount: z.string().regex(/^\d+(\.\d+)?$/)
      })).max(12).default([])
    })).max(40).default([]),
    lots: z.array(z.object({
      id: z.string().trim().min(1).max(40),
      wallet: z.string().trim().min(1).max(40),
      asset: z.enum(['BTC','ETH','BNB','TRX']),
      amount: z.string().regex(/^\d+(\.\d+)?$/),
      cost: z.int().min(0).max(1e11)
    })).max(200).default([]),
    rates: z.object({
      USD: z.number().nonnegative().default(0), USDT: z.number().nonnegative().default(0),
      BTC: z.number().nonnegative().default(0), ETH: z.number().nonnegative().default(0),
      BNB: z.number().nonnegative().default(0), TRX: z.number().nonnegative().default(0),
      BYBIT_BTC: z.number().nonnegative().default(0), BYBIT_ETH: z.number().nonnegative().default(0),
      BYBIT_BNB: z.number().nonnegative().default(0), BYBIT_TRX: z.number().nonnegative().default(0),
      updated: z.string().nullable().default(null)
    }).default({USD:0,USDT:0,BTC:0,ETH:0,BNB:0,TRX:0,updated:null})
  }).refine(value => {
    const ids = new Set(value.items.map(item => item.id))
    const wallets = new Set(value.wallets.map(item => item.id))
    return ids.size === value.items.length && wallets.size === value.wallets.length
      && value.items.every(item => !item.parent || ids.has(item.parent) && item.parent !== item.id)
      && value.wallets.every(item => !item.parent || wallets.has(item.parent) && item.parent !== item.id)
      && value.wallets.every(item => [item.address, ...(item.addresses || [])].every(address => !address || !looksLikeSecret(address)))
  })
}
const defaults = { day: blankDay, goals: () => [], monthGoals: () => [], yearGoals: () => [], settings: defaultSettings, accounts: defaultAccounts }
export const edit = z.object({
  date: z.iso.date().refine(d => d >= '1900-01-01'), type: z.enum(['day','goals','monthGoals','yearGoals','settings','accounts']), version: z.int().nonnegative(), value: z.unknown()
})
const coinAmount = z.union([z.number().positive(), z.string().regex(/^\d+([.,]\d+)?$/)]).transform(value => String(value).replace(',', '.'))
export const action = z.discriminatedUnion('kind', [
  money, drink.extend({kind: z.literal('drink')}), smoke.extend({kind: z.literal('smoke')}),
  z.object({kind:z.literal('water'),amount:water.positive()}),
  z.object({kind:z.literal('weight'),amount:weight}),
  z.object({kind:z.enum(['mood','energy','stress','sleepQuality']),amount:rating}),
  z.object({kind:z.enum(['bedtime','wake']),time}),
  z.object({kind:z.enum([...mealKeys,'snacks']),text:label}),
  z.object({kind: z.enum(['goal','note','warmup','workout']), text: label}),
  z.object({kind: z.enum(['work_start','work_end']), time: time.optional()}),
  z.object({kind:z.literal('crypto_income'), asset:z.enum(['USDT','BTC','ETH','BNB','TRX']), amount:coinAmount, wallet:label, text:z.string().max(200).optional()}),
  z.object({kind:z.literal('crypto_transfer'), asset:z.enum(['USDT','BTC','ETH','BNB','TRX']), amount:coinAmount.optional(), from:label, to:label, all:z.boolean().optional(), text:z.string().max(200).optional()}),
  z.object({kind:z.literal('crypto_trade'), asset:z.enum(['BTC','ETH','BNB','TRX']), spend:coinAmount.optional(), spendAsset:z.enum(['USDT','BTC','ETH','BNB','TRX']).default('USDT'), wallet:label, amount:coinAmount.optional(), text:z.string().max(200).optional()}).refine(value => value.spend || value.amount),
  z.object({kind:z.literal('crypto_address'), wallet:label, address:z.string().trim().min(20).max(90)}),
  z.object({kind:z.literal('crypto_sync')})
])

const userIdOf = value => {
  const id = String(value ?? '').trim()
  if (!id) throw new Problem('Нужен идентификатор пользователя.')
  return id
}
const tableExists = (db, name) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name)
const hasColumn = (db, table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some(col => col.name === column)
const scopedSchema = `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, created INTEGER NOT NULL, timezone TEXT, ai_day TEXT, ai_count INTEGER NOT NULL DEFAULT 0, name TEXT, username TEXT, last_seen INTEGER, ai_limit INTEGER);
    CREATE TABLE IF NOT EXISTS records(user_id TEXT NOT NULL, type TEXT, date TEXT, value TEXT, version INTEGER, PRIMARY KEY(user_id, type, date));
    CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, date TEXT, question TEXT, answer TEXT);
    CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT, value TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS meta(user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT, PRIMARY KEY(user_id, key));
    CREATE INDEX IF NOT EXISTS chat_user ON chat(user_id, id);
    CREATE INDEX IF NOT EXISTS drafts_user ON drafts(user_id, id);`
function ensureUserColumns(db) {
  if (!tableExists(db, 'users')) return
  if (!hasColumn(db, 'users', 'timezone')) db.exec('ALTER TABLE users ADD COLUMN timezone TEXT')
  if (!hasColumn(db, 'users', 'ai_day')) db.exec('ALTER TABLE users ADD COLUMN ai_day TEXT')
  if (!hasColumn(db, 'users', 'ai_count')) db.exec('ALTER TABLE users ADD COLUMN ai_count INTEGER NOT NULL DEFAULT 0')
  if (!hasColumn(db, 'users', 'name')) db.exec('ALTER TABLE users ADD COLUMN name TEXT')
  if (!hasColumn(db, 'users', 'username')) db.exec('ALTER TABLE users ADD COLUMN username TEXT')
  if (!hasColumn(db, 'users', 'last_seen')) db.exec('ALTER TABLE users ADD COLUMN last_seen INTEGER')
  if (!hasColumn(db, 'users', 'ai_limit')) db.exec('ALTER TABLE users ADD COLUMN ai_limit INTEGER')
}
const aiCap = value => {
  const cap = Math.floor(Number(value))
  if (!Number.isFinite(cap) || cap < 1 || cap > 1000) throw new Problem('Лимит AI: целое число от 1 до 1000.')
  return cap
}

function migrateLegacy(db, ownerId) {
  const uid = userIdOf(ownerId)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, created INTEGER NOT NULL)')
    if (tableExists(db, 'records') && !hasColumn(db, 'records', 'user_id')) {
      db.exec(`CREATE TABLE records_migrated(user_id TEXT NOT NULL, type TEXT, date TEXT, value TEXT, version INTEGER, PRIMARY KEY(user_id, type, date))`)
      db.prepare('INSERT INTO records_migrated(user_id, type, date, value, version) SELECT ?, type, date, value, version FROM records').run(uid)
      db.exec('DROP TABLE records; ALTER TABLE records_migrated RENAME TO records;')
    }
    if (tableExists(db, 'chat') && !hasColumn(db, 'chat', 'user_id')) {
      db.exec('CREATE TABLE chat_migrated(id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, date TEXT, question TEXT, answer TEXT)')
      db.prepare('INSERT INTO chat_migrated(id, user_id, date, question, answer) SELECT id, ?, date, question, answer FROM chat').run(uid)
      db.exec('DROP TABLE chat; ALTER TABLE chat_migrated RENAME TO chat;')
    }
    if (tableExists(db, 'drafts') && !hasColumn(db, 'drafts', 'user_id')) {
      db.exec('CREATE TABLE drafts_migrated(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT, value TEXT, expires INTEGER)')
      db.prepare('INSERT INTO drafts_migrated(id, user_id, date, value, expires) SELECT id, ?, date, value, expires FROM drafts').run(uid)
      db.exec('DROP TABLE drafts; ALTER TABLE drafts_migrated RENAME TO drafts;')
    }
    if (tableExists(db, 'meta') && !hasColumn(db, 'meta', 'user_id')) {
      db.exec('CREATE TABLE meta_migrated(user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT, PRIMARY KEY(user_id, key))')
      db.prepare('INSERT INTO meta_migrated(user_id, key, value) SELECT ?, key, value FROM meta').run(uid)
      db.exec('DROP TABLE meta; ALTER TABLE meta_migrated RENAME TO meta;')
    }
    db.exec(scopedSchema)
    db.prepare('INSERT OR IGNORE INTO users(id, created) VALUES(?, ?)').run(uid, Date.now())
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openStore(path, userId) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL;')
  const legacy = tableExists(db, 'records') && !hasColumn(db, 'records', 'user_id')
  if (legacy && (userId == null || userId === ''))
    throw new Problem('Для переноса дневника нужен TELEGRAM_USER_ID.')
  if (userId != null && userId !== '') migrateLegacy(db, userId)
  else db.exec(scopedSchema)
  ensureUserColumns(db)
  if (userId != null && userId !== '' && userId !== 'demo') {
    const uid = userIdOf(userId)
    const saved = db.prepare('SELECT 1 FROM records WHERE user_id=? AND type=? AND date=?').get(uid, 'accounts', '')
    if (!saved) db.prepare('INSERT INTO records VALUES (?,?,?,?,?)').run(uid, 'accounts', '', JSON.stringify(ownerAccounts()), 0)
    const zone = db.prepare('SELECT timezone FROM users WHERE id=?').get(uid)?.timezone
    if (!validZone(zone)) db.prepare('UPDATE users SET timezone=? WHERE id=?').run(process.env.TZ || 'Europe/Samara', uid)
  }
  const adminId = userId != null && userId !== '' && userId !== 'demo' ? userIdOf(userId) : null
  const goalTypes = new Set(['goals','monthGoals','yearGoals'])
  const key = (type, date) => type === 'settings' || type === 'accounts' ? '' : type === 'goals' ? monday(date) : type === 'monthGoals' ? date.slice(0,7) : type === 'yearGoals' ? date.slice(0,4) : date
  let marketQueue = Promise.resolve()
  const adminMeta = key => adminId ? db.prepare('SELECT value FROM meta WHERE user_id=? AND key=?').get(adminId, key)?.value : undefined
  const setAdminMeta = (key, value) => {
    if (!adminId) throw new Problem('Администратор не задан.')
    db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?,?)').run(adminId, key, String(value))
  }
  function guestAiLimit(fallback = defaultAiLimit) {
    const saved = Number(adminMeta('guestAiLimit'))
    return Math.max(1, Math.floor(saved || Number(fallback) || defaultAiLimit))
  }
  function setGuestAiLimit(value) {
    const cap = aiCap(value)
    setAdminMeta('guestAiLimit', cap)
    return cap
  }
  function setUserAiLimit(id, value) {
    const target = userIdOf(id)
    db.prepare('INSERT OR IGNORE INTO users(id, created) VALUES(?, ?)').run(target, Date.now())
    if (value == null || value === '') {
      db.prepare('UPDATE users SET ai_limit=NULL WHERE id=?').run(target)
      return null
    }
    const cap = aiCap(value)
    db.prepare('UPDATE users SET ai_limit=? WHERE id=?').run(cap, target)
    return cap
  }
  function touch(id, profile = {}) {
    const target = userIdOf(id)
    const existed = !!db.prepare('SELECT 1 FROM users WHERE id=?').get(target)
    db.prepare('INSERT OR IGNORE INTO users(id, created) VALUES(?, ?)').run(target, Date.now())
    const name = String(profile.name || '').trim().slice(0, 120)
    const username = String(profile.username || '').trim().replace(/^@/, '').slice(0, 64)
    db.prepare(`UPDATE users SET
      name=CASE WHEN ? != '' THEN ? ELSE name END,
      username=CASE WHEN ? != '' THEN ? ELSE username END,
      last_seen=? WHERE id=?`).run(name, name, username, username, Date.now(), target)
    return {created: !existed}
  }
  function stats(now = new Date(), fallbackLimit = defaultAiLimit) {
    const zoneName = adminId ? db.prepare('SELECT timezone FROM users WHERE id=?').get(adminId)?.timezone : null
    const zone = validZone(zoneName) ? zoneName : (process.env.TZ || 'Europe/Samara')
    const today = localDate(now, zone)
    const rows = db.prepare('SELECT id, created, timezone, ai_day, ai_count, name, username, last_seen, ai_limit FROM users ORDER BY created DESC, id DESC').all()
    const aiToday = rows.reduce((sum, row) => {
      const rowZone = validZone(row.timezone) ? row.timezone : zone
      return sum + (row.ai_day === localDate(now, rowZone) ? Number(row.ai_count) || 0 : 0)
    }, 0)
    return {
      users: rows.length,
      guests: rows.filter(row => row.id !== adminId).length,
      today: rows.filter(row => localDate(new Date(row.created), zone) === today).length,
      week: rows.filter(row => now.getTime() - Number(row.created) <= 7 * 86400000).length,
      zoned: rows.filter(row => validZone(row.timezone)).length,
      aiToday,
      guestAiLimit: guestAiLimit(fallbackLimit),
      recent: rows.slice(0, 12).map(row => ({
        id: row.id, name: row.name || '', username: row.username || '', created: row.created,
        timezone: validZone(row.timezone) ? row.timezone : '', aiLimit: row.ai_limit || null, admin: row.id === adminId
      }))
    }
  }
  function forUser(id) {
    const uid = userIdOf(id)
    db.prepare('INSERT OR IGNORE INTO users(id, created) VALUES(?, ?)').run(uid, Date.now())
    const meta = key => db.prepare('SELECT value FROM meta WHERE user_id=? AND key=?').get(uid, key)?.value
    const setMeta = (key, value) => db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?,?)').run(uid, key, String(value))
    const storedZone = () => db.prepare('SELECT timezone FROM users WHERE id=?').get(uid)?.timezone || null
    const zone = () => validZone(storedZone()) ? storedZone() : null
    const today = (now = new Date()) => localDate(now, zone())
    const clock = (now = new Date()) => localTime(now, zone())
    function setTimezone(value) {
      const tz = String(value || '').trim()
      if (!validZone(tz)) throw new Problem('Выберите часовой пояс.')
      db.prepare('UPDATE users SET timezone=? WHERE id=?').run(tz, uid)
    }
    function takeAi(fallback = defaultAiLimit) {
      if (adminId && uid === adminId) return
      const personal = db.prepare('SELECT ai_limit FROM users WHERE id=?').get(uid)?.ai_limit
      const cap = Math.max(1, Math.floor(Number(personal) || guestAiLimit(fallback)))
      const day = today()
      const changed = db.prepare(`UPDATE users SET
        ai_count = CASE WHEN ai_day = ? THEN COALESCE(ai_count, 0) + 1 ELSE 1 END,
        ai_day = ?
        WHERE id = ? AND (ai_day IS NULL OR ai_day != ? OR COALESCE(ai_count, 0) < ?)`).run(day, day, uid, day, cap)
      if (!changed.changes) throw new Problem('На сегодня лимит запросов к AI исчерпан. Попробуйте завтра.', 429)
    }
    function get(type, date) {
      const row = db.prepare('SELECT * FROM records WHERE user_id=? AND type=? AND date=?').get(uid, type, key(type,date))
      if (!row) return {value:defaults[type](),version:0}
      const value = JSON.parse(row.value)
      const merged = goalTypes.has(type) ? value : type==='accounts' ? normalizeAccounts(value) : {...defaults[type](),...value}
      if (type==='day' && Array.isArray(merged.money)) merged.money = merged.money.map(classifyMoney)
      return {value:merged,version:row.version}
    }
    function save({type, date, value, version}, estimate) {
      const data = schemas[type].parse(type==='accounts' ? normalizeAccounts(value) : value)
      const old = get(type,date)
      if (old.version !== version) throw new Problem('Данные уже изменились. Обновите экран и повторите ввод.',409)
      if (type==='day') {
        const sameMenu = JSON.stringify(menuFor(old.value))===JSON.stringify(menuFor(data))
        data.nutrition = estimate ? nutrition.parse(estimate) : sameMenu ? old.value.nutrition : null
        data.money = data.money.map(classifyMoney)
        if (data.work?.length) {
          data.hours = workHours(data)
          data.hoursLogged = true
        }
      }
      db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?,?)').run(uid, type, key(type,date), JSON.stringify(data), version+1)
      if (type==='day') {
        const accounts = get('accounts')
        const next = applyPayDelta(accounts.value, payDelta(old.value.money), payDelta(data.money))
        if (JSON.stringify(next.items) !== JSON.stringify(accounts.value.items))
          db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?,?)').run(uid, 'accounts', '', JSON.stringify(next), accounts.version+1)
      }
    }
    function records(type, start, end) {
      const rows = db.prepare('SELECT date,value FROM records WHERE user_id=? AND type=? AND date BETWEEN ? AND ? ORDER BY date').all(uid, type, start, end)
      return Object.fromEntries(rows.map(r => {
        const value = JSON.parse(r.value)
        if (type==='day' && Array.isArray(value.money)) value.money = value.money.map(classifyMoney)
        return [r.date, value]
      }))
    }
    const history = limit => db.prepare('SELECT * FROM chat WHERE user_id=? ORDER BY id DESC LIMIT ?').all(uid, limit).reverse()
    function snapshot(date) {
      const start = `${date.slice(0,7)}-01`
      const end = shift(monday(date),6)
      return {
        today: today(), date, time: clock(), zone: zone() || Intl.DateTimeFormat().resolvedOptions().timeZone,
        needsTimezone: !zone(),
        day: get('day',date), goals: get('goals',date), monthGoals: get('monthGoals',date), yearGoals: get('yearGoals',date), settings: get('settings'), accounts: get('accounts'),
        cryptoSynced: Number(meta('cryptoSync') || 0) || null,
        days: records('day','0000-01-01','9999-12-31'), weeks: records('goals',monday(start),end), history: history(30)
      }
    }
    function draft(date, value) {
      const draftId = randomUUID()
      db.prepare('DELETE FROM drafts WHERE expires<=?').run(Date.now())
      db.prepare('INSERT INTO drafts VALUES(?,?,?,?,?)').run(draftId, uid, date, JSON.stringify(action.parse(value)), Date.now()+1800000)
      return draftId
    }
    function getDraft(draftId) {
      const row = db.prepare('SELECT value FROM drafts WHERE id=? AND user_id=? AND expires>?').get(draftId, uid, Date.now())
      return row ? JSON.parse(row.value) : null
    }
    function resolve(draftId, accept, category) {
      const row = db.prepare('SELECT * FROM drafts WHERE id=? AND user_id=? AND expires>?').get(draftId, uid, Date.now())
      if (!row) throw new Problem('Запись уже обработана или истекло время подтверждения.')
      applyEntries(row.date, accept?[JSON.parse(row.value)]:[], draftId, category)
    }
    function applyEntries(date, entries, draftId, category) {
      db.exec('BEGIN IMMEDIATE')
      try {
        if (draftId && !db.prepare('DELETE FROM drafts WHERE id=? AND user_id=?').run(draftId, uid).changes)
          throw new Problem('Запись уже обработана.')
        for (const entry of entries) {
          const a = action.parse(entry)
          if (a.kind.startsWith('crypto_')) {
            const current = get('accounts')
            let applied
            try { applied = applyCrypto(current.value, a) }
            catch (e) { throw new Problem(e.message) }
            save({type:'accounts', date, value: applied.accounts, version: current.version})
            if (applied.money) {
              const day = get('day', date)
              day.value.money.push(classifyMoney(applied.money))
              save({type:'day', date, value: day.value, version: day.version})
            }
            continue
          }
          const type = a.kind === 'goal' ? 'goals' : 'day'
          const {value, version} = get(type,date)
          switch (a.kind) {
            case 'goal':
              if (value.length >= 5) throw new Problem('На этой неделе уже 5 целей.')
              value.push({text:a.text,done:false}); break
            case 'income': case 'expense': value.money.push(classifyMoney(category?{...a,category,subcategory:undefined}:a)); break
            case 'drink': value.drinks.push(a); break
            case 'smoke': value.smoking.push(a); break
            case 'water': value.water = (value.water??0)+a.amount; break
            case 'weight': case 'mood': case 'energy': case 'stress': case 'sleepQuality':
              value[a.kind] = a.amount; break
            case 'bedtime': {
              const stamp = a.time || clock()
              const target = bedtimeTargetDate(date, stamp, today(), clock())
              const current = target === date ? {value, version} : get('day', target)
              save({type:'day', date: target, value: startSleep(current.value, stamp), version: current.version})
              continue
            }
            case 'wake': Object.assign(value, finishSleep(value, a.time || clock())); break
            case 'breakfast': case 'lunch': case 'dinner':
              value.mealDetails = mealsFor(value)
              value.mealDetails[a.kind] = [value.mealDetails[a.kind],a.text].filter(Boolean).join(', ')
              break
            case 'snacks': value.snacks = [value.snacks,a.text].filter(Boolean).join(', '); break
            case 'note': value.notes = [value.notes,a.text].filter(Boolean).join('\n'); break
            case 'warmup': case 'workout': {
              const note = `${a.kind}Note`
              value[a.kind] = true
              value[note] = [value[note],a.text].filter(Boolean).join('\n')
              break
            }
            case 'work_start': Object.assign(value, startWork(value, a.time || clock())); break
            case 'work_end': Object.assign(value, finishWork(value, a.time || clock())); break
          }
          save({type,date,value,version})
        }
        db.exec('COMMIT')
      } catch (e) { db.exec('ROLLBACK'); throw e }
    }
    function csv() {
      const rows = [['Дата','Сон в окне','Приёмы пищи','Питание','Основная тренировка','Описание тренировки','Часы','Доход ₽','Расход ₽','Операции','Сигареты','Курение','Алкоголь','Заметки','Цели недели','Цели месяца','Цели года',...Object.values(mealLabels),'Зарядка','Описание зарядки']]
      rows[0].push('Заснул','Проснулся','Сон, мин','Качество сна','Вода, мл','Вес, кг','Настроение','Энергия','Стресс','Перекусы',
        '≈ ккал','≈ Белки, г','≈ Жиры, г','≈ Углеводы, г','Стики NEO','День завершён')
      const until = today()
      const days = records('day','',until)
      const weeks = records('goals','',until)
      const months = records('monthGoals','',until)
      const years = records('yearGoals','',until)
      const yes = b => b === null ? '' : b ? 'Да' : 'Нет'
      const list = entries => entries.map(e=>`${e.time} ${e.amount} ${e.text || (e.product==='neo'?'NEO':'сиг.')}${e.cost!=null?` · ${e.cost/100} ₽${e.addExpense?' (в расходах)':''}`:''}`).join('; ')
      for (const date of [...new Set([...Object.keys(days),...Object.keys(weeks)])].sort()) {
        const d = days[date]
        const goals = (weeks[monday(date)] || []).map(g => `${g.done ? '✓':'○'} ${g.text}`).join('; ')
        const monthGoals = (months[date.slice(0,7)] || []).map(g => `${g.done ? '✓':'○'} ${g.text}`).join('; ')
        const yearGoals = (years[date.slice(0,4)] || []).map(g => `${g.done ? '✓':'○'} ${g.text}`).join('; ')
        const counts = habitCounts(d)
        const cells = d ? [yes(d.sleep),d.meals||d.closed?d.meals:'',d.foodNote,yes(d.workout),d.workoutNote,d.hours,
          total(d.money,'income')/100,expenses(d)/100,
          d.money.map(e=>`${e.kind==='income'?'Доход':'Расход'} ${e.amount/100} ${e.category||''} ${e.subcategory||''} ${e.text}`).join('; '),
          counts[1],list(d.smoking),list(d.drinks),d.notes] : Array(13).fill('')
        rows.push([date,...cells,goals,monthGoals,yearGoals,...mealKeys.map(k=>d?.mealDetails?.[k]===''?'Да':d?.mealDetails?.[k]??''),
          yes(d?.warmup??null),d?.warmupNote??'',d?.bedtime,d?.wake,d&&sleepMinutes(d),d?.sleepQuality,d?.water,d?.weight,
          d?.mood,d?.energy,d?.stress,d?.snacks,d?.nutrition?.kcal,d?.nutrition?.protein,d?.nutrition?.fat,d?.nutrition?.carbs,counts[0],d?yes(!!d.closed):''])
      }
      const cell = s => `"${/^\s*[+=@-]/.test(s) ? "'" : ''}${String(s??'').replaceAll('"','""')}"`
      return '\ufeff'+rows.map(row=>row.map(cell).join(';')).join('\r\n')
    }
    async function refreshMarketNow({addresses = true, force = false} = {}) {
      const current = get('accounts')
      const age = current.value.rates?.updated ? Date.now() - Date.parse(current.value.rates.updated) : Infinity
      const watched = current.value.wallets.some(wallet => walletAddresses(wallet).length)
      const syncAge = Number(meta('cryptoSync') || 0)
      const needRates = force || age > 30 * 60 * 1000
      const needAddresses = addresses && watched && (force || Date.now() - syncAge > 10 * 60 * 1000)
      if (!needRates && !needAddresses) return current
      const next = await syncAccounts(current.value, {rates: needRates, addresses: needAddresses})
      if (JSON.stringify(next) !== JSON.stringify(current.value)) save({type:'accounts', date: today(), value: next, version: current.version})
      if (needAddresses) setMeta('cryptoSync', Date.now())
      return get('accounts')
    }
    function refreshMarket(options) {
      const next = marketQueue.then(() => refreshMarketNow(options), () => refreshMarketNow(options))
      marketQueue = next.catch(() => {})
      return next
    }
    return {userId: uid, adminId, get, save, snapshot, records, history, draft, getDraft, resolve, applyEntries, refreshMarket, csv, meta, setMeta,
      zone, today, clock, setTimezone, takeAi, needsTimezone: () => !zone(),
      log: (date,q,a) => db.prepare('INSERT INTO chat(user_id, date, question, answer) VALUES(?,?,?,?)').run(uid, date, q, a),
      forUser, touch, stats, guestAiLimit, setGuestAiLimit, setUserAiLimit,
      listUsers: () => db.prepare('SELECT id FROM users ORDER BY created, id').all().map(row => row.id),
      close: () => db.close()}
  }
  const close = () => db.close()
  const listUsers = () => db.prepare('SELECT id FROM users ORDER BY created, id').all().map(row => row.id)
  if (userId == null || userId === '') return {forUser, listUsers, touch, stats, guestAiLimit, setGuestAiLimit, setUserAiLimit, close}
  const user = forUser(userId)
  user.listUsers = listUsers
  return user
}
