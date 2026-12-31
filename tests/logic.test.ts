import { expect, test } from 'vitest'
import { addDays, lastDays, today, weekStart } from '../src/dates'
import { blankHabit, emojisIn, gapKey, inSeason, parseAmount, summary } from '../src/logic'
import type { Habit, HabitLog } from '../src/types'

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
test('season', () => {
  expect(inSeason({ season: [5, 6] }, '2026-06-30')).toBe(true)
  expect(inSeason({ season: [5, 6] }, '2026-12-31')).toBe(false)
})
test('catch up is offered after two empty days, not one', () => {
  expect(gapKey([log('2026-12-29')], [], '2026-12-31')).toBe(null)
  expect(gapKey([log('2026-12-28')], [], '2026-12-31')).toBe('2026-12-28')
  expect(gapKey([log('2026-12-28'), log('2026-12-31')], [], '2026-12-31')).toBe('2026-12-28')
  expect(gapKey([], [], '2026-12-31')).toBe(null)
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
