import type { DayEntry, Decision, Fields, Goal, Habit, HabitLog, MeasureLog, Moment, MomentType, Photo } from './types'
import { addDays, daysBetween, format, lastDays, monthOf, monthStart, weekStart } from './dates'

export const inSeason = (h: Pick<Habit, 'season'>, date: string) =>
  h.season.length === 0 || h.season.includes(monthOf(date))
export const isVisible = (h: Habit, date: string) => !h.deleted && h.status === 'active' && inSeason(h, date)

/** Activities are only tracked; habits are something to build, with a target. Both are stored as habits. */
export const isActivity = (h: Pick<Habit, 'mode'>) => h.mode === 'record'
export const grouped = (all: Habit[]): [string, Habit[]][] =>
  ([['Habits', all.filter(h => !isActivity(h))], ['Activities', all.filter(isActivity)]] as [string, Habit[]][]).filter(g => g[1].length)

const sum = (logs: HabitLog[]) => Math.round(logs.reduce((a, l) => a + (l.amount ?? 0), 0) * 100) / 100
const days = (logs: HabitLog[]) => new Set(logs.map(l => l.date)).size

const samePeriod = (h: Habit, a: string, b: string) =>
  h.target_period === 'week' ? weekStart(a) === weekStart(b) : monthStart(a) === monthStart(b)

/** Progress in the week or month that contains a date, up to today. Several logs on one day count as one day; amounts add up. */
export function progress(h: Habit, logs: HabitLog[], date: string, now = date) {
  const own = logs.filter(l => !l.deleted && l.habit_id === h.id && l.date <= now && samePeriod(h, l.date, date))
  const byAmount = h.kind === 'amount' && h.target_type === 'amount'
  return { done: byAmount ? sum(own) : days(own), target: h.target_value, unit: byAmount ? h.unit : '' }
}

export function summary(h: Habit, logs: HabitLog[], date: string, now = date): string {
  if (h.mode === 'target') {
    const p = progress(h, logs, date, now)
    return `${num(p.done)} of ${num(p.target)}${p.unit ? ' ' + p.unit : ''} ${samePeriod(h, date, now) ? 'this' : 'that'} ${h.target_period}`
  }
  const week = lastDays(date, 7)
  const n = days(logs.filter(l => !l.deleted && l.habit_id === h.id && week.includes(l.date)))
  return date === now ? `${n} of the last 7 days` : `${n} of 7 days up to then`
}
export const num = (n: number) => String(Math.round(n * 100) / 100)

/** After 2 or more empty days, returns a key identifying that gap, so it is offered only once. */
export function gapKey(rows: { deleted: boolean; date: string }[], now: string): string | null {
  const before = rows.filter(r => !r.deleted && r.date < now).map(r => r.date).sort()
  const last = before.at(-1)
  return last && daysBetween(last, now) - 1 >= 2 ? last : null
}

export function parseAmount(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null
}

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
/** Picks the emojis out of any text, keeping combined ones such as families and flags whole. */
export const emojisIn = (text: string) =>
  [...graphemes.segment(text)].map(s => s.segment).filter(s => /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20e3/u.test(s))
/** Faces only, from happy to rough. The five mood faces are left out. */
export const defaultVibes = [
  '😊', '🥰', '😍', '🤩', '🥳', '😂', '🤣', '😎', '😇', '🤗', '😌', '😋',
  '😏', '🤪', '🤓', '🤔', '😮', '😳', '🫠', '🙄', '😬', '😴', '🥱', '😶',
  '😔', '😢', '😭', '🥺', '😟', '😰', '😱', '😤', '😡', '😖', '😩', '😫',
  '🤯', '😵‍💫', '🥴', '🤒', '🤢', '😑',
]

