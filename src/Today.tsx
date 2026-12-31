import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getMeta, saveDay, setMeta } from './db'
import { addDays, format, monthStart } from './dates'
import { gapKey, isVisible, num, summary } from './logic'
import type { DayEntry, Habit, HabitLog } from './types'
import { VibePicker } from './Vibes'
import { HabitSheet } from './HabitSheet'
import { logHabit, oneTap, removeLog, useHabits, useLogs, useToday } from './ui'

export function Today() {
  const now = useToday()
  const habits = useHabits()
  const logs = useLogs([monthStart(now), addDays(now, -7)].sort()[0])
  const [sheet, setSheet] = useState<{ habit: Habit; adding: boolean } | null>(null)
  if (!habits || !logs) return null
  const shown = habits.filter(h => isVisible(h, now))
  return (
    <main className="today">
      <h1>{format(now, { weekday: 'long' })}<small>{format(now, { day: 'numeric', month: 'long' })}</small></h1>
      <CatchUpOffer now={now} />
      <section className="tiles" aria-label="Habits">
        {shown.map(h => <Tile key={h.id} habit={h} logs={logs} now={now} open={adding => setSheet({ habit: h, adding })} />)}
        {!shown.length && <p className="empty">No habits here right now. <a href="#/settings">Add one in Settings</a></p>}
      </section>
      <DayCard key={now} date={now} />
      {sheet && <HabitSheet habit={sheet.habit} date={now} adding={sheet.adding} onClose={() => setSheet(null)} />}
    </main>
  )
}

function Tile({ habit, logs, now, open }: { habit: Habit; logs: HabitLog[]; now: string; open: (adding: boolean) => void }) {
  const done = logs.filter(l => l.habit_id === habit.id && l.date === now).sort((a, b) => (a.id < b.id ? -1 : 1))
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
          else logHabit(habit, now)
        }}>
        <span className="icon" aria-hidden>{habit.icon}</span>
        <span className="name">{habit.name}</span>
        <span className="sub">{summary(habit, logs, now)}</span>
        {done.length > 0 && <span className="mark">✓{total ? ` ${num(total)} ${habit.unit}` : done.length > 1 ? ` ${done.length}×` : ''}</span>}
      </button>
      {done.length > 0 && <button className="tile-undo" aria-label={`Undo ${habit.name}`} onClick={() => removeLog(done.at(-1)!.id, habit.name)}>Undo</button>}
    </div>
  )
}

function CatchUpOffer({ now }: { now: string }) {
  const key = useLiveQuery(async () => {
    const k = gapKey(await db.habit_logs.toArray(), await db.day_entries.toArray(), now)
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

const moods = [['😞', 'Rough'], ['😕', 'Meh'], ['😐', 'Okay'], ['🙂', 'Good'], ['😄', 'Great']]

function DayCard({ date }: { date: string }) {
  const entry = useLiveQuery(async () => (await db.day_entries.get(date)) ?? null, [date])
  if (entry === undefined) return null
  return (
    <section className="day">
      <Text label="Best thing today" name="best" date={date} entry={entry} />
      <fieldset className="moods"><legend>Mood</legend>
        {moods.map(([face, name], i) => (
          <button key={name} aria-label={name} title={name} aria-pressed={entry?.mood === i + 1}
            onClick={() => saveDay(date, { mood: entry?.mood === i + 1 ? null : i + 1 })}>{face}</button>
        ))}
      </fieldset>
      <VibePicker value={entry?.vibes ?? []} onChange={vibes => saveDay(date, { vibes })} />
      <details>
        <summary>{entry?.journal ? 'Your journal for today' : 'Write more'}</summary>
        <Text label="Journal" name="journal" date={date} entry={entry} long />
      </details>
    </section>
  )
}

function Text({ label, name, date, entry, long }: { label: string; name: 'best' | 'journal'; date: string; entry: DayEntry | null; long?: boolean }) {
  const stored = entry?.[name] ?? ''
  const [value, setValue] = useState(stored)
  const focused = useRef(false)
  // Take over text typed on another device, but never while you are typing here.
  useEffect(() => { if (!focused.current) setValue(stored) }, [stored])
  const props = {
    value,
    onFocus: () => { focused.current = true },
    onBlur: () => { focused.current = false },
    onChange: (e: { target: { value: string } }) => { setValue(e.target.value); saveDay(date, { [name]: e.target.value }) },
  }
  return <label className="field">{label}{long ? <textarea rows={7} {...props} /> : <input {...props} />}</label>
}
