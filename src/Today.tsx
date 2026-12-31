import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getMeta, setMeta } from './db'
import { addDays, format, monthStart } from './dates'
import { gapKey, grouped, isVisible, num, summary } from './logic'
import type { Habit, HabitLog } from './types'
import { TodaySteps } from './Goals'
import { MeasureBoxes } from './Measures'
import { DayCard } from './DayCard'
import { MemoryCard, newMoment } from './Moment'
import { HabitSheet } from './HabitSheet'
import { logHabit, oneTap, removeLog, useHabits, useLogs, useToday } from './ui'

export function Today() {
  const now = useToday()
  // Null follows today, also past midnight.
  const [picked, setPicked] = useState<string | null>(null)
  const date = picked && picked < now ? picked : now
  const past = date !== now
  const pick = (d: string) => setPicked(d < now ? d : null)
  const habits = useHabits()
  const logs = useLogs([monthStart(date), addDays(date, -7)].sort()[0])
  const [sheet, setSheet] = useState<{ habit: Habit; adding: boolean } | null>(null)
  if (!habits || !logs) return null
  const shown = habits.filter(h => isVisible(h, date))
  return (
    <main className="today">
      <div className="head"><h1>{format(date, { weekday: 'long' })}<small>{format(date, { day: 'numeric', month: 'long', ...(date.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' }) })}</small></h1>
        <button className="primary" onClick={() => newMoment(date)}>Add moment</button></div>
      <div className="day-nav" role="group" aria-label="Choose a day">
        <button aria-label="Previous day" title="Previous day" onClick={() => pick(addDays(date, -1))}>‹</button>
        <input type="date" aria-label="Day" value={date} max={now} onChange={e => e.target.value && pick(e.target.value)} />
        <button aria-label="Next day" title="Next day" disabled={!past} onClick={() => pick(addDays(date, 1))}>›</button>
        <a className="button only-phone" href="#/catch-up">Last 7 days</a>
        {past && <button className="back" onClick={() => setPicked(null)}>Back to today</button>}
      </div>
      {!past && <CatchUpOffer now={now} />}
      <div className="left">
      {grouped(shown).map(([title, list]) => <section key={title} className="tiles" aria-label={title}>
        <h2>{title}</h2>
        {list.map(h => <Tile key={h.id + date} habit={h} logs={logs} date={date} now={now} open={adding => setSheet({ habit: h, adding })} />)}
      </section>)}
      {!shown.length && <p className="empty">No habits or activities {past ? 'for this day' : 'right now'}. <a href="#/settings">Add one in Settings</a></p>}
      <MeasureBoxes date={date} />
      </div>
      <DayCard key={date} date={date} />
      {!past && <TodaySteps />}
      {!past && <MemoryCard />}
      {sheet && <HabitSheet habit={sheet.habit} date={date} adding={sheet.adding} onClose={() => setSheet(null)} />}
    </main>
  )
}

function Tile({ habit, logs, date, now, open }: { habit: Habit; logs: HabitLog[]; date: string; now: string; open: (adding: boolean) => void }) {
  const done = logs.filter(l => l.habit_id === habit.id && l.date === date).sort((a, b) => (a.id < b.id ? -1 : 1))
  const total = done.reduce((a, l) => a + (l.amount ?? 0), 0)
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; long: boolean; x: number; y: number }>({ long: false, x: 0, y: 0 })
  const cancel = () => clearTimeout(press.current.timer)
  useEffect(() => cancel, [])
  return (
    <div className={`tile c-${habit.color}${done.length ? ' done' : ''}`}>
      <button className="tile-main" aria-pressed={done.length > 0}
        onPointerDown={e => {
          cancel()
          press.current = { long: false, x: e.clientX, y: e.clientY, timer: setTimeout(() => { press.current.long = true; navigator.vibrate?.(15); open(true) }, 450) }
        }}
        onPointerMove={e => { if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) cancel() }}
        onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
        onContextMenu={e => { e.preventDefault(); if (!press.current.long) { cancel(); press.current.long = true; open(true) } }}
        onClick={e => {
          if (press.current.long && e.detail !== 0) { press.current.long = false; return }
          if (done.length || !oneTap(habit)) open(false)
          else logHabit(habit, date)
        }}>
        <span className="icon" aria-hidden>{habit.icon}</span>
        <span className="name">{habit.name}</span>
        <span className="sub">{summary(habit, logs, date, now)}</span>
        {done.length > 0 && <span className="mark">✓{total ? ` ${num(total)} ${habit.unit}` : done.length > 1 ? ` ${done.length}×` : ''}</span>}
      </button>
      {done.length > 0 && <button className="tile-undo" aria-label={`Undo ${habit.name}`} onClick={() => removeLog(done.at(-1)!.id, habit.name)}>Undo</button>}
    </div>
  )
}

export function CatchUpOffer({ now }: { now: string }) {
  const key = useLiveQuery(async () => {
    const k = gapKey([...await db.habit_logs.toArray(), ...await db.day_entries.toArray(), ...await db.moments.toArray(), ...await db.measure_logs.toArray()], now)
    return k && k !== (await getMeta('gap-dismissed')) ? k : null
  }, [now])
  if (!key) return null
  const dismiss = () => setMeta('gap-dismissed', key)
  return (
    <aside className="offer">
      <p>Welcome back! Want to fill in the last few days?</p>
      <div><a className="button primary" href="#/catch-up" onClick={dismiss}>Catch up</a><button className="quiet" onClick={dismiss}>No thanks</button></div>
    </aside>
  )
}
