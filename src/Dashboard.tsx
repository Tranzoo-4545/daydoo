import { Fragment, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveSetting } from './db'
import { addDays, format, monthStart } from './dates'
import { coverOf, mergeOrder, dueSoon, dueText, figures, grouped, isVisible, num, progress, summary } from './logic'
import type { Habit } from './types'
import { BackupReminder } from './BackupSettings'
import { amountText, Bar, newGoal, NextStep, useGoals, viewGoal } from './Goals'
import { DayCard } from './DayCard'
import { DecisionsDue } from './Decisions'
import { MeasureBoxes, useMeasures } from './Measures'
import { MusicCard } from './Music'
import { CatchUpOffer } from './Today'
import { HabitSheet } from './HabitSheet'
import { MemoryCard, newMoment, Picture, useMoments, viewMoment } from './Moment'
import { logHabit, oneTap, removeLog, Sheet, useHabits, useLogs, useToday } from './ui'

const cards: [string, string, () => ReactNode][] = [
  ['day', 'Your day', () => <YourDay />], ['week', 'This week', () => <Week />], ['goals', 'Goals', () => <GoalsCard />],
  ['measures', 'Measurements', () => <MeasuresCard />], ['numbers', 'In numbers', () => <Numbers />],
  ['music', 'Music', () => <MusicCard />],
  ['decisions', 'Decisions', () => <DecisionsDue />], ['moments', 'Latest moments', () => <Latest />], ['memory', 'On this day', () => <MemoryCard />],
]
type Layout = { order: string[]; hidden: string[] }

export function Dashboard() {
  const now = useToday()
  const [arranging, setArranging] = useState(false)
  const layout = useLiveQuery(async () => ((await db.app_settings.get('dashboard'))?.value as Layout | undefined) ?? { order: [], hidden: [] })
  if (!layout) return null
  const sorted = mergeOrder(cards.map(c => c[0]), layout.order).map(id => cards.find(c => c[0] === id)!)
  const store = (p: Partial<Layout>) => saveSetting('dashboard', { ...layout, ...p })
  const move = (i: number, by: number) => { const o = sorted.map(c => c[0]); [o[i], o[i + by]] = [o[i + by], o[i]]; store({ order: o }) }
  return (
    <main className="dashboard">
      <div className="head"><h1>{format(now, { weekday: 'long' })}<small>{format(now, { day: 'numeric', month: 'long' })}</small></h1>
        <div className="row"><button className="quiet" onClick={() => setArranging(true)}>Arrange</button><button className="primary" onClick={() => newMoment()}>Add moment</button></div></div>
      <CatchUpOffer now={now} />
      <BackupReminder />
      {sorted.filter(c => !layout.hidden.includes(c[0])).map(([id, , render]) => <div key={id} className={`slot slot-${id}`}>{render()}</div>)}
      {arranging && <Sheet title="Arrange the Dashboard" onClose={() => setArranging(false)}>
        <ul className="list">{sorted.map(([id, name], i) => { const on = !layout.hidden.includes(id); return (
          <li key={id}><label className="check"><input type="checkbox" checked={on} onChange={() => store({ hidden: on ? [...layout.hidden, id] : layout.hidden.filter(x => x !== id) })} /><span>{name}</span></label>
            <button className="quiet" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button className="quiet" aria-label={`Move ${name} down`} disabled={i === sorted.length - 1} onClick={() => move(i, 1)}>↓</button></li>) })}</ul>
      </Sheet>}
    </main>
  )
}

const Card = ({ title, href, more, children }: { title: string; href: string; more: string; children: ReactNode }) =>
  <section className="card"><header><h2>{title}</h2><a href={href}>{more}</a></header>{children}</section>

function YourDay() {
  const now = useToday()
  return <Card title="Your day" href="#/today" more="Other days"><DayCard key={now} date={now} /></Card>
}

function MeasuresCard() {
  const now = useToday()
  if (!useMeasures()?.some(m => m.status === 'active')) return null
  return <Card title="Measurements" href="#/measures" more="Open chart"><MeasureBoxes date={now} chart /></Card>
}

