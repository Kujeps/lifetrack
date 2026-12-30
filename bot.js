import { setTimeout as wait } from 'node:timers/promises'
import { readFile } from 'node:fs/promises'
import { activities, feelings, financeCatalog, financeQuestion, localDate, localTime, localWeekday, mealLabels, missing, monday, payLabels, products, prompts } from './shared.js'
import { Problem } from './store.js'
import { createCoach } from './ai.js'

export const startGuide = `Привет! Это «Жизнь» — твой личный дневник.

Дневник: сон, еда, вода, тренировки, работа и заметки за день.
Голос: пришли голосовое или текст, например «Потратил 450 на продукты». Я покажу запись для подтверждения.
Финансы: доходы, расходы и счета.
Цели: на неделю, месяц и год.
AI: разбор дня и вопросы коучу.

Эти данные видишь только ты.

Открой трекер и при первом входе выбери часовой пояс. Его можно сменить позже в настройках.`
export const adminGuide = `${startGuide}

Админ: /stats — статистика, /limit — лимит AI для пользователей, /broadcast текст — рассылка.`
const commands = {
  start:'Открыть трекер', ai:'Разбор дня или вопрос коучу', week:'Цели недели, месяца и года',
  review:'Разбор недели', plan:'План на день', work:'Идеи для дохода', habits:'Поддержка отказа', export:'Скачать CSV',
  iphone:'Установить команду для кнопки действия'
}
const adminCommands = {
  ...commands, stats:'Статистика бота', limit:'Лимит AI для пользователей', broadcast:'Рассылка пользователям'
}
export function personName(from = {}) {
  return [from.first_name, from.last_name].filter(Boolean).join(' ').trim()
}
function personLine(row) {
  const name = row.name || 'без имени'
  const nick = row.username ? ` @${row.username}` : ''
  return `${name}${nick} · ${row.id}`
}
const kinds = {income:'Доход',expense:'Расход',drink:'Алкоголь',goal:'Цель',...activities,note:'Заметка',
  crypto_income:'Криптопоступление',crypto_transfer:'Криптоперевод',crypto_trade:'Покупка монеты',
  crypto_address:'Адрес кошелька',crypto_sync:'Сверка крипты',
  work_start:'Начал работу',work_end:'Закончил работу',
  ...feelings,...mealLabels,snacks:'Перекусы',water:'Вода',weight:'Вес',sleepQuality:'Качество сна',bedtime:'Заснул',wake:'Проснулся'}
