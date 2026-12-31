import type { DayEntry, Fields, Habit, HabitLog } from './types'
import { daysBetween, lastDays, monthOf, monthStart, weekStart } from './dates'

export const inSeason = (h: Pick<Habit, 'season'>, date: string) =>
  h.season.length === 0 || h.season.includes(monthOf(date))
export const isVisible = (h: Habit, date: string) => !h.deleted && h.status === 'active' && inSeason(h, date)

const sum = (logs: HabitLog[]) => Math.round(logs.reduce((a, l) => a + (l.amount ?? 0), 0) * 100) / 100
const days = (logs: HabitLog[]) => new Set(logs.map(l => l.date)).size

/** Progress in the week or month so far. Several logs on one day count as one day; amounts add up. */
export function progress(h: Habit, logs: HabitLog[], now: string) {
  const from = h.target_period === 'week' ? weekStart(now) : monthStart(now)
  const own = logs.filter(l => !l.deleted && l.habit_id === h.id && l.date >= from && l.date <= now)
  const byAmount = h.kind === 'amount' && h.target_type === 'amount'
  return { done: byAmount ? sum(own) : days(own), target: h.target_value, unit: byAmount ? h.unit : '' }
}

export function summary(h: Habit, logs: HabitLog[], now: string): string {
  if (h.mode === 'target') {
    const p = progress(h, logs, now)
    return `${num(p.done)} of ${num(p.target)}${p.unit ? ' ' + p.unit : ''} this ${h.target_period}`
  }
  const week = lastDays(now, 7)
  const n = days(logs.filter(l => !l.deleted && l.habit_id === h.id && week.includes(l.date)))
  return `${n} of the last 7 days`
}
export const num = (n: number) => String(Math.round(n * 100) / 100)

/** After 2 or more empty days, returns a key identifying that gap, so it is offered only once. */
export function gapKey(logs: HabitLog[], entries: DayEntry[], now: string): string | null {
  const before = [...logs, ...entries].filter(r => !r.deleted && r.date < now).map(r => r.date).sort()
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
export const defaultVibes = ['🎉', '😍', '🤣', '😌', '🥰', '🤩', '😎', '🧠', '💪', '🏆', '😴', '🤒', '🤯', '😤', '😢', '😰',
  '☀️', '🌧️', '❄️', '🌲', '✈️', '🏡', '💼', '🍻', '🍕', '🎶', '⚽', '👯']

export const blankHabit: Fields<Habit> = {
  name: '', icon: '⭐', color: 'teal', sort_order: 0, kind: 'tick', unit: '', usual_amount: null,
  mode: 'target', target_type: 'days', target_value: 3, target_period: 'week', season: [], status: 'active',
}
export const starters: (Fields<Habit> & { id: string })[] = [
  { ...blankHabit, id: 'starter-exercise', name: 'Exercise', icon: '💪', color: 'coral', sort_order: 0 },
  { ...blankHabit, id: 'starter-walk', name: 'Walk', icon: '🚶', color: 'green', sort_order: 1, season: [5, 6, 7, 8, 9] },
  { ...blankHabit, id: 'starter-meditation', name: 'Meditation', icon: '🧘', color: 'violet', sort_order: 2 },
]
