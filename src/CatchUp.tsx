import { Fragment, useState } from 'react'
import { format, friendly, lastDays } from './dates'
import { grouped, inSeason, num } from './logic'
import type { Habit } from './types'
import { HabitSheet } from './HabitSheet'
import { logHabit, oneTap, useHabits, useLogs, useToday } from './ui'

export function CatchUp() {
  const now = useToday()
  const days = lastDays(now, 7)
  const habits = useHabits()
  const logs = useLogs(days[0])
  const [sheet, setSheet] = useState<{ habit: Habit; date: string } | null>(null)
  if (!habits || !logs) return null
  const shown = habits.filter(h => h.status === 'active' && days.some(d => inSeason(h, d)))
  return (
    <main>
      <h1>Catch up<small>Tap whatever you remember</small></h1>
      {shown.length === 0 ? <p className="empty">Nothing to fill in right now.</p> :
        <table className="grid">
          <thead><tr><th><span className="hidden">Habit or activity</span></th>{days.map(d =>
            <th key={d} className={d === now ? 'now' : ''}>{format(d, { weekday: 'short' })}<b>{format(d, { day: 'numeric' })}</b></th>)}</tr></thead>
          <tbody>{grouped(shown).map(([title, list]) => <Fragment key={title}>
            <tr className="group-row"><th scope="rowgroup" colSpan={8}>{title}</th></tr>
            {list.map(h => (
            <tr key={h.id} className={`c-${h.color}`}>
              <th scope="row"><span aria-hidden>{h.icon}</span> {h.name}</th>
              {days.map(d => {
                const own = logs.filter(l => l.habit_id === h.id && l.date === d)
                const total = own.reduce((a, l) => a + (l.amount ?? 0), 0)
                if (!inSeason(h, d)) return <td key={d} />
                return <td key={d}><button className={own.length ? 'cell on' : 'cell'} aria-pressed={own.length > 0} aria-label={`${h.name}, ${friendly(d, now)}`}
                  onClick={() => own.length || !oneTap(h) ? setSheet({ habit: h, date: d }) : logHabit(h, d)}>
                  {own.length ? total ? num(total) : '✓' : ''}</button></td>
              })}
            </tr>))}</Fragment>)}</tbody>
        </table>}
      {sheet && <HabitSheet habit={sheet.habit} date={sheet.date} onClose={() => setSheet(null)} />}
    </main>
  )
}
