import { Fragment, useState } from 'react'
import { addHabit, deleteHabit, updateHabit } from './db'
import { blankHabit, grouped, isActivity, num, parseAmount } from './logic'
import type { Fields, Habit } from './types'
import { logout } from './session'
import { BackupSettings } from './BackupSettings'
import { MeasureSettings } from './Measures'
import { Choice, ColorPicker, IconPicker } from './forms'
import { LabelSettings, StorageSettings, TypeSettings } from './MomentSettings'
import { VibeSettings } from './Vibes'
import { say, Sheet, useHabits } from './ui'

const icons = ['💪', '🏃', '🚶', '🚴', '🏊', '⚽', '🧘', '😴', '📖', '🎮', '📺', '🎲', '✍️', '🎸', '🎨', '🌱', '🍎', '💧', '☕', '🍺', '🧹', '📞', '⭐']
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function Settings() {
  const habits = useHabits()
  const [editing, setEditing] = useState<Habit | Habit['mode'] | null>(null)
  const [theme, setTheme] = useState(localStorage.getItem('theme') ?? 'auto')
  if (!habits) return null
  const current = habits.filter(h => h.status !== 'archived')
  const archived = habits.filter(h => h.status === 'archived')
  const move = async (i: number, by: number) => {
    const next = [...current]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    for (const [n, h] of next.entries()) if (h.sort_order !== n) await updateHabit(h.id, { sort_order: n })
  }
  const pickTheme = (t: string) => {
    setTheme(t)
    localStorage.setItem('theme', t)
    if (t === 'auto') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = t
  }
  return (
    <main>
      <h1>Settings</h1>
      <section>
        <h2>Habits and activities</h2>
        <p className="hint">Habits are things you want to build, with a target. Activities are things you just track. To switch one, open it and change its type.</p>
        {grouped(current).map(([title, list]) => <Fragment key={title}><h3>{title}</h3><ul className="list">{list.map((h, i) => (
          <li key={h.id} className={`c-${h.color}`}>
            <button className="item" onClick={() => setEditing(h)}><span className="dot">{h.icon}</span><span>{h.name}<small>{describe(h)}</small></span></button>
            <button className="quiet" aria-label={`Move ${h.name} up`} disabled={i === 0} onClick={() => move(current.indexOf(h), -1)}>↑</button>
            <button className="quiet" aria-label={`Move ${h.name} down`} disabled={i === list.length - 1} onClick={() => move(current.indexOf(h), 1)}>↓</button>
          </li>))}</ul></Fragment>)}
        <div className="row"><button className="primary" onClick={() => setEditing('target')}>Add habit</button>
          <button className="primary" onClick={() => setEditing('record')}>Add activity</button></div>
        {archived.length > 0 && <details><summary>Archived ({archived.length})</summary>
          <ul className="list">{archived.map(h => <li key={h.id} className={`c-${h.color}`}>
            <button className="item" onClick={() => setEditing(h)}><span className="dot">{h.icon}</span><span>{h.name}</span></button></li>)}</ul></details>}
      </section>
      <MeasureSettings />
      <TypeSettings />
      <LabelSettings />
      <VibeSettings />
      <section>
        <h2>Appearance</h2>
        <Choice value={theme} onChange={pickTheme} options={[['auto', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']]} />
      </section>
      <BackupSettings />
      <StorageSettings />
      <section>
        <h2>Account</h2>
        <button onClick={logout}>Log out</button>
      </section>
      {editing && <HabitForm habit={typeof editing === 'string' ? null : editing} mode={typeof editing === 'string' ? editing : editing.mode} order={current.length} onClose={() => setEditing(null)} />}
    </main>
  )
}

function describe(h: Habit) {
  const target = isActivity(h) ? h.kind === 'amount' && h.unit
    : h.kind === 'amount' && h.target_type === 'amount' ? `${num(h.target_value)} ${h.unit} per ${h.target_period}`
    : `${num(h.target_value)}× per ${h.target_period}`
  return [target, h.season.length && h.season.map(m => months[m - 1]).join(', '), h.status === 'paused' && 'Paused'].filter(Boolean).join(' · ')
}

function HabitForm({ habit, mode, order, onClose }: { habit: Habit | null; mode: Habit['mode']; order: number; onClose: () => void }) {
  const [f, setF] = useState<Fields<Habit>>(() => {
    if (!habit) return { ...blankHabit, mode, sort_order: order }
    const { id, deleted, updated_at, dirty, rev, ...fields } = habit
    return fields
  })
  const [usual, setUsual] = useState(f.usual_amount == null ? '' : num(f.usual_amount))
  const [target, setTarget] = useState(num(f.target_value))
  const up = (p: Partial<Fields<Habit>>) => setF({ ...f, ...p })
  const goal = parseAmount(target)
  const word = isActivity(f) ? 'activity' : 'habit'
  const ok = f.name.trim() && f.icon.trim() && (f.mode === 'record' || goal)
  const save = async () => {
    const out = {
      ...f, name: f.name.trim(), icon: f.icon.trim(), unit: f.unit.trim(), target_value: goal ?? f.target_value,
      usual_amount: f.kind === 'amount' ? parseAmount(usual) : null,
      target_type: f.kind === 'tick' ? 'days' as const : f.target_type, season: [...f.season].sort((a, b) => a - b),
    }
    if (habit) await updateHabit(habit.id, out)
    else await addHabit(out)
    say(`${out.name} saved`)
    onClose()
  }
  return (
    <Sheet title={`${habit ? 'Edit' : 'New'} ${word}`} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (ok) save() }}>
        <div className="group"><span>Type</span>
          <Choice value={f.mode} onChange={mode => up({ mode })} options={[['target', 'Habit'], ['record', 'Activity']]} />
          <p className="hint">{isActivity(f) ? 'Something you just want to track. No target.' : 'Something you want to build, with a target.'}</p></div>
        <label className="field">Name<input value={f.name} onChange={e => up({ name: e.target.value })} /></label>
        <IconPicker value={f.icon} options={icons} onChange={icon => up({ icon })} />
        <ColorPicker value={f.color} onChange={color => up({ color })} />
        <div className="group"><span>What do you log?</span>
          <Choice value={f.kind} onChange={kind => up({ kind })} options={[['tick', 'Just done'], ['amount', 'An amount']]} /></div>
        {f.kind === 'amount' && <div className="pair">
          <label className="field">Unit<input placeholder="minutes, km" value={f.unit} onChange={e => up({ unit: e.target.value })} /></label>
          <label className="field">Usual amount<input inputMode="decimal" value={usual} onChange={e => setUsual(e.target.value)} /></label>
          <p className="hint">One tap logs the usual amount. Leave it empty to be asked each time.</p></div>}
        {!isActivity(f) && <div className="group"><span>Target</span>
          {f.kind === 'amount' && <Choice value={f.target_type} onChange={target_type => up({ target_type })}
            options={[['days', 'Count days'], ['amount', `Add up ${f.unit || 'amounts'}`]]} />}
          <div className="target"><input aria-label="Target" inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} />
            <span>{f.kind === 'amount' && f.target_type === 'amount' ? f.unit : 'days'} per</span>
            <Choice value={f.target_period} onChange={target_period => up({ target_period })} options={[['week', 'week'], ['month', 'month']]} /></div></div>}
        <div className="group"><span>Season</span><div className="months">
          {months.map((m, i) => <button type="button" key={m} aria-pressed={f.season.includes(i + 1)}
            onClick={() => up({ season: f.season.includes(i + 1) ? f.season.filter(x => x !== i + 1) : [...f.season, i + 1] })}>{m}</button>)}</div>
          <p className="hint">Pick months to show it only then. None picked means all year.</p></div>
        {habit && <div className="group"><span>Status</span>
          <Choice value={f.status} onChange={status => up({ status })} options={[['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']]} />
          <p className="hint">Archiving keeps all history.</p></div>}
        <button className="primary wide" disabled={!ok}>Save {word}</button>
        {habit && <button type="button" className="danger wide" onClick={async () => {
          if (confirm(`Delete ${habit.name} and everything logged for it? Archiving keeps the history instead.`)) { await deleteHabit(habit.id); onClose() }
        }}>Delete {word} and its history</button>}
      </form>
    </Sheet>
  )
}
