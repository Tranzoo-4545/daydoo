import { useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveGoal } from './db'
import { format, today } from './dates'
import { blankGoal, byDueDate, dueText, goalProgress, nextStep, num, parseAmount } from './logic'
import type { Fields, Goal, Step } from './types'
import { DecisionList, newDecision } from './Decisions'
import { Chips, Choice } from './forms'
import { newMoment, useMoments } from './Moment'
import { say, Sheet, useHabits, useToday } from './ui'

type Open = { view?: string; edit?: string | null; done?: string } | null
let open: Open = null
const subs = new Set<() => void>()
const show = (o: Open) => { open = o; subs.forEach(f => f()) }
export const viewGoal = (id: string) => show({ view: id })
export const newGoal = () => show({ edit: null })

/** All goals with their progress, soonest date first. */
export function useGoals() {
  const now = useToday()
  return useLiveQuery(async () => {
    const [goals, moments, logs] = await Promise.all([db.goals.toArray(), db.moments.toArray(), db.habit_logs.toArray()])
    return goals.filter(g => !g.deleted).sort(byDueDate).map(g => ({ ...g, progress: goalProgress(g, moments, logs, now) }))
  }, [now])
}
export type GoalRow = NonNullable<ReturnType<typeof useGoals>>[number]

export const Bar = ({ done, target, label }: { done: number; target: number; label: string }) =>
  <span className="bar" role="progressbar" aria-label={label} aria-valuenow={done} aria-valuemin={0} aria-valuemax={target}><i style={{ width: `${target ? Math.min(100, (done / target) * 100) : 0}%` }} /></span>

export async function finishGoal(g: Goal) {
  await saveGoal({ status: 'done', done_on: today() }, g.id)
  show({ done: g.id })
}
export async function tickStep(g: Goal, s: Step, done = !s.done) {
  const put = (d: boolean) => (x: Step) => (x.id === s.id ? { ...x, done: d } : x)
  await saveGoal({ steps: g.steps.map(put(done)) }, g.id)
  if (done) say(`${s.text} done`, async () => { const now = await db.goals.get(g.id); if (now) saveGoal({ steps: now.steps.map(put(false)) }, g.id) })
}
/** The next step of a long-term goal, or a one-off goal itself, with a box to tick. */
export function NextStep({ goal }: { goal: Goal }) {
  const s = nextStep(goal)
  if (goal.type === 'one') return <label className="check"><input type="checkbox" checked={false} onChange={() => finishGoal(goal)} /><span>{goal.title}</span></label>
  return s ? <label className="check"><input type="checkbox" checked={false} onChange={() => tickStep(goal, s)} /><span>{s.text}</span></label> : null
}
export const amountText = (g: GoalRow) => `${num(g.progress.done)} of ${num(g.progress.target)}${g.type === 'long' ? ' steps' : g.unit ? ' ' + g.unit : ''}`

function GoalCard({ goal: g }: { goal: GoalRow }) {
  const now = useToday()
  const s = nextStep(g)
  return (
    <button className="goal" onClick={() => viewGoal(g.id)}>
      <strong>{g.title}</strong>
      {g.type !== 'one' && g.progress.target > 0 && <><Bar {...g.progress} label={g.title} /><span>{amountText(g)}</span></>}
      {g.type === 'long' && !g.steps.length && <span className="soft">Add the first step</span>}
      {g.status === 'active' && s && <span>Next: {s.text}</span>}
      <span className="soft">{[g.area, g.status === 'active' ? dueText(g, now) : g.status === 'done' && g.done_on ? `Done ${format(g.done_on, { day: 'numeric', month: 'long', year: 'numeric' })}` : g.status === 'dropped' ? 'Dropped' : ''].filter(Boolean).join(' · ')}</span>
    </button>
  )
}

