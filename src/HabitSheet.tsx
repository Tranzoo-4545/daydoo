import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, updateLog } from './db'
import { friendly } from './dates'
import { num, parseAmount } from './logic'
import type { Habit, HabitLog } from './types'
import { logHabit, say, Sheet, useToday } from './ui'

/** Everything logged for one habit on one day, and a form to add more. */
export function HabitSheet({ habit, date: initial, adding, onClose }: { habit: Habit; date: string; adding?: boolean; onClose: () => void }) {
  const now = useToday()
  const [date, setDate] = useState(initial)
  const [open, setOpen] = useState(!!adding)
  const logs = useLiveQuery(async () => (await db.habit_logs.where('date').equals(date).toArray())
    .filter(l => !l.deleted && l.habit_id === habit.id), [date, habit.id])
  if (!logs) return null
  const form = open || logs.length === 0
  return (
    <Sheet title={`${habit.icon} ${habit.name}`} onClose={onClose}>
      <label className="field">Date
        <input type="date" value={date} max={now} onChange={e => e.target.value && e.target.value <= now && setDate(e.target.value)} />
      </label>
      {logs.length > 0 && <>
        <h3>Logged {friendly(date, now).toLowerCase() === 'today' ? 'today' : `on ${friendly(date, now)}`}</h3>
        {logs.map(l => <LogRow key={l.id} log={l} habit={habit} />)}
      </>}
      {form
        ? <AddForm key={date} habit={habit} onAdd={async (a, n) => { await logHabit(habit, date, a, n); onClose() }} />
        : <button className="wide" onClick={() => setOpen(true)}>Add another</button>}
    </Sheet>
  )
}

function LogRow({ log, habit }: { log: HabitLog; habit: Habit }) {
  const [amount, setAmount] = useState(log.amount == null ? '' : num(log.amount))
  const [note, setNote] = useState(log.note)
  return (
    <div className="log-row">
      {habit.kind === 'amount' && <label className="amount"><input inputMode="decimal" aria-label={`Amount in ${habit.unit}`} value={amount}
        onChange={e => { setAmount(e.target.value); const n = parseAmount(e.target.value); if (n || !e.target.value) updateLog(log.id, { amount: n }) }} />{habit.unit}</label>}
      <input aria-label="Note" placeholder="Note" value={note} onChange={e => { setNote(e.target.value); updateLog(log.id, { note: e.target.value }) }} />
      <button onClick={() => { updateLog(log.id, { deleted: true }); say('Removed', () => updateLog(log.id, { deleted: false })) }}>Undo</button>
    </div>
  )
}

function AddForm({ habit, onAdd }: { habit: Habit; onAdd: (amount: number | null, note: string) => void }) {
  const [amount, setAmount] = useState(habit.usual_amount == null ? '' : num(habit.usual_amount))
  const [note, setNote] = useState('')
  const parsed = parseAmount(amount)
  const bad = habit.kind === 'amount' && parsed == null
  return (
    <form onSubmit={e => { e.preventDefault(); if (!bad) onAdd(habit.kind === 'amount' ? parsed : null, note.trim()) }}>
      {habit.kind === 'amount' && <label className="field">Amount{habit.unit && ` (${habit.unit})`}
        <input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>}
      <label className="field">Note, if you like<input value={note} onChange={e => setNote(e.target.value)} /></label>
      <button className="primary wide" disabled={bad}>Log it</button>
    </form>
  )
}
