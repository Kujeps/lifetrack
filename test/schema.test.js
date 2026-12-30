import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../store.js'
import { defaultAccounts, localDate, monday } from '../shared.js'

const date = localDate()
const owner = '123'
const other = '456'

function legacyFile() {
  const dir = mkdtempSync(join(tmpdir(), 'life-'))
  const path = join(dir, 'life.sqlite')
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE records(type TEXT, date TEXT, value TEXT, version INTEGER, PRIMARY KEY(type,date));
    CREATE TABLE chat(id INTEGER PRIMARY KEY, date TEXT, question TEXT, answer TEXT);
    CREATE TABLE drafts(id TEXT PRIMARY KEY, date TEXT, value TEXT, expires INTEGER);
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);`)
  const day = {sleep:true, meals:1, foodNote:'каша', workout:null, workoutNote:'', hours:0, money:[{kind:'expense',amount:45000,text:'продукты'}], drinks:[], smoking:[], notes:'утро'}
  const accounts = defaultAccounts()
  accounts.items = accounts.items.map(item => item.id==='cash' ? {...item, balance:150000} : item.id==='card' ? {...item, balance:250000} : item)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('day', date, JSON.stringify(day), 3)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('accounts', '', JSON.stringify(accounts), 2)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('settings', '', JSON.stringify({enabled:true,time:'21:30',weekly:true}), 1)
  db.prepare('INSERT INTO records VALUES (?,?,?,?)').run('goals', monday(date), JSON.stringify([{text:'Прогулка',done:false}]), 1)
  db.prepare('INSERT INTO chat(date,question,answer) VALUES(?,?,?)').run(date, 'как день?', 'нормально')
  db.prepare('INSERT INTO drafts VALUES(?,?,?,?)').run('draft-1', date, JSON.stringify({kind:'water',amount:250}), Date.now()+1800000)
  db.prepare('INSERT INTO meta VALUES(?,?)').run('offset', '42')
  db.prepare('INSERT INTO meta VALUES(?,?)').run('iphoneHash', 'abc')
  db.prepare('INSERT INTO meta VALUES(?,?)').run('cryptoSync', '1000')
  db.close()
  return path
}

test('Старый дневник владельца переносится на TELEGRAM_USER_ID без потери данных', t => {
  const path = legacyFile()
  const store = openStore(path, owner)
  assert.equal(store.userId, owner)
  assert.equal(store.get('day', date).version, 3)
  assert.equal(store.get('day', date).value.notes, 'утро')
  assert.equal(store.get('day', date).value.money[0].amount, 45000)
  assert.equal(store.get('accounts').value.items.find(item => item.id==='cash').balance, 150000)
  assert.equal(store.get('accounts').value.items.find(item => item.id==='card').balance, 250000)
  assert.equal(store.get('accounts').value.wallets.some(wallet => wallet.id==='bybit'), true)
  assert.equal(store.get('settings').value.time, '21:30')
  assert.equal(store.get('goals', date).value[0].text, 'Прогулка')
  assert.equal(store.history(5)[0].answer, 'нормально')
  assert.equal(store.getDraft('draft-1').amount, 250)
  assert.equal(store.meta('offset'), '42')
  assert.equal(store.meta('iphoneHash'), 'abc')
  assert.equal(store.snapshot(date).cryptoSynced, 1000)
  assert.match(store.csv(), /продукты/)
  store.close()
  const again = openStore(path, owner)
  t.after(() => again.close())
  assert.equal(again.get('day', date).value.notes, 'утро')
  assert.equal(again.get('accounts').version, 2)
  const db = new DatabaseSync(path)
  assert.equal(db.prepare('SELECT id FROM users WHERE id=?').get(owner).id, owner)
  assert.equal(db.prepare('SELECT user_id FROM records WHERE type=?').get('day').user_id, owner)
  db.close()
})

test('Чужой пользователь не видит записи, чат, черновики и метки владельца', t => {
  const path = legacyFile()
  const root = openStore(path, owner)
  t.after(() => root.close())
  const stranger = root.forUser(other)
  assert.equal(stranger.get('day', date).version, 0)
  assert.equal(stranger.get('accounts').version, 0)
  assert.deepEqual(stranger.history(5), [])
  assert.equal(stranger.getDraft('draft-1'), null)
  assert.equal(stranger.meta('offset'), undefined)
  assert.equal(stranger.meta('iphoneHash'), undefined)
  stranger.save({type:'day', date, version:0, value:{...stranger.get('day', date).value, notes:'чужое'}})
  stranger.log(date, 'вопрос', 'ответ')
  stranger.setMeta('offset', '99')
  const draftId = stranger.draft(date, {kind:'note', text:'чужой черновик'})
  assert.equal(root.get('day', date).value.notes, 'утро')
  assert.equal(root.history(5)[0].answer, 'нормально')
  assert.equal(root.meta('offset'), '42')
  assert.equal(root.getDraft(draftId), null)
  assert.throws(() => root.resolve(draftId, true))
  stranger.applyEntries(date, [{kind:'water', amount:250}])
  assert.equal(root.get('day', date).value.water, null)
  assert.equal(stranger.get('day', date).value.water, 250)
  assert.doesNotMatch(root.csv(), /чужое/)
  assert.match(stranger.csv(), /чужое/)
})

test('Открытие без TELEGRAM_USER_ID не трогает старую базу', () => {
  const path = legacyFile()
  assert.throws(() => openStore(path), /TELEGRAM_USER_ID/)
  const db = new DatabaseSync(path)
  assert.equal(JSON.parse(db.prepare('SELECT value FROM records WHERE type=?').get('day').value).notes, 'утро')
  db.close()
})
