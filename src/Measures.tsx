import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteMeasure, saveMeasure, setValue } from './db'
import { addDays, daysBetween, format, friendly } from './dates'
import { axisTicks, num, parseAmount, rolling, valueMap, type Rolling } from './logic'
import type { Measure } from './types'
import { Choice } from './forms'
import { say, Sheet, useToday } from './ui'

export function useMeasures() {
  return useLiveQuery(async () => {
    const [measures, logs] = await Promise.all([db.measures.toArray(), db.measure_logs.toArray()])
    return measures.filter(m => !m.deleted).sort((a, b) => a.sort_order - b.sort_order)
      .map(m => ({ ...m, values: valueMap(logs.filter(l => l.measure_id === m.id)) }))
  })
}
type MeasureRow = NonNullable<ReturnType<typeof useMeasures>>[number]
const round = (n: number) => n.toFixed(1)

export function Averages({ r, unit }: { r: Rolling | null; unit: string }) {
  if (!r) return <p className="soft">The 5-day numbers appear after your first entry.</p>
  return <div className="averages">
    <span><i className="key mean" /><b>{round(r.mean)}</b> {unit} <small>5-day average</small></span>
    <span><i className="key median" /><b>{round(r.median)}</b> {unit} <small>5-day median</small></span>
    {r.count < 5 && <small className="soft">from {r.count} {r.count === 1 ? 'day' : 'days'}</small>}
  </div>
}

function ValueInput({ measure: m, date }: { measure: MeasureRow; date: string }) {
  const stored = m.values.get(date)
  const [text, setText] = useState(stored == null ? '' : num(stored))
  const focused = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined), pending = useRef<(() => void) | null>(null)
  useEffect(() => { if (!focused.current) setText(stored == null ? '' : num(stored)) }, [stored])
  const flush = () => { clearTimeout(timer.current); pending.current?.(); pending.current = null }
  useEffect(() => flush, [])
  const wrong = text.trim() !== '' && parseAmount(text) == null
  const last = [...m.values].filter(([d]) => d < date).sort((a, b) => (a[0] < b[0] ? 1 : -1))[0]
  return (
    <label className="field measure-input"><span>{m.name}{m.unit && ` (${m.unit})`}</span>
      <input inputMode="decimal" autoComplete="off" value={text} placeholder={last ? num(last[1]) : ''} aria-invalid={wrong}
        onFocus={() => { focused.current = true }} onBlur={() => { focused.current = false; flush() }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        onChange={e => {
          const t = e.target.value, n = parseAmount(t)
          setText(t)
          clearTimeout(timer.current)
          pending.current = n != null || !t.trim() ? () => setValue(m.id, date, n) : null
          // A short pause, so that typing 82.4 does not first save 8.
          timer.current = setTimeout(flush, 800)
        }} />
      {wrong && <small className="error">Numbers only, such as 82.4</small>}
    </label>
  )
}

/** One box per measurement, with its 5-day numbers. */
export function MeasureBoxes({ date, chart }: { date: string; chart?: boolean }) {
  const list = useMeasures()?.filter(m => m.status === 'active')
  if (!list?.length) return null
  return <>{list.map(m => <div key={m.id + date} className="measure">
    <div className="measure-row"><ValueInput measure={m} date={date} /><Averages r={rolling(m.values, date)} unit={m.unit} /></div>
    {chart && m.values.size > 1 && <Chart measure={m} from={addDays(date, -29)} to={date} height={150} />}
  </div>)}</>
}