export const blankHabit: Fields<Habit> = {
  name: '', icon: '⭐', color: 'teal', sort_order: 0, kind: 'tick', unit: '', usual_amount: null,
  mode: 'target', target_type: 'days', target_value: 3, target_period: 'week', season: [], status: 'active',
}
export const starters: (Fields<Habit> & { id: string })[] = [
  { ...blankHabit, id: 'starter-exercise', name: 'Exercise', icon: '💪', color: 'coral', sort_order: 0 },
  { ...blankHabit, id: 'starter-walk', name: 'Walk', icon: '🚶', color: 'green', sort_order: 1, season: [5, 6, 7, 8, 9] },
  { ...blankHabit, id: 'starter-meditation', name: 'Meditation', icon: '🧘', color: 'violet', sort_order: 2 },
]

export const starterTypes: (Fields<MomentType> & { id: string })[] = ([
  ['football', 'Football match', '⚽', 'green'], ['concert', 'Concert', '🎶', 'violet'], ['trip', 'Trip', '🧳', 'blue'],
  ['food', 'Food and drink', '🍽️', 'orange'], ['friends', 'Friends and family', '💛', 'pink'], ['other', 'Other', '✨', 'teal'],
] as const).map(([id, name, icon, color], sort_order) => ({ id: 'starter-' + id, name, icon, color, sort_order }))

/** Lower case without diacritics, so "behal" finds "běhal". */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export interface Filter { text: string; type: string; tag: string; person: string; year: string }
export const noFilter: Filter = { text: '', type: '', tag: '', person: '', year: '' }
export interface Day { date: string; moments: Moment[]; entry?: DayEntry; logs: HabitLog[]; decisions: Decision[] }

/** Everything worth showing, grouped by day, newest first. Type, tag and person apply to moments only. */
export function timeline(
  all: { moments: Moment[]; entries: DayEntry[]; logs: HabitLog[]; types: MomentType[]; habits: Habit[]; decisions?: Decision[] }, f: Filter,
): Day[] {
  const words = fold(f.text).split(/\s+/).filter(Boolean)
  const hit = (...parts: string[]) => { const s = fold(parts.join(' ')); return words.every(w => s.includes(w)) }
  const inYear = (d: string) => !f.year || d.startsWith(f.year)
  const typeName = new Map(all.types.map(t => [t.id, t.name])), habitName = new Map(all.habits.map(h => [h.id, h.name]))
  const days = new Map<string, Day>()
  const day = (date: string) => {
    let d = days.get(date)
    if (!d) days.set(date, (d = { date, moments: [], logs: [], decisions: [] }))
    return d
  }
  for (const m of all.moments) {
    if (m.deleted || !(inYear(m.date) || (m.end_date && inYear(m.end_date)))) continue
    if ((f.type && m.type_id !== f.type) || (f.tag && !m.tags.includes(f.tag)) || (f.person && !m.people.includes(f.person))) continue
    if (hit(m.title, m.note, m.journal, m.place, ...m.people, ...m.tags, typeName.get(m.type_id ?? '') ?? '')) day(m.date).moments.push(m)
  }
  if (!f.type && !f.tag && !f.person) {
    for (const e of all.entries)
      if (!e.deleted && inYear(e.date) && (e.best || e.journal || e.mood || e.vibes.length) && hit(e.best, e.journal, ...e.vibes)) day(e.date).entry = e
    for (const l of all.logs)
      if (!l.deleted && inYear(l.date) && habitName.has(l.habit_id) && hit(habitName.get(l.habit_id)!, l.note)) day(l.date).logs.push(l)
    for (const d of all.decisions ?? [])
      if (!d.deleted && d.status === 'decided' && d.decided_on && inYear(d.decided_on) && hit(d.title, d.choice, d.reason)) day(d.decided_on).decisions.push(d)
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1))
}

/** Habits, then activities, that were logged, each with its number of days and total amount. */
export function logTotals(logs: HabitLog[], habits: Habit[]) {
  const sorted = habits.filter(h => !h.deleted).sort((a, b) => Number(isActivity(a)) - Number(isActivity(b)) || a.sort_order - b.sort_order)
  return sorted.map(habit => { const own = logs.filter(l => !l.deleted && l.habit_id === habit.id); return { habit, days: days(own), total: sum(own) } }).filter(t => t.days)
}

