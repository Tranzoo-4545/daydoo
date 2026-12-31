import { useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveDecision } from './db'
import { addMonths, format, today } from './dates'
import { decisionDue, dueText } from './logic'
import type { Decision } from './types'
import { Chips, Choice } from './forms'
import { say, Sheet, useToday } from './ui'

type Open = { view?: string; edit?: string | null } | null
let open: Open = null
const subs = new Set<() => void>()
const show = (o: Open) => { open = o; subs.forEach(f => f()) }
export const viewDecision = (id: string) => show({ view: id })
export const newDecision = () => show({ edit: null })
const long = (d: string) => format(d, { day: 'numeric', month: 'long', year: 'numeric' })

export const useDecisions = () => useLiveQuery(async () => (await db.decisions.toArray()).filter(d => !d.deleted)
  .sort((a, b) => (a.decide_by ?? '9999').localeCompare(b.decide_by ?? '9999') || a.title.localeCompare(b.title, 'cs')))

function DecisionCard({ d, now }: { d: Decision; now: string }) {
  const thought = d.thoughts.at(-1)
  return (
    <button className="goal" onClick={() => viewDecision(d.id)}>
      <strong>{d.title}</strong>
      {d.status === 'decided' ? <><span>{d.choice}</span><span className="soft">Decided {long(d.decided_on!)}</span></>
        : <>{d.options.length > 0 && <span>{d.options.join(' / ')}</span>}
          {thought && <span className="soft">{thought.text}</span>}
          {d.decide_by && <span className="soft">{dueText({ target_date: d.decide_by }, now)}</span>}</>}
      {decisionDue(d, now) === 'look back' && <span className="pill">How did it turn out?</span>}
    </button>
  )
}

export function DecisionList() {
  const now = useToday()
  const all = useDecisions()
  if (!all) return null
  const undecided = all.filter(d => d.status === 'open')
  const decided = all.filter(d => d.status === 'decided').sort((a, b) => b.decided_on!.localeCompare(a.decided_on!))
  return <>
    {!all.length && <p className="empty">Things you will want to choose one day. Note them here, add thoughts as they come, and decide when you are ready.</p>}
    {undecided.length > 0 && <section><h2>Still open</h2><div className="goal-grid">{undecided.map(d => <DecisionCard key={d.id} d={d} now={now} />)}</div></section>}
    {decided.length > 0 && <section><h2>Decided</h2><div className="goal-grid">{decided.map(d => <DecisionCard key={d.id} d={d} now={now} />)}</div></section>}
  </>
}

/** For the Dashboard: only what has a date coming up. Nothing at all otherwise. */
export function DecisionsDue() {
  const now = useToday()
  const due = useDecisions()?.filter(d => decisionDue(d, now))
  if (!due?.length) return null
  return (
    <section className="card"><header><h2>Decisions</h2><a href="#/decisions">All decisions</a></header>
      {due.map(d => <div key={d.id} className="goal-row"><button className="link" onClick={() => viewDecision(d.id)}>{d.title}</button>
        <small>{decisionDue(d, now) === 'decide' ? dueText({ target_date: d.decide_by }, now) : `You chose: ${d.choice}. How did it turn out?`}</small></div>)}
    </section>
  )
}

export function DecisionLayer() {
  const o = useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => open)
  const all = useDecisions()
  if (!o || !all) return null
  if (o.edit !== undefined) return <DecisionForm key={o.edit ?? 'new'} decision={all.find(d => d.id === o.edit)} />
  const d = all.find(x => x.id === o.view)
  return d ? <DecisionView key={d.id + d.status} d={d} /> : null
}

function DecisionForm({ decision }: { decision?: Decision }) {
  const [f, setF] = useState({ title: decision?.title ?? '', notes: decision?.notes ?? '', options: decision?.options ?? [], decide_by: decision?.decide_by ?? null as string | null })
  const back = () => show(decision ? { view: decision.id } : null)
  return (
    <Sheet title={decision ? 'Edit decision' : 'New decision'} onClose={back}>
      <form onSubmit={async e => {
        e.preventDefault()
        if (!f.title.trim()) return
        await saveDecision({ ...f, title: f.title.trim(), ...(!decision && { thoughts: [], status: 'open', choice: '', reason: '', decided_on: null, look_back_on: null, outcome: '' }) }, decision?.id)
        say(`${f.title.trim()} saved`)
        back()
      }}>
        <label className="field">What do you need to decide?<input autoFocus={!decision} placeholder="New laptop, or repair the old one?" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
        <Chips label="Options, if you know them" value={f.options} known={[]} onChange={options => setF(old => ({ ...old, options }))} />
        <label className="field">Notes<textarea rows={3} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></label>
        <label className="field">Decide by, if there is a date<input type="date" value={f.decide_by ?? ''} onChange={e => setF({ ...f, decide_by: e.target.value || null })} /></label>
        <button className="primary wide" disabled={!f.title.trim()}>Save decision</button>
      </form>
    </Sheet>
  )
}