export function Goals({ tab }: { tab: 'goals' | 'decisions' }) {
  const goals = useGoals()
  if (!goals) return null
  const group = (title: string, list: GoalRow[]) => list.length > 0 &&
    <section><h2>{title}</h2><div className="goal-grid">{list.map(g => <GoalCard key={g.id} goal={g} />)}</div></section>
  const active = goals.filter(g => g.status === 'active')
  const archive = goals.filter(g => g.status === 'done' || g.status === 'dropped').sort((a, b) => (b.done_on ?? '').localeCompare(a.done_on ?? ''))
  return (
    <main className="goals">
      <div className="head"><h1>{tab === 'goals' ? 'Goals' : 'Decisions'}</h1>{tab === 'goals' ? <button className="primary" onClick={newGoal}>Add goal</button> : <button className="primary" onClick={newDecision}>Add decision</button>}</div>
      <Choice value={tab} onChange={t => { location.hash = '#/' + t }} options={[['goals', 'Goals'], ['decisions', 'Decisions']]} />
      {tab === 'decisions' ? <DecisionList /> : <>
      {!goals.length && <p className="empty">Something to count, a bigger plan with steps, or a single thing you want to do.</p>}
      {group('Counted', active.filter(g => g.type === 'counted'))}
      {group('Long-term', active.filter(g => g.type === 'long'))}
      {group('One-off', active.filter(g => g.type === 'one'))}
      {group('Paused', goals.filter(g => g.status === 'paused'))}
      {archive.length > 0 && <details><summary>Archive ({archive.length})</summary><div className="goal-grid">{archive.map(g => <GoalCard key={g.id} goal={g} />)}</div></details>}
      </>}
    </main>
  )
}

export function GoalLayer() {
  const o = useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => open)
  const goals = useGoals()
  if (!o || !goals) return null
  if (o.edit !== undefined) return <GoalForm key={o.edit ?? 'new'} goal={goals.find(g => g.id === o.edit)} areas={[...new Set(goals.map(g => g.area).filter(Boolean))]} />
  const g = goals.find(x => x.id === (o.view ?? o.done))
  if (!g) return null
  return o.done ? (
    <Sheet title={`${g.title}: done!`} onClose={() => show(null)}>
      <p>Well done. Would you like to remember it as a moment?</p>
      <button className="primary wide" onClick={() => { show(null); newMoment(today(), { title: g.title, goal_ids: [g.id] }) }}>Create a moment</button>
      <button className="wide" onClick={() => show(null)}>No, just finish it</button>
      <button className="quiet wide" onClick={async () => { await saveGoal({ status: 'active', done_on: null }, g.id); show({ view: g.id }) }}>Undo, it is not done yet</button>
    </Sheet>
  ) : <GoalView key={g.id} goal={g} />
}

function GoalView({ goal: g }: { goal: GoalRow }) {
  const now = useToday()
  const [dropping, setDropping] = useState(false)
  const [reason, setReason] = useState('')
  const set = (p: Partial<Goal>) => saveGoal(p, g.id)
  const active = g.status === 'active'
  const reached = g.type !== 'one' && g.progress.target > 0 && g.progress.done >= g.progress.target
  return (
    <Sheet title={g.title} onClose={() => show(null)}>
      {(g.area || g.target_date) && <p className="soft">{[g.area, dueText(g, now)].filter(Boolean).join(' · ')}</p>}
      {g.why && <p className="text">{g.why}</p>}
      {g.type !== 'one' && g.progress.target > 0 && <div className="group"><Bar {...g.progress} label={g.title} /><span>{amountText(g)}</span></div>}
      {g.type === 'counted' && <div className="row by-hand"><span className="soft">Added by hand: {num(g.manual_count)}</span>
        <button aria-label="One less" disabled={g.manual_count <= 0} onClick={() => set({ manual_count: Math.max(0, g.manual_count - 1) })}>−1</button>
        <button aria-label="One more" onClick={() => set({ manual_count: g.manual_count + 1 })}>+1</button></div>}
      {g.type === 'long' && <Steps goal={g} />}
      {g.status === 'dropped' && g.drop_reason && <p className="text">Dropped: {g.drop_reason}</p>}
      {active && <button className={reached || g.type === 'one' ? 'primary wide' : 'wide'} onClick={() => finishGoal(g)}>{reached ? 'You made it! Mark as done' : 'Mark as done'}</button>}
      {!active && <button className="primary wide" onClick={() => set({ status: 'active', done_on: null, drop_reason: '' })}>Make it active again</button>}
      {dropping ? <form onSubmit={async e => { e.preventDefault(); await set({ status: 'dropped', done_on: now, drop_reason: reason.trim() }); show(null); say(`${g.title} dropped`, () => set({ status: 'active', done_on: null, drop_reason: '' })) }}>
        <label className="field">Reason, if you like<input autoFocus value={reason} onChange={e => setReason(e.target.value)} /></label>
        <div className="row"><button>Drop goal</button><button type="button" className="quiet" onClick={() => setDropping(false)}>Keep it</button></div></form>
        : <div className="row"><button onClick={() => show({ edit: g.id })}>Edit</button>
          {active && <button onClick={() => set({ status: 'paused' })}>Pause</button>}
          {(active || g.status === 'paused') && <button onClick={() => setDropping(true)}>Drop</button>}
          <button className="danger" onClick={async () => { await set({ deleted: true }); show(null); say(`${g.title} deleted`, () => set({ deleted: false })) }}>Delete</button></div>}
    </Sheet>
  )
}