export const covers = (m: Moment, date: string) => m.date <= date && date <= (m.end_date ?? m.date)

/** Whole weeks, Monday to Sunday, covering a month given as 'YYYY-MM'. */
export function monthGrid(month: string): string[] {
  const first = weekStart(month + '-01')
  const out: string[] = []
  for (let d = first; d.slice(0, 7) <= month || out.length % 7; d = addDays(d, 1)) out.push(d)
  return out
}
export const shiftMonth = (month: string, by: number) => {
  const n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + by
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`
}

export type Memory = { ago: string; date: string; moment?: Moment; entry?: DayEntry }
/** One memory from the same day number: full years first, then moments with photos, then the most recent. */
export function onThisDay(moments: Moment[], entries: DayEntry[], photos: Photo[], now: string): Memory | null {
  const pictured = new Set(photos.filter(p => !p.deleted).map(p => p.moment_id))
  const old = (r: { deleted: boolean; date: string }) => !r.deleted && r.date < now && r.date.slice(8) === now.slice(8)
  const score = (m: Memory) => (m.date.slice(5) === now.slice(5) ? 4 : 0) + (m.moment ? (pictured.has(m.moment.id) ? 2 : 1) : 0)
  const all: Memory[] = [
    ...moments.filter(old).map(moment => ({ ago: '', date: moment.date, moment })),
    ...entries.filter(e => old(e) && e.best).map(entry => ({ ago: '', date: entry.date, entry })),
  ].sort((a, b) => score(b) - score(a) || (a.date < b.date ? 1 : -1))
  if (!all.length) return null
  const months = (Number(now.slice(0, 4)) - Number(all[0].date.slice(0, 4))) * 12 + Number(now.slice(5, 7)) - Number(all[0].date.slice(5, 7))
  const n = months % 12 ? months : months / 12, unit = months % 12 ? 'month' : 'year'
  return { ...all[0], ago: `${n} ${unit}${n > 1 ? 's' : ''} ago` }
}

export const coverOf = (m: Moment, photos: Photo[]) => photos.find(p => p.id === m.cover_photo_id) ?? photos[0]

export const blankGoal: Fields<Goal> = {
  title: '', type: 'counted', why: '', area: '', start_date: null, target_date: null, status: 'active', drop_reason: '', done_on: null,
  target_value: 10, unit: '', count_what: 'times', manual_count: 0, habit_ids: [], type_ids: [], tags: [], steps: [], next_step_id: null,
}
/** Counted goals: linked habits (days, or amounts added up) + matching moments + anything added by hand. */
export function goalProgress(g: Goal, moments: Moment[], logs: HabitLog[], now: string): { done: number; target: number } {
  if (g.type === 'long') return { done: g.steps.filter(s => s.done).length, target: g.steps.length }
  if (g.type === 'one') return { done: g.status === 'done' ? 1 : 0, target: 1 }
  const last = g.target_date && g.target_date < now ? g.target_date : now
  const inside = (r: { deleted: boolean; date: string }) => !r.deleted && r.date <= last && (!g.start_date || r.date >= g.start_date)
  const own = logs.filter(l => inside(l) && g.habit_ids.includes(l.habit_id))
  const fromHabits = g.count_what === 'amount' ? sum(own) : new Set(own.map(l => l.habit_id + l.date)).size
  // A moment that matches in several ways still counts once.
  const fromMoments = moments.filter(m => inside(m) &&
    (m.goal_ids.includes(g.id) || (m.type_id && g.type_ids.includes(m.type_id)) || m.tags.some(t => g.tags.includes(t)))).length
  return { done: Math.max(0, Math.round((fromHabits + fromMoments + g.manual_count) * 100) / 100), target: g.target_value ?? 1 }
}
/** The step marked as next, or the first open one. */
export const nextStep = (g: Goal) =>
  g.type !== 'long' ? undefined : g.steps.find(s => s.id === g.next_step_id && !s.done) ?? g.steps.find(s => !s.done)

/** Neutral wording, also when the date has passed. */
export function dueText(g: Pick<Goal, 'target_date'>, now: string): string {
  if (!g.target_date) return ''
  const n = daysBetween(now, g.target_date)
  return n === 0 ? 'planned for today' : n === 1 ? 'due tomorrow' : n > 1 && n <= 30 ? `due in ${n} days`
    : `${n < 0 ? 'was planned for' : 'by'} ${format(g.target_date, { day: 'numeric', month: 'long', year: 'numeric' })}`
}
export const dueSoon = (g: Goal, now: string) => !!g.target_date && daysBetween(now, g.target_date) <= 30
export const byDueDate = (a: Goal, b: Goal) => (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999') || a.title.localeCompare(b.title, 'cs')

export interface Figure { id: string; label: string; month: number; year: number; unit: string }
/** This month and this year in numbers. Rows without anything this year are left out. */
export function figures(all: { moments: Moment[]; entries: DayEntry[]; logs: HabitLog[]; types: MomentType[]; habits: Habit[] }, now: string): Figure[] {
  const within = <T extends { deleted: boolean; date: string }>(rows: T[], from: string) => rows.filter(r => !r.deleted && r.date >= from && r.date <= now)
  const count = (from: string) => {
    const moments = within(all.moments, from), logs = within(all.logs, from)
    const entries = within(all.entries, from).filter(e => e.best || e.journal || e.mood || e.vibes.length)
    return {
      active: new Set([...moments, ...logs, ...entries].map(r => r.date)).size,
      type: (id: string) => moments.filter(m => m.type_id === id).length,
      habit: (h: Habit) => { const own = logs.filter(l => l.habit_id === h.id); return h.kind === 'amount' ? sum(own) : days(own) },
    }
  }
  const m = count(monthStart(now)), y = count(now.slice(0, 4) + '-01-01')
  return [
    { id: 'active', label: 'Active days', month: m.active, year: y.active, unit: '' },
    ...all.types.map(t => ({ id: t.id, label: `${t.icon} ${t.name}`, month: m.type(t.id), year: y.type(t.id), unit: '' })),
    ...all.habits.filter(h => !h.deleted).map(h => ({ id: h.id, label: h.name, month: m.habit(h), year: y.habit(h), unit: h.kind === 'amount' ? h.unit : 'days' })),
  ].filter(f => f.year > 0)
}

export interface Rolling { count: number; mean: number; median: number }
/** Average and median of what was logged in the calendar days ending with a date. Skipped days are left out, never filled in. */
export function rolling(values: Map<string, number>, date: string, length = 5): Rolling | null {
  const v = lastDays(date, length).flatMap(d => values.get(d) ?? []).sort((a, b) => a - b)
  if (!v.length) return null
  const mid = v.length >> 1
  return { count: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2 }
}
export const valueMap = (logs: MeasureLog[]) => new Map(logs.filter(l => !l.deleted).map(l => [l.date, l.value]))

/** Round axis steps that cover the values with a little room. */
export function axisTicks(min: number, max: number, about = 4): number[] {
  const pad = Math.max((max - min) * 0.08, Math.abs(max) * 0.002, 0.1)
  const raw = (max - min + 2 * pad) / about, unit = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map(n => n * unit).find(n => n >= raw)!
  const out: number[] = []
  for (let i = Math.floor((min - pad) / step); ; i++) {
    out.push(Number((i * step).toFixed(6)))
    if (i * step >= max + pad) return out
  }
}

/** A saved card order, with cards added in later versions put where they normally belong. */
export function mergeOrder(normal: string[], saved: string[]): string[] {
  const out = saved.filter(id => normal.includes(id))
  normal.forEach((id, i) => { if (!out.includes(id)) out.splice(i ? out.indexOf(normal[i - 1]) + 1 : 0, 0, id) })
  return out
}
export const decisionDue = (d: Decision, now: string): 'decide' | 'look back' | null =>
  d.status === 'open' ? (d.decide_by && daysBetween(now, d.decide_by) <= 30 ? 'decide' : null) : d.look_back_on && d.look_back_on <= now ? 'look back' : null