function Week() {
  const now = useToday()
  const habits = useHabits()
  const logs = useLogs([monthStart(now), addDays(now, -7)].sort()[0])
  const [sheet, setSheet] = useState<Habit | null>(null)
  if (!habits || !logs) return null
  const shown = habits.filter(h => isVisible(h, now))
  return (
    <Card title="This week" href="#/today" more="Open Today">
      {!shown.length && <p className="empty">No habits or activities right now.</p>}
      {grouped(shown).map(([title, list]) => <Fragment key={title}><h3>{title}</h3>{list.map(h => {
        const last = logs.filter(l => l.habit_id === h.id && l.date === now).sort((a, b) => (a.id < b.id ? -1 : 1)).at(-1)
        const p = progress(h, logs, now)
        return (
          <div key={h.id} className={`week-row c-${h.color}`}>
            <span className="dot" aria-hidden>{h.icon}</span>
            <div><strong>{h.name}</strong><small>{summary(h, logs, now)}</small>{h.mode === 'target' && <Bar done={p.done} target={p.target} label={h.name} />}</div>
            {last ? <button className="done-today" aria-label={`Undo ${h.name}`} onClick={() => removeLog(last.id, h.name)}><b>✓</b> Undo</button>
              : <button aria-label={`Log ${h.name}`} onClick={() => (oneTap(h) ? logHabit(h, now) : setSheet(h))}>Log</button>}
          </div>)
      })}</Fragment>)}
      {sheet && <HabitSheet habit={sheet} date={now} onClose={() => setSheet(null)} />}
    </Card>
  )
}

function GoalsCard() {
  const now = useToday()
  const goals = useGoals()
  if (!goals) return null
  const active = goals.filter(g => g.status === 'active')
  const shown = active.filter(g => g.type !== 'one' || dueSoon(g, now))
  return (
    <Card title="Goals" href="#/goals" more="All goals">
      {!active.length && <p className="empty">No goals yet. <button className="link" onClick={newGoal}>Add the first one</button></p>}
      {active.length > 0 && !shown.length && <p className="empty">Nothing due in the next 30 days.</p>}
      {shown.map(g => <div key={g.id} className="goal-row">
        {g.type !== 'one' && <><button className="link" onClick={() => viewGoal(g.id)}>{g.title}</button>
          {g.progress.target > 0 && <><Bar {...g.progress} label={g.title} /><small>{amountText(g)}</small></>}</>}
        <NextStep goal={g} />
        {dueSoon(g, now) && <small className="due">{dueText(g, now)}</small>}
      </div>)}
    </Card>
  )
}

function Latest() {
  const data = useMoments()
  if (!data) return null
  const now = [...data.moments].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8)
  return (
    <Card title="Latest moments" href="#/timeline" more="Open Timeline">
      {!now.length && <p className="empty">Matches, trips, good dinners. Your latest moments will show up here.</p>}
      <div className="latest">{now.map(m => {
        const cover = coverOf(m, data.photos.get(m.id) ?? []), type = data.types.find(t => t.id === m.type_id)
        return <button key={m.id} onClick={() => viewMoment(m.id)}>
          <span className={`frame c-${type?.color ?? 'teal'}`}>{cover ? <Picture id={cover.id} /> : <span>{type?.icon ?? '✨'}</span>}</span>
          <strong>{m.title}</strong><small>{format(m.date, { day: 'numeric', month: 'short' })}</small></button>
      })}</div>
    </Card>
  )
}

function Numbers() {
  const now = useToday()
  const data = useMoments()
  const rows = useLiveQuery(async () => {
    const [moments, entries, logs, types, habits] = await Promise.all([db.moments.toArray(), db.day_entries.toArray(), db.habit_logs.toArray(), db.moment_types.toArray(), db.habits.orderBy('id').toArray()])
    return figures({ moments, entries, logs, types: types.filter(t => !t.deleted).sort((a, b) => a.sort_order - b.sort_order), habits: habits.sort((a, b) => a.sort_order - b.sort_order) }, now)
  }, [now])
  if (!data || !rows) return null
  return (
    <Card title="In numbers" href="#/timeline" more="Open Timeline">
      {!rows.length ? <p className="empty">Your totals will grow here.</p> :
        <table className="numbers"><thead><tr><th><span className="hidden">What</span></th><th>{format(now, { month: 'long' })}</th><th>{now.slice(0, 4)}</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id}><th scope="row">{r.label}</th><td>{num(r.month)}</td><td>{num(r.year)}{r.unit && <small> {r.unit === 'days' && r.year === 1 ? 'day' : r.unit}</small>}</td></tr>)}</tbody></table>}
    </Card>
  )
}