export function describe(a) {
  if (a.kind==='crypto_income') return `Криптопоступление: ${a.amount} ${a.asset} → ${a.wallet}`
  if (a.kind==='crypto_transfer') return `Криптоперевод: ${a.all ? 'все ' : ''}${a.amount || ''} ${a.asset} ${a.from} → ${a.to}`.replace(/\s+/g,' ')
  if (a.kind==='crypto_trade') return `Покупка ${a.asset}: ${[a.spend && `${a.spend} ${a.spendAsset}`, a.amount && `${a.amount} ${a.asset}`].filter(Boolean).join(' → ')} на ${a.wallet}`
  if (a.kind==='crypto_address') return `Адрес кошелька: ${a.wallet} · ${a.address}`
  if (a.kind==='crypto_sync') return 'Сверка криптосчетов по адресам и курсу'
  const money = ['expense','income'].includes(a.kind)
  const name = a.kind==='smoke'?products[a.product??'cigarette']:kinds[a.kind]
  const cost = a.kind==='drink' && a.cost!=null && `${a.cost/100} ₽ (${a.addExpense?'добавлю в расход':'без списания'})`
  const group = money && a.category ? `${a.category}${a.subcategory?' / '+a.subcategory:''}` : ''
  const purse = money && a.account ? `${a.kind==='income'?'на':'с'} ${payLabels[a.account] || a.account}` : ''
  return [name+':',money ? `${a.amount/100} ₽` : a.amount, {water:'мл',weight:'кг'}[a.kind],a.text,group,purse,a.time,cost].filter(Boolean).join(' ')
}
export function createBot(store, coach, config) {
  const owner = Number(config.TELEGRAM_USER_ID)
  const isAdmin = id => String(id) === String(owner)
  const base = `https://api.telegram.org/bot${config.BOT_TOKEN}/`
  const open = {text:'Открыть трекер',get web_app(){return {url:config.WEBAPP_URL}}}
  const keyboard = {inline_keyboard:[[open]]}
  const limitFallback = () => config.AI_DAILY_LIMIT || undefined
  async function call(method, params = {}) {
    const data = params instanceof FormData ? {body:params} :
      {headers:{'Content-Type':'application/json'},body:JSON.stringify(params)}
    const response = await fetch(base+method,{method:'POST',signal:AbortSignal.timeout(40000),...data})
    if (!response.ok) throw new Problem(`Telegram: ${method} (${response.status})`,502)
    return (await response.json()).result
  }
  const coachFor = userStore => !store.userId || userStore.userId === store.userId ? coach : createCoach(userStore, config)
  function session(userStore, chatId) {
    const userCoach = coachFor(userStore)
    const send = (text,reply_markup) => call('sendMessage',{chat_id:chatId,text,reply_markup})
    const allDays = () => userStore.records('day','0000-01-01','9999-12-31')
    async function replyFinance(date, text) {
      const answer = financeQuestion(text, allDays(), date)
      if (!answer) return false
      userStore.log(date, text, answer)
      await send(answer, keyboard)
      return true
    }
    async function respond(date,question) {
      if (await replyFinance(date, question)) return
      const answer = await userCoach.ask(date,question)
      for (let i=0;i<answer.length;i+=3900) await send(answer.slice(i,i+3900))
    }
    async function propose(date,transcript,values) {
      if (!values.length) return respond(date,transcript)
      for(const [i,value] of values.entries()) {
        const id = userStore.draft(date,value)
        const buttons = [[{text:'Записать',callback_data:`save:${id}`},{text:'Отмена',callback_data:`cancel:${id}`}]]
        if(value.kind==='expense' || value.kind==='income') {
          const list = Object.keys(financeCatalog[value.kind])
          for (let start=0; start<list.length; start+=3)
            buttons.push(list.slice(start,start+3).map((text,j)=>({text,callback_data:`cat${start+j}:${id}`})))
        }
        const hint = value.kind==='expense' || value.kind==='income' ? '\nКатегория уже подобрана. Можно выбрать другую кнопкой ниже.' : ''
        const source = i===0 ? `«${transcript.slice(0,1000)}»\n\n` : ''
        await send(`${source}${date} · ${i+1}/${values.length}\n${describe(value)}\nЗаписать?${hint}`,{inline_keyboard:buttons})
      }
    }
    async function exportFile() {
      const form = new FormData()
      form.set('chat_id',String(chatId))
      form.set('document',new Blob([userStore.csv()],{type:'text/csv'}),`life-${userStore.today?.() || localDate()}.csv`)
      await call('sendDocument',form)
    }
    async function sendShortcut() {
      const bytes = await readFile(new URL('./iphone/Жизнь.shortcut',import.meta.url))
      const form = new FormData()
      form.set('chat_id',String(chatId))
      form.set('document',new Blob([bytes],{type:'application/octet-stream'}),'Жизнь.shortcut')
      form.set('caption',`1. Открой трекер → Настройки → Кнопка действия. Создай и скопируй подключение.
2. Открой файл на iPhone и вставь строку при добавлении команды. Если файл не открылся, сохрани в «Файлы» → «На iPhone» и открой оттуда.
3. Настройки iPhone → Кнопка действия → Быстрые команды → Жизнь.

Удерживай кнопку и выбери «Голосом» или «Текстом». Говори до конца фразы и нажми стоп. В окне «Распознано» нажми «Да, отправить» или «Изменить». Потом проверь запись и нажми OK. Не пересылай настроенную команду.`)
      form.set('reply_markup',JSON.stringify(keyboard))
      return call('sendDocument',form)
    }
    return {userStore, userCoach, send, replyFinance, respond, propose, exportFile, sendShortcut}
  }
  async function exportFile(chatId = owner, userStore = store) {
    return session(userStore, Number(chatId) || chatId).exportFile()
  }
  function statsText() {
    const data = store.stats ? store.stats(new Date(), limitFallback()) : {users:1, guests:0, today:0, week:0, zoned:0, aiToday:0, guestAiLimit:40, recent:[]}
    const recent = data.recent.map(row => `${row.admin ? 'админ · ' : ''}${personLine(row)}${row.timezone ? ` · ${row.timezone}` : ''}${row.aiLimit ? ` · лимит ${row.aiLimit}` : ''}`).join('\n')
    return [`Пользователи: ${data.users}`, `Из них гости: ${data.guests}`, `Новые сегодня: ${data.today}`, `Новые за 7 дней: ${data.week}`,
      `Выбрали пояс: ${data.zoned}`, `Запросов AI сегодня: ${data.aiToday}`, `Лимит AI для пользователей: ${data.guestAiLimit} в день`,
      'Администратор без дневного лимита.', recent && `Недавние:\n${recent}`].filter(Boolean).join('\n')
  }
  async function notifyJoin(fromId, profile) {
    if (!store.forUser || isAdmin(fromId)) return
    const userStore = store.forUser(String(fromId))
    if (userStore.meta('joinNotified') === '1') return
    const total = store.listUsers ? store.listUsers().length : 1
    const nick = profile.username ? ` @${profile.username}` : ''
    await call('sendMessage',{chat_id:owner, text:`Новый пользователь бота\n${profile.name || 'без имени'}${nick}\nID: ${fromId}\nВсего пользователей: ${total}`})
    userStore.setMeta('joinNotified', '1')
  }
  async function sendBroadcast(text) {
    const ids = (store.listUsers ? store.listUsers() : [String(owner)]).filter(id => /^\d+$/.test(id) && !isAdmin(id))
    let sent = 0, failed = 0
    for (const id of ids) {
      try {
        await call('sendMessage',{chat_id:Number(id), text, reply_markup:keyboard})
        sent++
      } catch { failed++ }
      await wait(40)
    }
    return {sent, failed, total: ids.length}
  }
  async function handle(update) {
    const cb = update.callback_query
    const msg = cb?.message ?? update.message
    const from = (cb || msg)?.from
    const fromId = from?.id
    if (msg?.chat?.type !== 'private' || !fromId || msg.chat.id !== fromId) return
    const profile = {name: personName(from), username: from.username || ''}
    store.touch?.(String(fromId), profile)
    const userStore = store.forUser ? store.forUser(String(fromId)) : store
    const {userCoach, send, replyFinance, respond, propose, exportFile: exportOwn, sendShortcut} = session(userStore, fromId)
    await notifyJoin(fromId, profile).catch(()=>{})
    if (cb) {
      const [mode,id] = cb.data.split(':')
      await call('answerCallbackQuery',{callback_query_id:cb.id})
      if (mode === 'bcast') {
        if (!isAdmin(fromId)) return send('Эта команда только для администратора.')
        const text = store.meta('broadcast')
        store.setMeta('broadcast', '')
        if (id !== 'yes' || !text) return call('editMessageText',{chat_id:fromId, message_id:msg.message_id, text:'Рассылка отменена.'})
        const result = await sendBroadcast(text)
        return call('editMessageText',{chat_id:fromId, message_id:msg.message_id,
          text:`Рассылка завершена. Доставлено: ${result.sent} из ${result.total}.${result.failed ? ` Не доставлено: ${result.failed}.` : ''}`})
      }
      const draft = userStore.getDraft(id)
      const list = Object.keys(financeCatalog[draft?.kind] || financeCatalog.expense)
      const category = /^cat\d+$/.test(mode) ? list[Number(mode.slice(3))] : undefined
      const accepted = mode === 'save' || !!category
      if (accepted && draft?.kind === 'crypto_trade') await userStore.refreshMarket({addresses:false, force:true}).catch(()=>{})
      userStore.resolve(id,accepted,category)
      let note = ''
      if (accepted && draft?.kind?.startsWith('crypto_')) {
        try { await userStore.refreshMarket({addresses: draft.kind==='crypto_sync' || draft.kind==='crypto_address', force:true}) }
        catch (error) { note = `\n${error.message || 'Не удалось сверить баланс.'}` }
      }
      if (accepted && draft?.kind === 'crypto_trade') {
        const wallet = userStore.get('accounts').value.wallets.find(item => item.id === draft.wallet || item.name.toLowerCase() === String(draft.wallet).toLowerCase())
        const coin = wallet?.coins.find(item => item.asset === draft.asset)
        if (coin) note += `\nНа ${wallet.name}: ${coin.amount} ${draft.asset}. Если конвертация дала другое количество, напишите: купил ${draft.asset} на ${draft.spend || 'сумму'} получил точное число.`
      }
      return call('editMessageText',{chat_id:fromId,message_id:msg.message_id,
        text:`${msg.text.split('\nЗаписать?')[0]}\n\n${accepted?'✓ Записано':'Отменено'}${category?' · '+category:''}${note}`})
    }
    const zone = userStore.zone?.()
    const date = localDate(new Date(), zone)
    if (msg.voice) {
      if (msg.voice.duration > 120 || msg.voice.file_size > 8e6) return send('Отправьте голосовое до двух минут и 8 МБ.')
      const {file_path} = await call('getFile',{file_id:msg.voice.file_id})
      const res = await fetch(`https://api.telegram.org/file/bot${config.BOT_TOKEN}/${file_path}`,{signal:AbortSignal.timeout(20000)})
      if (!res.ok) throw new Problem('Не удалось загрузить голосовое.')
      const spoken = new Date(msg.date*1000)
      const audio = Buffer.from(await res.arrayBuffer())
      const transcript = await userCoach.hear(audio)
      if (await replyFinance(localDate(spoken, zone), transcript)) return
      return propose(localDate(spoken, zone),transcript,await userCoach.parseEntries(transcript,localTime(spoken, zone)))
    }
    if (!msg.text) return send('Пришлите текст или голосовое сообщение.',keyboard)
    const [cmd,...rest] = msg.text.trim().split(/\s+/)
    switch(cmd) {
      case '/start': return send(isAdmin(fromId) ? adminGuide : startGuide, keyboard)
      case '/stats':
        if (!isAdmin(fromId)) return send('Эта команда только для администратора.')
        return send(statsText(), keyboard)
      case '/limit': {
        if (!isAdmin(fromId)) return send('Эта команда только для администратора.')
        if (!rest.length) return send(`Лимит AI для пользователей: ${store.guestAiLimit?.(limitFallback()) || 40} в день.\nАдминистратор без дневного лимита.\nЧтобы изменить общий лимит: /limit 25\nЧтобы задать лимит одному человеку: /limit ID 10\nЧтобы вернуть человеку общий лимит: /limit ID default`, keyboard)
        if (rest.length === 1) {
          const cap = store.setGuestAiLimit(rest[0])
          return send(`Лимит AI для пользователей: ${cap} в день.`, keyboard)
        }
        const cap = rest[1] === 'default' ? store.setUserAiLimit(rest[0], null) : store.setUserAiLimit(rest[0], rest[1])
        return send(cap == null ? `Для ${rest[0]} снова действует общий лимит.` : `Для ${rest[0]} лимит AI: ${cap} в день.`, keyboard)
      }
      case '/broadcast': {
        if (!isAdmin(fromId)) return send('Эта команда только для администратора.')
        const text = rest.join(' ').trim()
        if (!text) return send('Напишите текст рассылки: /broadcast Привет', keyboard)
        if (text.length > 3500) return send('Текст рассылки слишком длинный.', keyboard)
        store.setMeta('broadcast', text)
        const guests = (store.listUsers ? store.listUsers() : []).filter(id => !isAdmin(id)).length
        return send(`Отправить это сообщение ${guests} пользователям?\n\n${text}`, {inline_keyboard:[[{text:'Отправить', callback_data:'bcast:yes'},{text:'Отмена', callback_data:'bcast:no'}]]})
      }
      case '/week': {
        const block = (title, list) => `${title}\n`+(list.map(g=>`${g.done?'✓':'○'} ${g.text}`).join('\n') || 'Пока нет целей.')
        return send([block('Цели недели', userStore.get('goals',date).value), block('Цели месяца', userStore.get('monthGoals',date).value), block('Цели года', userStore.get('yearGoals',date).value)].join('\n\n'),keyboard)
      }
      case '/export': return exportOwn()
      case '/iphone': return sendShortcut()
    }
    if (!cmd.startsWith('/')) {
      const sent = msg.date ? new Date(msg.date*1000) : new Date()
      if (await replyFinance(localDate(sent, zone), msg.text)) return
      return propose(localDate(sent, zone),msg.text,await userCoach.parseEntries(msg.text,localTime(sent, zone)))
    }
    const q = cmd === '/ai' ? rest.join(' ') || prompts.day :
      ({'/review':prompts.week,'/work':prompts.work,'/plan':prompts.plan,'/habits':prompts.habits})[cmd] || msg.text
    return respond(date,q)
  }
  let notifying = false
  const people = () => store.listUsers ? store.listUsers() : [String(owner)]
  async function remindUser(userStore, now) {
    const chatId = /^\d+$/.test(userStore.userId) ? Number(userStore.userId) : userStore.userId
    const {send, respond} = session(userStore, chatId)
    const {enabled,time,weekly} = userStore.get('settings').value
    const zone = userStore.zone?.()
    const date = localDate(now, zone)
    if (enabled && localTime(now, zone)===time && userStore.meta('reminded') !== date) {
      const items = missing(userStore.get('day',date).value)
      if(items.length) await send(`Заполни день 🌅 Осталось: ${items.join(', ')}.`,keyboard)
      userStore.setMeta('reminded',date)
    }
    if (userStore.get('accounts').value.wallets.some(wallet => wallet.address || wallet.addresses?.length))
      await userStore.refreshMarket().catch(()=>{})
    if (weekly && localWeekday(now, zone)===0 && localTime(now, zone)>='22:00' && userStore.meta('weekly')!==date) {
      const hasData = Object.keys(userStore.records('day',monday(date),date)).length>0
      if (!hasData || !config.OPENROUTER_API_KEY) return
      userStore.setMeta('weekly',date)
      try { await respond(date,prompts.week) }
      catch { await send('Не удалось получить итоги недели. Повтори командой /review.',keyboard) }
    }
  }
  async function remind(now = new Date()) {
    if(notifying) return
    notifying=true
    try {
      for (const id of people()) {
        const userStore = store.forUser ? store.forUser(id) : store
        await remindUser(userStore, now)
      }
    } finally { notifying=false }
  }
  async function syncCrypto() {
    for (const id of people()) {
      const userStore = store.forUser ? store.forUser(id) : store
      await userStore.refreshMarket().catch(()=>{})
    }
  }
  const refreshMenu = () => call('setChatMenuButton',{menu_button:{type:'web_app',...open}})
  async function start() {
    const bot = await call('getMe')
    if ((await call('getWebhookInfo')).url) throw new Problem('У бота уже настроен webhook. Остановите прежнюю интеграцию.')
    await call('setMyCommands',{commands:Object.entries(commands).map(([command,description])=>({command,description}))})
    await call('setMyCommands',{commands:Object.entries(adminCommands).map(([command,description])=>({command,description})), scope:{type:'chat', chat_id:owner}})
    await refreshMenu()
    console.log('Telegram: https://t.me/'+bot.username)
    setInterval(()=>remind().catch(()=>console.warn('Напоминание не доставлено')),30000)
    for (;;) {
      try {
        const updates = await call('getUpdates',{offset:Number(store.meta('offset') || 0),timeout:25,allowed_updates:['message','callback_query']})
        for (const update of updates) {
          try { await handle(update) }
          catch (e) {
            const chatId = (update.callback_query?.from ?? update.message?.from)?.id
            if (chatId) await call('sendMessage',{chat_id:chatId,text:e instanceof Problem ? e.message : 'Ошибка обработки. Повторите запрос или проверьте настройки.'}).catch(()=>{})
          }
          store.setMeta('offset',update.update_id+1)
        }
      } catch(e) {
        console.warn(e instanceof Problem ? e.message : 'Нет связи с Telegram')
        await wait(5000)
      }
    }
  }
  return {start,exportFile,handle,remind,syncCrypto,refreshMenu,notifyJoin,statsText}
}