type Later = '0' | '1' | '3' | '12'
function DecisionView({ d }: { d: Decision }) {
  const now = useToday()
  const [thought, setThought] = useState('')
  const [deciding, setDeciding] = useState(false)
  const [choice, setChoice] = useState(d.choice)
  const [reason, setReason] = useState(d.reason)
  const [later, setLater] = useState<Later>('3')
  const [outcome, setOutcome] = useState(d.outcome)
  const set = (p: Partial<Decision>) => saveDecision(p, d.id)
  const asked = decisionDue(d, now) === 'look back'
  return (
    <Sheet title={d.title} onClose={() => show(null)} mayClose={() => !(thought.trim() || (deciding && choice.trim()) || outcome.trim() !== d.outcome) || confirm('Close without saving what you wrote?')}>
      {d.status === 'open' && d.decide_by && <p className="soft">{dueText({ target_date: d.decide_by }, now)}</p>}
      {d.status === 'decided' && <div className="chosen"><small>Decided {long(d.decided_on!)}</small><strong>{d.choice}</strong>{d.reason && <p className="text">{d.reason}</p>}</div>}
      {d.status === 'decided' && <form onSubmit={async e => { e.preventDefault(); await set({ outcome: outcome.trim(), look_back_on: null }); setOutcome(outcome.trim()); say('Saved') }}>
        <label className="field">How did it turn out?<textarea rows={3} value={outcome} onChange={e => setOutcome(e.target.value)} /></label>
        <div className="row"><button className={asked ? 'primary' : ''} disabled={outcome.trim() === d.outcome}>Save</button>
          {asked && <button type="button" className="quiet" onClick={() => { set({ look_back_on: null }); show(null) }}>Do not ask again</button>}</div>
        {d.look_back_on && !asked && <p className="hint">Daydoo will ask on {long(d.look_back_on)}.</p>}</form>}
      {d.options.length > 0 && <div className="group"><span>Options</span><ul className="plain">{d.options.map(o => <li key={o}>{o}</li>)}</ul></div>}
      {d.notes && <p className="text">{d.notes}</p>}
      {(d.thoughts.length > 0 || d.status === 'open') && <div className="group"><span>Thoughts</span>
        {d.thoughts.map(t => <div key={t.id} className="thought"><p className="text"><small>{long(t.date)}</small>{t.text}</p>
          <button className="quiet" aria-label="Remove thought" onClick={() => { const before = d.thoughts; set({ thoughts: before.filter(x => x.id !== t.id) }); say('Thought removed', () => set({ thoughts: before })) }}>×</button></div>)}
        {d.status === 'open' && <form className="step" onSubmit={async e => { e.preventDefault(); if (!thought.trim()) return; await set({ thoughts: [...d.thoughts, { id: crypto.randomUUID(), date: now, text: thought.trim() }] }); setThought('') }}>
          <input aria-label="New thought" placeholder="Add a thought" value={thought} onChange={e => setThought(e.target.value)} /><button disabled={!thought.trim()}>Add</button></form>}</div>}
      {deciding ? <form className="deciding" onSubmit={async e => {
        e.preventDefault()
        if (!choice.trim()) return
        const day = today()
        await set({ status: 'decided', choice: choice.trim(), reason: reason.trim(), decided_on: day, look_back_on: later === '0' ? null : addMonths(day, Number(later)) })
        show(null)
        say('Decided', () => set({ status: 'open', decided_on: null, look_back_on: null }))
      }}>
        {d.options.length > 0 && <div className="choice">{d.options.map(o => <button type="button" key={o} aria-pressed={choice === o} onClick={() => setChoice(o)}>{o}</button>)}</div>}
        <label className="field">What did you decide?<input value={choice} placeholder="Not deciding is fine too" onChange={e => setChoice(e.target.value)} /></label>
        <label className="field">Why? Your later self may ask<textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <div className="group"><span>Ask me how it turned out</span><Choice value={later} onChange={setLater} options={[['1', 'In a month'], ['3', 'In 3 months'], ['12', 'In a year'], ['0', 'Never']]} /></div>
        <div className="row"><button className="primary" disabled={!choice.trim()}>Save my decision</button><button type="button" className="quiet" onClick={() => setDeciding(false)}>Not yet</button></div>
      </form> : d.status === 'open' && <button className="primary wide" onClick={() => setDeciding(true)}>I have decided</button>}
      {!deciding && <div className="row"><button onClick={() => show({ edit: d.id })}>Edit</button>
        {d.status === 'decided' && <button onClick={() => set({ status: 'open', decided_on: null, look_back_on: null })}>Open it again</button>}
        <button className="danger" onClick={async () => { await set({ deleted: true }); show(null); say(`${d.title} deleted`, () => set({ deleted: false })) }}>Delete</button></div>}
    </Sheet>
  )
}
