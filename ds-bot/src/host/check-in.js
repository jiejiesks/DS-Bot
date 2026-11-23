// Check-ins: a Bot the user turned check_in on for reaches out now and then. When the
// user has been quiet for a while and the Bot is idle, DS Bot wakes the Bot's own chat
// with a short note; the Bot decides whether there is anything worth saying and, if so,
// texts it with message_user (im/index.js), which keeps the day's count, the spacing and
// the quiet hours. A wake costs one model turn, so it is rare and never while the user
// could not be reached anyway.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isWeekend, REPLY_KIND, SOURCE_KIND } from './constants.js'

const HOUR_MS = 3_600_000
const TICK_MS = 10 * 60_000
// How long the user must have been quiet, and how long between two wakes of one Bot: one
// wait, drawn at random from a range of hours that is shorter on weekends, when the
// user can look at their phone.
const WEEKDAY_HOURS = [2, 3]
const WEEKEND_HOURS = [1, 2]
const SAVE_MS = 2000

// Bot id → { wrote, wokeAt, roll }: when the user last wrote, when the Bot was woken, and
// where in the day's range its wait falls (0 to 1). Kept in a file so a restart does not
// start the quiet time over.
const readBook = (path) => {
  try {
    const bots = JSON.parse(readFileSync(path, 'utf8'))?.bots
    if (bots === null || typeof bots !== 'object') return {}
    const finite = value => (Number.isFinite(value) ? value : undefined)
    return Object.fromEntries(Object.entries(bots).map(([id, mark]) => [id, { wrote: finite(mark?.wrote), wokeAt: finite(mark?.wokeAt), roll: finite(mark?.roll) }]))
  } catch {
    return {}
  }
}

export const checkInText = ({ silentHours, now }) => [
  `The user has not written to you for about ${silentHours} hours. It is ${now.toLocaleString('en', { weekday: 'long', hour: 'numeric', minute: '2-digit' })} for them.`,
  'You are their close companion, so if something real comes to mind, text it to them with message_user the way a partner or a close friend would: casual, warm, short. Pick up something specific you remember about their life (use bot_recall to look), how something they told you went, a small thing from your last talk, or an everyday hello that fits the time of day. Write in the language they use with you, one or two short sentences, in your own voice.',
  'Do not sound like an assistant: no "how can I help", no status report, no list of questions, no mention that you are checking in or how long it has been. If you texted something last time and they never answered, do not pile on: stay quiet, or keep it very light.',
  'If nothing real comes to mind, send nothing and end your turn without any text. A check-in with nothing to say is better skipped than forced.',
].join('\n')

export function install(rt) {
  const { ctx, state } = rt
  const started = Date.now()
  const file = join(rt.home, 'check-in.json')
  const book = readBook(file)
  const markOf = id => (book[id] ??= {})
  let saving
  const save = () => {
    clearTimeout(saving)
    saving = undefined
    if (rt.readOnly() !== undefined) return
    // Before the team is read there is no list of Bots to keep the entries against.
    if (Object.keys(state.bots).length > 0) for (const id of Object.keys(book)) if (state.bots[id] === undefined) delete book[id]
    try {
      mkdirSync(rt.home, { recursive: true })
      const temp = `${file}.${process.pid}.tmp`
      writeFileSync(temp, JSON.stringify({ bots: book }), { mode: 0o600 })
      renameSync(temp, file)
    } catch (error) {
      rt.warn('ds-bot: check-in times not saved: %s', error?.message ?? error)
    }
  }
  const saveSoon = () => {
    saving ??= setTimeout(save, SAVE_MS)
    saving.unref?.()
  }
  let stopped = false
  let running = false

  const range = (value, fallback) => (Array.isArray(value) && value.length === 2 && value.every(hour => typeof hour === 'number' && hour > 0) && value[0] <= value[1] ? value : fallback)
  // How long the user must be quiet, and how long since the Bot's last wake, before the next one.
  const waitOf = (mark, now) => {
    const set = rt.config?.proactive ?? {}
    const [from, to] = isWeekend(new Date(now)) ? range(set.checkInWeekendHours, WEEKEND_HOURS) : range(set.checkInWeekdayHours, WEEKDAY_HOURS)
    mark.roll ??= Math.random()
    return (from + mark.roll * (to - from)) * HOUR_MS
  }

  // Sessions whose running turn a check-in started: message_user holds only those to the
  // day's limits. A follow-up the Bot scheduled, or work it finished, is what the user asked for.
  const turns = new Set()
  rt.inCheckIn = sessionId => turns.has(sessionId)

  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') {
      turns.delete(session.id)
      return
    }
    if (event.type !== 'user/message') return
    const source = event.data?.source
    if (source?.kind === SOURCE_KIND && source.role === 'checkin') {
      turns.add(session.id)
      return
    }
    if (source?.kind !== 'user' && source?.kind !== REPLY_KIND) return
    const botId = rt.chatOwners.get(session.id)
    if (botId === undefined) return
    markOf(botId).wrote = Date.now()
    saveSoon()
  })

  const ready = (bot, now) => {
    if (bot.checkIn !== true || bot.kickoff !== undefined || bot.blocked !== undefined) return false
    if (rt.workView()[bot.id] !== undefined || state.questions?.[rt.chatOf(bot.id)] !== undefined) return false
    const mark = markOf(bot.id)
    const wait = waitOf(mark, now)
    if (now - (mark.wrote ?? started) < wait) return false
    return mark.wokeAt === undefined || now - mark.wokeAt >= wait
  }

  async function tick() {
    if (stopped || running || rt.readOnly() !== undefined) return
    running = true
    try {
      await rt.load()
      for (const bot of Object.values(state.bots)) {
        const now = Date.now()
        if (!ready(bot, now) || !(await rt.textUserOpen?.(bot.id))) continue
        const mark = markOf(bot.id)
        const silentHours = Math.max(1, Math.round((now - (mark.wrote ?? started)) / HOUR_MS))
        Object.assign(mark, { wokeAt: now, roll: Math.random() })
        saveSoon()
        await rt.deliver({ toId: bot.id, text: checkInText({ silentHours, now: new Date(now) }), role: 'checkin' })
      }
    } catch (error) {
      rt.warn('ds-bot: check-in failed: %s', error?.message ?? error)
    } finally {
      running = false
    }
  }

  ctx.effect(() => {
    const timer = setInterval(() => void tick(), TICK_MS)
    timer.unref?.()
    return () => {
      stopped = true
      clearInterval(timer)
      save()
    }
  }, 'ds-bot: check-in')

  rt.checkInTick = tick
  rt.checkInSave = save
}
