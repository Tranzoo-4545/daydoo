import { expect, test } from 'vitest'
import { addDays, addMonths, lastDays, today, weekStart } from '../src/dates'
import { axisTicks, blankGoal, decisionDue, blankHabit, defaultVibes, dueText, emojisIn, figures, gapKey, goalProgress, grouped, logTotals, inSeason, mergeOrder, monthGrid, nextStep, noFilter, onThisDay, parseAmount, shiftMonth, rolling, summary, timeline } from '../src/logic'
import type { DayEntry, Goal, Habit, HabitLog, MeasureLog, Moment, Photo } from '../src/types'

const base = { deleted: false, dirty: 0 as const, rev: 0 }
const habit = (p: Partial<Habit> = {}): Habit => ({ ...base, id: 'h', ...blankHabit, ...p })
const log = (date: string, amount: number | null = null): HabitLog => ({ ...base, id: date + Math.random(), habit_id: 'h', date, amount, note: '' })

test('days follow Prague time and weeks start on Monday', () => {
  expect(today(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
  expect(today(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02')
  expect(weekStart('2027-01-03')).toBe('2026-12-28')
  expect(weekStart('2026-12-28')).toBe('2026-12-28')
  expect(addDays('2026-10-25', 1)).toBe('2026-10-26')
  expect(lastDays('2027-01-02', 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02'])
})
test('two logs on one day count once, amounts add up', () => {
  const logs = [log('2026-12-29', 20), log('2026-12-29', 10.5), log('2026-12-30', 5), log('2026-12-27', 99)]
  expect(summary(habit(), logs, '2026-12-31')).toBe('2 of 3 this week')
  expect(summary(habit({ kind: 'amount', unit: 'min', target_type: 'amount', target_value: 90 }), logs, '2026-12-31')).toBe('35.5 of 90 min this week')
  expect(summary(habit({ mode: 'record' }), logs, '2026-12-31')).toBe('3 of the last 7 days')
})
test('looking back shows the whole week or month of that day', () => {
  const logs = [log('2026-12-21'), log('2026-12-23'), log('2026-12-27'), log('2026-12-29'), log('2026-11-02')]
  expect(summary(habit(), logs, '2026-12-22', '2026-12-31')).toBe('3 of 3 that week')
  expect(summary(habit(), logs, '2026-12-30', '2026-12-31')).toBe('1 of 3 this week')
  expect(summary(habit({ target_period: 'month' }), logs, '2026-12-02', '2026-12-31')).toBe('4 of 3 this month')
  expect(summary(habit({ target_period: 'month' }), logs, '2026-11-30', '2026-12-31')).toBe('1 of 3 that month')
})
test('season', () => {
  expect(inSeason({ season: [5, 6] }, '2026-06-30')).toBe(true)
  expect(inSeason({ season: [5, 6] }, '2026-12-31')).toBe(false)
})
test('catch up is offered after two empty days, not one', () => {
  expect(gapKey([log('2026-12-29')], '2026-12-31')).toBe(null)
  expect(gapKey([log('2026-12-28')], '2026-12-31')).toBe('2026-12-28')
  expect(gapKey([log('2026-12-28'), log('2026-12-31')], '2026-12-31')).toBe('2026-12-28')
  expect(gapKey([], '2026-12-31')).toBe(null)
})
test('combined emojis stay whole and letters are ignored', () => {
  expect(emojisIn('ab 👨‍👩‍👧🇨🇿❤️ 7 1️⃣')).toEqual(['👨‍👩‍👧', '🇨🇿', '❤️', '1️⃣'])
  expect(emojisIn('běhal 12')).toEqual([])
})
test('Czech decimal comma', () => {
  expect(parseAmount('2,5')).toBe(2.5)
  expect(parseAmount('')).toBe(null)
  expect(parseAmount('abc')).toBe(null)
})

const moment = (p: Partial<Moment>): Moment => ({ ...base, id: 'm' + Math.random(), title: 'X', date: '2026-01-01', end_date: null, type_id: null, place: '', people: [], tags: [], rating: null, note: '', journal: '', cover_photo_id: null, goal_ids: [], ...p })
const entry = (date: string, p: Partial<DayEntry> = {}): DayEntry => ({ ...base, id: date, date, best: '', mood: null, vibes: [], journal: '', ...p })

test('timeline search ignores diacritics and case, and filters narrow it', () => {
  const all = {
    moments: [moment({ title: 'Žižkov', tags: ['derby'], date: '2026-05-01' }), moment({ title: 'Trip', date: '2025-12-30', end_date: '2026-01-02' }), moment({ title: 'Gone', deleted: true })],
    entries: [entry('2026-05-01', { best: 'Ráno jsem běhal' }), entry('2026-05-02')], logs: [log('2026-05-03')], types: [], habits: [habit({ name: 'Běh' })],
  }
  const dates = (f: object) => timeline(all, { ...noFilter, ...f }).map(d => d.date)
  expect(dates({})).toEqual(['2026-05-03', '2026-05-01', '2025-12-30'])
  expect(dates({ text: 'BEHAL rano' })).toEqual(['2026-05-01'])
  expect(dates({ text: 'zizkov' })).toEqual(['2026-05-01'])
  expect(timeline(all, { ...noFilter, tag: 'derby' }).map(d => [d.logs.length, d.entry])).toEqual([[0, undefined]])
  expect(dates({ year: '2025' })).toEqual(['2025-12-30'])
  expect(dates({ year: '2026' })).toContain('2025-12-30')
})
test('calendar months', () => {
  const g = monthGrid('2026-12')
  expect([g[0], g.at(-1), g.length]).toEqual(['2026-11-30', '2027-01-03', 35])
  expect(monthGrid('2027-02')).toHaveLength(28)
  expect([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1)]).toEqual(['2027-01', '2025-12'])
})
test('on this day prefers a full year, and never shows today', () => {
  const a = moment({ title: 'month', date: '2026-11-30' }), b = moment({ title: 'year', date: '2024-12-30' })
  expect(onThisDay([a, b, moment({ date: '2026-12-30' })], [], [], '2026-12-30')).toMatchObject({ ago: '2 years ago', moment: { title: 'year' } })
  expect(onThisDay([a], [entry('2026-10-30', { best: 'x' })], [{ moment_id: 'z' } as Photo], '2026-12-30')).toMatchObject({ ago: '1 month ago' })
  expect(onThisDay([], [entry('2026-10-30')], [], '2026-12-30')).toBe(null)
})

const goal = (p: Partial<Goal>): Goal => ({ ...base, id: 'g', ...blankGoal, ...p })
test('counted goals count each moment once, inside the dates only', () => {
  const g = goal({ target_value: 20, type_ids: ['c'], tags: ['live'], start_date: '2026-01-01', target_date: '2026-12-31', manual_count: 2 })
  const moments = [
    moment({ date: '2026-03-01', type_id: 'c', tags: ['live'], goal_ids: ['g'] }), moment({ date: '2026-04-01', goal_ids: ['g'] }),
    moment({ date: '2025-12-31', type_id: 'c' }), moment({ date: '2026-12-31', type_id: 'c' }), moment({ date: '2026-05-01', type_id: 'x' }), moment({ date: '2026-05-01', type_id: 'c', deleted: true }),
  ]
  expect(goalProgress(g, moments, [], '2026-06-01')).toEqual({ done: 4, target: 20 })
  expect(goalProgress(g, moments, [], '2027-02-01')).toEqual({ done: 5, target: 20 })
})
test('goals from habits count days or add up amounts', () => {
  const logs = [log('2026-06-01', 5), log('2026-06-01', 2.5), log('2026-06-02', 3)]
  expect(goalProgress(goal({ habit_ids: ['h'] }), [], logs, '2026-06-03').done).toBe(2)
  expect(goalProgress(goal({ habit_ids: ['h'], count_what: 'amount' }), [], logs, '2026-06-03').done).toBe(10.5)
})
test('next step, and due dates without blame', () => {
  const steps = [{ id: 'a', text: 'A', done: true }, { id: 'b', text: 'B', done: false }, { id: 'c', text: 'C', done: false }]
  expect(nextStep(goal({ type: 'long', steps, next_step_id: 'c' }))?.id).toBe('c')
  expect(nextStep(goal({ type: 'long', steps, next_step_id: 'a' }))?.id).toBe('b')
  expect(goalProgress(goal({ type: 'long', steps }), [], [], '2026-06-03')).toEqual({ done: 1, target: 3 })
  expect(dueText({ target_date: '2026-06-13' }, '2026-06-03')).toBe('due in 10 days')
  expect(dueText({ target_date: '2026-06-01' }, '2026-06-03')).toBe('was planned for 1 June 2026')
})
test('month and year figures', () => {
  const f = figures({ moments: [moment({ date: '2026-05-31', type_id: 'c' })], entries: [entry('2026-06-01', { mood: 3 }), entry('2026-06-03')], logs: [log('2026-06-01'), log('2026-06-02'), log('2025-06-02')],
    types: [{ ...base, id: 'c', name: 'Concert', icon: '🎶', color: '', sort_order: 0 }, { ...base, id: 'd', name: 'Trip', icon: '', color: '', sort_order: 1 }], habits: [habit({ name: 'Run' })] }, '2026-06-03')
  expect(f.map(x => [x.label, x.month, x.year])).toEqual([['Active days', 2, 3], ['🎶 Concert', 0, 1], ['Run', 2, 2]])
})

test('5-day average and median use calendar days and skip empty ones', () => {
  const v = new Map([['2026-12-26', 99], ['2026-12-27', 82], ['2026-12-28', 82.4], ['2026-12-30', 85], ['2026-12-31', 82.2]])
  const r = rolling(v, '2026-12-31')!
  expect([r.count, r.mean.toFixed(3), r.median.toFixed(2)]).toEqual([4, '82.900', '82.30'])
  expect(rolling(v, '2026-12-28')).toMatchObject({ count: 3, median: 82.4 })
  expect(rolling(v, '2027-01-05')).toBe(null)
})
test('axis steps cover the values', () => {
  for (const [a, b] of [[82, 85], [82.4, 82.4], [0.5, 900], [7, 8]]) {
    const t = axisTicks(a, b)
    expect(t[0]).toBeLessThan(a); expect(t.at(-1)).toBeGreaterThan(b); expect(t.length).toBeLessThan(9); expect(t.length).toBeGreaterThan(2)
  }
})
test('new Dashboard cards join a saved order', () => {
  expect(mergeOrder(['day', 'week', 'goals', 'x'], ['goals', 'week', 'gone'])).toEqual(['day', 'goals', 'x', 'week'])
  expect(mergeOrder(['a', 'b'], [])).toEqual(['a', 'b'])
})
test('months later', () => {
  expect([addMonths('2026-11-30', 3), addMonths('2026-12-31', 12), addMonths('2026-12-31', 1)]).toEqual(['2027-02-28', '2027-12-31', '2027-01-31'])
})
test('decisions appear on the day they were made', () => {
  const d = { ...base, id: 'd', title: 'Laptop', notes: '', options: [], decide_by: null, thoughts: [], status: 'decided' as const, choice: 'Oprava', reason: '', decided_on: '2026-12-30', look_back_on: '2026-12-31', outcome: '' }
  const all = { moments: [], entries: [], logs: [], types: [], habits: [], decisions: [d, { ...d, status: 'open' as const }] }
  expect(timeline(all, { ...noFilter, text: 'oprava' }).map(x => [x.date, x.decisions.length])).toEqual([['2026-12-30', 1]])
  expect([decisionDue(d, '2026-12-30'), decisionDue(d, '2026-12-31')]).toEqual([null, 'look back'])
})

test('activities are listed after habits, and empty groups are left out', () => {
  const read = habit({ id: 'r', mode: 'record' }), run = habit()
  expect(grouped([read, run])).toEqual([['Habits', [run]], ['Activities', [read]]])
  expect(grouped([read])).toEqual([['Activities', [read]]])
})

test('monthly totals count days, add amounts, and put habits before activities', () => {
  const read = habit({ id: 'r', mode: 'record', kind: 'amount', unit: 'min', sort_order: 0 }), run = habit({ sort_order: 5 })
  const logs = [log('2026-12-01'), log('2026-12-01'), log('2026-12-02'), { ...log('2026-12-01', 20), habit_id: 'r' }, { ...log('2026-12-03', 25), habit_id: 'r' }, { ...log('2026-12-04'), deleted: true }]
  expect(logTotals(logs, [read, run, habit({ id: 'unused' })]).map(t => [t.habit.id, t.days, t.total])).toEqual([['h', 2, 0], ['r', 2, 45]])
})

test('default vibes are single emojis without repeats', () => {
  expect(emojisIn(defaultVibes.join(''))).toEqual(defaultVibes)
  expect(new Set(defaultVibes).size).toBe(defaultVibes.length)
})