function Chart({ measure: m, from, to, height = 320 }: { measure: MeasureRow; from: string; to: string; height?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => { const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect() }, [])
  const n = daysBetween(from, to) + 1
  const points = useMemo(() => Array.from({ length: n }, (_, i) => { const date = addDays(from, i); return { date, value: m.values.get(date), r: rolling(m.values, date) } }), [m.values, from, n])
  const seen = points.flatMap(p => [p.value, p.r?.mean, p.r?.median]).filter(v => v != null)
  if (!seen.length) return <div ref={box}><p className="empty">Nothing logged in this period.</p></div>
  const ticks = axisTicks(Math.min(...seen), Math.max(...seen), height < 200 ? 3 : 5)
  const [lo, hi] = [ticks[0], ticks.at(-1)!]
  const pad = { l: 44, r: 12, t: 10, b: 26 }, w = Math.max(0, width - pad.l - pad.r), h = height - pad.t - pad.b
  const x = (i: number) => pad.l + (n > 1 ? (i / (n - 1)) * w : w / 2), y = (v: number) => pad.t + h - ((v - lo) / (hi - lo)) * h
  const line = (key: 'mean' | 'median') => {
    let d = '', pen = false
    points.forEach((p, i) => { if (p.r) { d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.r[key]).toFixed(1)}`; pen = true } else pen = false })
    return d
  }
  const labels = Math.max(2, Math.min(6, Math.floor(w / 110)))
  const dates = n < 2 ? [0] : [...new Set(Array.from({ length: labels }, (_, k) => Math.round((k * (n - 1)) / (labels - 1))))]
  const step = (by: number) => {
    let i = at === null ? (by > 0 ? -1 : n) : at
    do i += by; while (i >= 0 && i < n && !points[i].r)
    if (i >= 0 && i < n) setAt(i)
  }
  const p = at === null ? null : points[at]
  return (
    <div ref={box} className="chart" role="group" tabIndex={0} aria-label={`${m.name} chart. Use the left and right arrow keys to read values.`}
      onKeyDown={e => { if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) } if (e.key === 'ArrowRight') { e.preventDefault(); step(1) } if (e.key === 'Escape') setAt(null) }}
      onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)}
      onPointerMove={e => { const i = Math.round(((e.clientX - box.current!.getBoundingClientRect().left - pad.l) / (w || 1)) * (n - 1)); setAt(i >= 0 && i < n && points[i].r ? i : null) }}>
      {width > 0 && <svg width={width} height={height} aria-hidden>
        {ticks.map(t => <g key={t}><line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} /><text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{num(t)}</text></g>)}
        {dates.map(i => <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{format(points[i].date, n > 370 ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })}</text>)}
        {points.map((q, i) => q.value != null && <circle key={q.date} className="reading" cx={x(i)} cy={y(q.value)} r={n <= 100 ? 4 : 2} />)}
        <path className="mean-line" d={line('mean')} /><path className="median-line" d={line('median')} />
        {p && <><line className="crosshair" x1={x(at!)} x2={x(at!)} y1={pad.t} y2={pad.t + h} />
          <circle className="mean-dot" cx={x(at!)} cy={y(p.r!.mean)} r={4.5} /><circle className="median-dot" cx={x(at!)} cy={y(p.r!.median)} r={4.5} /></>}
      </svg>}
      {p && <div className="tooltip" role="status" style={x(at!) > width / 2 ? { right: width - x(at!) + 12 } : { left: x(at!) + 12 }}>
        <small>{format(p.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</small>
        <span><i className="key reading-key" /><b>{p.value == null ? 'Not logged' : `${num(p.value)} ${m.unit}`}</b></span>
        <span><i className="key mean" /><b>{round(p.r!.mean)}</b> average</span><span><i className="key median" /><b>{round(p.r!.median)}</b> median</span></div>}
    </div>
  )
}

type Range = '30' | '90' | '365' | 'all'
export function Measures() {
  const now = useToday()
  const list = useMeasures()?.filter(m => m.status === 'active')
  const [range, setRange] = useState<Range>('90')
  if (!list) return null
  return (
    <main className="measures">
      <h1>Measurements<small>Your numbers over time</small></h1>
      {!list.length && <p className="empty">Nothing to measure yet. <a href="#/settings">Add something in Settings</a></p>}
      {list.length > 0 && <Choice value={range} onChange={setRange} options={[['30', '30 days'], ['90', '90 days'], ['365', 'Year'], ['all', 'All']]} />}
      {list.map(m => {
        const dates = [...m.values.keys()].sort().reverse()
        const first = dates.at(-1) ?? now
        const wanted = range === 'all' ? first : addDays(now, 1 - Number(range))
        // Do not stretch a few days across an empty year.
        const from = [wanted < first ? first : wanted, addDays(now, -13)].sort()[0]
        const shown = dates.filter(d => d >= from)
        return <section key={m.id} className="card">
          <h2>{m.name}</h2>
          <div className="measure-row"><ValueInput measure={m} date={now} /><Averages r={rolling(m.values, now)} unit={m.unit} /></div>
          {dates.length > 0 && <>
            <div className="legend"><span><i className="key reading-key" />Each day, with the 5-day average and median as lines</span></div>
            <Chart key={range} measure={m} from={from} to={now} />
            <details><summary>Show as a table</summary><div className="table-scroll"><table className="numbers"><thead><tr><th>Day</th><th>{m.unit || 'Value'}</th><th>Average</th><th>Median</th></tr></thead>
              <tbody>{shown.map(d => { const r = rolling(m.values, d)!; return <tr key={d}><th scope="row">{friendly(d, now)}</th><td>{num(m.values.get(d)!)}</td><td>{round(r.mean)}</td><td>{round(r.median)}</td></tr> })}</tbody></table></div></details></>}
        </section>
      })}
    </main>
  )
}

export function MeasureSettings() {
  const list = useLiveQuery(async () => (await db.measures.toArray()).filter(m => !m.deleted).sort((a, b) => a.sort_order - b.sort_order))
  const [editing, setEditing] = useState<Measure | 'new' | null>(null)
  if (!list) return null
  return (
    <section>
      <h2>Measurements</h2>
      <p className="hint">Numbers you note once a day, with a 5-day average and median.</p>
      <ul className="list">{list.map(m => <li key={m.id}><button className="item" onClick={() => setEditing(m)}><span>{m.name}<small>{[m.unit, m.status === 'archived' && 'Archived'].filter(Boolean).join(' · ')}</small></span></button></li>)}</ul>
      <button className="primary" onClick={() => setEditing('new')}>Add measurement</button>
      {editing && <MeasureForm measure={editing === 'new' ? null : editing} order={list.length} onClose={() => setEditing(null)} />}
    </section>
  )
}
function MeasureForm({ measure, order, onClose }: { measure: Measure | null; order: number; onClose: () => void }) {
  const [f, setF] = useState({ name: measure?.name ?? '', unit: measure?.unit ?? '', status: measure?.status ?? 'active' as Measure['status'], sort_order: measure?.sort_order ?? order })
  return (
    <Sheet title={measure ? 'Edit measurement' : 'New measurement'} onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); if (!f.name.trim()) return; await saveMeasure({ ...f, name: f.name.trim(), unit: f.unit.trim() }, measure?.id); onClose() }}>
        <label className="field">Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">Unit<input placeholder="kg, cm, hours" value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} /></label>
        {measure && <div className="group"><span>Status</span><Choice value={f.status} onChange={status => setF({ ...f, status })} options={[['active', 'Active'], ['archived', 'Archived']]} /><p className="hint">Archiving hides it and keeps all values.</p></div>}
        <button className="primary wide" disabled={!f.name.trim()}>Save measurement</button>
        {measure && <button type="button" className="danger wide" onClick={async () => { if (confirm(`Delete ${measure.name} and all its values? Archiving keeps them instead.`)) { await deleteMeasure(measure.id); say(`${measure.name} deleted`); onClose() } }}>Delete with all values</button>}
      </form>
    </Sheet>
  )
}