function Steps({ goal: g }: { goal: Goal }) {
  const [text, setText] = useState('')
  const next = nextStep(g)
  const put = (steps: Step[]) => saveGoal({ steps }, g.id)
  const move = (i: number, by: number) => { const s = [...g.steps]; [s[i], s[i + by]] = [s[i + by], s[i]]; put(s) }
  return (
    <div className="group"><span>Steps</span>
      {g.steps.map((s, i) => <div key={s.id} className="step">
        <input type="checkbox" aria-label={`${s.text} done`} checked={s.done} onChange={() => tickStep(g, s)} />
        <StepText step={s} onSave={t => put(g.steps.map(x => (x.id === s.id ? { ...x, text: t } : x)))} />
        {!s.done && <button className={s.id === next?.id ? 'next on' : 'next'} aria-pressed={s.id === next?.id} onClick={() => saveGoal({ next_step_id: s.id }, g.id)}>Next</button>}
        <button className="quiet" aria-label={`Move ${s.text} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
        <button className="quiet" aria-label={`Remove ${s.text}`} onClick={() => { put(g.steps.filter(x => x.id !== s.id)); say(`${s.text} removed`, () => put(g.steps)) }}>×</button>
      </div>)}
      <form className="step" onSubmit={e => { e.preventDefault(); if (text.trim()) { put([...g.steps, { id: crypto.randomUUID(), text: text.trim(), done: false }]); setText('') } }}>
        <input aria-label="New step" placeholder="Add a step" value={text} onChange={e => setText(e.target.value)} /><button disabled={!text.trim()}>Add</button></form>
    </div>
  )
}
function StepText({ step, onSave }: { step: Step; onSave: (t: string) => void }) {
  const [text, setText] = useState(step.text)
  return <input className={step.done ? 'step-done' : ''} aria-label="Step" value={text} onChange={e => setText(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} onBlur={() => { if (text.trim() && text.trim() !== step.text) onSave(text.trim()); else setText(step.text) }} />
}

function GoalForm({ goal, areas }: { goal?: GoalRow; areas: string[] }) {
  const now = useToday()
  const habits = useHabits(), data = useMoments()
  const [f, setF] = useState<Fields<Goal>>(() => {
    if (!goal) return { ...blankGoal, start_date: now }
    const { id, deleted, updated_at, dirty, rev, progress, ...rest } = goal
    return rest
  })
  const [target, setTarget] = useState(num(f.target_value ?? 10))
  if (!habits || !data) return null
  const up = (p: Partial<Fields<Goal>>) => setF({ ...f, ...p })
  const value = parseAmount(target)
  const wrongEnd = !!f.start_date && !!f.target_date && f.target_date < f.start_date
  const ok = f.title.trim() && !wrongEnd && (f.type !== 'counted' || value)
  const flip = (key: 'habit_ids' | 'type_ids', id: string) => up({ [key]: f[key].includes(id) ? f[key].filter(x => x !== id) : [...f[key], id] })
  const year = Number(now.slice(0, 4))
  const hasAmount = habits.some(h => h.kind === 'amount' && f.habit_ids.includes(h.id))
  const save = async () => {
    // Steps and hand counts are changed in the goal itself, so they are not written from here.
    const { steps, next_step_id, manual_count, ...rest } = f
    const out = { ...rest, title: f.title.trim(), area: f.area.trim(), unit: f.unit.trim(), target_value: f.type === 'counted' ? value : null, count_what: hasAmount ? f.count_what : 'times' as const }
    const id = await saveGoal(goal ? out : { ...out, steps, next_step_id, manual_count }, goal?.id)
    say(`${out.title} saved`)
    show(goal || f.type === 'long' ? { view: id } : null)
  }
  return (
    <Sheet title={goal ? 'Edit goal' : 'New goal'} wide onClose={() => show(goal ? { view: goal.id } : null)}>
      <form onSubmit={e => { e.preventDefault(); if (ok) save() }}>
        <label className="field">What is the goal?<input autoFocus={!goal} value={f.title} onChange={e => up({ title: e.target.value })} /></label>
        <div className="group"><span>Kind</span><Choice value={f.type} onChange={type => up({ type })} options={[['counted', 'Reach a number'], ['long', 'Bigger plan with steps'], ['one', 'One single thing']]} /></div>
        {f.type === 'counted' && <>
          <div className="pair"><label className="field">Number to reach<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} /></label>
            <label className="field">Of what?<input placeholder="concerts, km" value={f.unit} onChange={e => up({ unit: e.target.value })} /></label></div>
          <div className="group"><span>Count these moments automatically</span><div className="choice">{data.types.map(t => <button type="button" key={t.id} aria-pressed={f.type_ids.includes(t.id)} onClick={() => flip('type_ids', t.id)}>{t.icon} {t.name}</button>)}</div></div>
          <Chips label="Or moments with these tags" value={f.tags} known={data.tags} onChange={tags => setF(old => ({ ...old, tags }))} /></>}
        {habits.length > 0 && <div className="group"><span>{f.type === 'counted' ? 'Count these habits and activities' : 'Related habits and activities'}</span><div className="choice">{habits.filter(h => h.status !== 'archived' || f.habit_ids.includes(h.id)).map(h => <button type="button" key={h.id} aria-pressed={f.habit_ids.includes(h.id)} onClick={() => flip('habit_ids', h.id)}>{h.icon} {h.name}</button>)}</div>
          {f.type === 'counted' && hasAmount && <Choice value={f.count_what} onChange={count_what => up({ count_what })} options={[['times', 'Count days'], ['amount', 'Add up amounts']]} />}
          {f.type === 'counted' && <p className="hint">Leave everything unselected to count by hand with a +1 button.</p>}</div>}
        <div className="group"><div className="pair">
          <label className="field">Start<input type="date" value={f.start_date ?? ''} onChange={e => up({ start_date: e.target.value || null })} /></label>
          <label className="field">Target date<input type="date" value={f.target_date ?? ''} onChange={e => up({ target_date: e.target.value || null })} /></label></div>
          <div className="row">{[year, year + 1].map(y => <button type="button" key={y} className="chip" onClick={() => up({ start_date: `${y}-01-01`, target_date: `${y}-12-31` })}>All of {y}</button>)}
            <button type="button" className="chip" onClick={() => up({ start_date: null, target_date: null })}>No dates</button></div>
          {f.type === 'counted' && <p className="hint">Only things between these dates count.</p>}
          {wrongEnd && <p className="error" role="alert">The target date is before the start.</p>}</div>
        <label className="field">Why does it matter?<textarea rows={2} value={f.why} onChange={e => up({ why: e.target.value })} /></label>
        <label className="field">Life area<input list="areas" placeholder="Health, music, family" value={f.area} onChange={e => up({ area: e.target.value })} /><datalist id="areas">{areas.map(a => <option key={a} value={a} />)}</datalist></label>
        <button className="primary wide" disabled={!ok}>Save goal</button>
      </form>
    </Sheet>
  )
}

/** Up to three next steps, for Today. */
export function TodaySteps() {
  const goals = useGoals()
  const steps = (goals ?? []).filter(g => g.status === 'active' && nextStep(g)).slice(0, 3)
  if (!steps.length) return null
  return <section className="next-steps"><h2>Next steps</h2>{steps.map(g => <div key={g.id}><NextStep goal={g} /><button className="link" onClick={() => viewGoal(g.id)}>{g.title}</button></div>)}</section>
}
