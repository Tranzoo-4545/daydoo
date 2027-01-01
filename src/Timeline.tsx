import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { format, friendly } from './dates'
import { coverOf, covers, logTotals, monthGrid, noFilter, num, shiftMonth, timeline, type Day, type Filter } from './logic'
import type { Habit, HabitLog, Moment } from './types'
import { viewDecision } from './Decisions'
import { DayCard, moods } from './DayCard'
import { Choice } from './forms'
import { MomentCard, newMoment, Picture, useMoments, type MomentData } from './Moment'
import { MusicCredit, MusicOfDay, useMusic } from './Music'
import { musicSummary, songs } from './lastfm'
import { Sheet, useToday } from './ui'

export function Timeline() {
  const now = useToday()
  const data = useMoments()
  const rest = useLiveQuery(async () => {
    const [entries, logs, habits, decisions] = await Promise.all([db.day_entries.toArray(), db.habit_logs.toArray(), db.habits.toArray(), db.decisions.toArray()])
    return { entries, logs, habits, decisions }
  })
  const [filter, setFilter] = useState<Filter>(noFilter)
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const [month, setMonth] = useState(now.slice(0, 7))
  const [limit, setLimit] = useState(40)
  const [day, setDay] = useState<string | null>(null)
  const days = useMemo(() => data && rest && timeline({ ...data, ...rest }, view === 'calendar' ? { ...filter, year: '' } : filter), [data, rest, filter, view])
  if (!data || !rest || !days) return null
  const set = (p: Partial<Filter>) => { setFilter({ ...filter, ...p }); setLimit(40) }
  const years = [...new Set([...data.moments, ...rest.entries, ...rest.logs].filter(r => !r.deleted).map(r => r.date.slice(0, 4)))].sort().reverse()
  const filtered = Object.values(filter).some(Boolean)
  const select = (label: string, key: keyof Filter, options: [string, string][]) => options.length > 0 &&
    <select aria-label={label} value={filter[key]} onChange={e => set({ [key]: e.target.value })}>
      <option value="">{label}</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
  const same = (l: string[]) => l.map(x => [x, x] as [string, string])
  return (
    <main className={view === 'calendar' ? 'timeline wide' : 'timeline'}>
      <div className="head"><h1>Timeline</h1><button className="primary" onClick={() => newMoment()}>Add moment</button></div>
      <Choice value={view} onChange={setView} options={[['list', 'List'], ['calendar', 'Calendar']]} />
      <div className="filters">
        <input type="search" aria-label="Search" placeholder="Search" value={filter.text} onChange={e => set({ text: e.target.value })} />
        {select('Any type', 'type', data.types.map(t => [t.id, `${t.icon} ${t.name}`]))}
        {select('Any tag', 'tag', same(data.tags))}
        {select('Anyone', 'person', same(data.people))}
        {view === 'list' && select('Any year', 'year', same(years))}
        {filtered && <button className="quiet" onClick={() => set(noFilter)}>Clear</button>}
      </div>
      {view === 'calendar' ? <Calendar month={month} setMonth={setMonth} days={days} data={data} habits={rest.habits} now={now} filtered={filtered} pick={setDay} />
        : days.length === 0 ? <p className="empty">{filtered ? 'Nothing matches. Try fewer filters.' : 'Your days will collect here. Add a first moment, or log a habit or activity on Today.'}</p>
        : <>
          {days.slice(0, limit).map((d, i, list) => <div key={d.date} className="day-group">
            {list[i - 1]?.date.slice(0, 7) !== d.date.slice(0, 7) && <h2 className="month">{format(d.date, { month: 'long', year: 'numeric' })}</h2>}
            <DayBlock day={d} data={data} habits={rest.habits} now={now} open={() => setDay(d.date)} /></div>)}
          {days.length > limit && <button onClick={() => setLimit(limit + 60)}>Show older days</button>}
        </>}
      {day && <DaySheet date={day} now={now} data={data} logs={rest.logs.filter(l => !l.deleted && l.date === day)} habits={rest.habits} onClose={() => setDay(null)} />}
    </main>
  )
}

function Marks({ logs, habits }: { logs: HabitLog[]; habits: Habit[] }) {
  const done = habits.filter(h => !h.deleted && logs.some(l => l.habit_id === h.id)).sort((a, b) => a.sort_order - b.sort_order)
  const notes = logs.filter(l => l.note)
  if (!done.length) return null
  return <div className="marks">{done.map(h => {
    // Words and a tick, no emoji: next to the mood and vibes an icon looks like one more of those.
    const own = logs.filter(l => l.habit_id === h.id), total = own.reduce((a, l) => a + (l.amount ?? 0), 0)
    return <span key={h.id} className={`habit-mark c-${h.color}`}><b>✓</b> {h.name}{total ? ` ${num(total)} ${h.unit}` : own.length > 1 ? ` ${own.length}×` : ''}</span>
  })}
    {notes.length > 0 && <small>{notes.map(l => l.note).join(' · ')}</small>}</div>
}

function DayBlock({ day: d, data, habits, now, open }: { day: Day; data: MomentData; habits: Habit[]; now: string; open: () => void }) {
  const e = d.entry
  return (
    <article className="day-block">
      <button className="day-date" onClick={open} title="Open this day">
        <b>{format(d.date, { day: 'numeric' })}</b><span>{d.date === now ? 'Today' : format(d.date, { weekday: 'short' })}</span></button>
      <div className="day-body">
        {d.moments.map(m => <MomentCard key={m.id} moment={m} data={data} />)}
        {d.decisions.map(x => <button key={x.id} className="decided" onClick={() => viewDecision(x.id)}><small>Decided: {x.title}</small><strong>{x.choice}</strong></button>)}
        {e && <div className="entry">
          {(e.mood || e.vibes.length > 0) && <span className="faces">{e.mood && <span title={moods[e.mood - 1][1]}>{moods[e.mood - 1][0]}</span>}{e.vibes.join('')}</span>}
          {e.best && <p className="text">{e.best}</p>}
          {e.journal && <details><summary>Journal</summary><p className="text">{e.journal}</p></details>}</div>}
        <Marks logs={d.logs} habits={habits} />
      </div>
    </article>
  )
}

function Calendar({ month, setMonth, days, data, habits, now, filtered, pick }: { month: string; setMonth: (m: string) => void; days: Day[]; data: MomentData; habits: Habit[]; now: string; filtered: boolean; pick: (d: string) => void }) {
  const byDate = new Map(days.map(d => [d.date, d]))
  const moments = days.flatMap(d => d.moments)
  const grid = monthGrid(month)
  const own = grid.filter(d => d.slice(0, 7) === month)
  const listened = useMusic(own[0], own.at(-1)!, 'calendar')
  // A search looks for entries, so music would only be in the way.
  const music = filtered ? undefined : listened?.days
  const played = musicSummary([...music?.values() ?? []]).plays
  const totals = logTotals(own.flatMap(d => byDate.get(d)?.logs ?? []), habits)
  const count = moments.filter(m => own.some(d => covers(m, d))).length
  const typeOf = (m: Moment) => data.types.find(t => t.id === m.type_id)
  return (
    <section className="calendar">
      <div className="head"><button aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <h2>{format(month + '-01', { month: 'long', year: 'numeric' })}</h2>
        <button aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>›</button></div>
      {(totals.length > 0 || count > 0 || played > 0) && <ul className="cal-totals" aria-label="This month in total">
        {totals.map(({ habit: h, days: n, total }) => <li key={h.id} className={`c-${h.color}`}><span className="cal-mark" aria-hidden>{h.icon}</span>
          <span>{h.name} <b>{n} {n === 1 ? 'day' : 'days'}</b>{total > 0 && `, ${num(total)} ${h.unit}`}</span></li>)}
        {count > 0 && <li><b>{count} {count === 1 ? 'moment' : 'moments'}</b></li>}
        {played > 0 && <li><span>🎧 <b>{songs(played)}</b></span></li>}</ul>}
      <div className="month-grid">
        {grid.slice(0, 7).map(d => <span key={d} className="weekday">{format(d, { weekday: 'short' })}</span>)}
        {grid.map(d => {
          if (d.slice(0, 7) !== month) return <span key={d} />
          const day = byDate.get(d), e = day?.entry, here = moments.filter(m => covers(m, d))
          const pictured = here.map(m => coverOf(m, data.photos.get(m.id) ?? [])).find(Boolean)
          const done = logTotals(day?.logs ?? [], habits).map(t => t.habit)
          const heard = musicSummary(music?.has(d) ? [music.get(d)!] : [])
          const mood = e?.mood ? moods[e.mood - 1] : null
          const active = here.length || e || done.length || day?.decisions.length
          const label = [friendly(d, now), ...here.map(m => m.title), mood?.[1], e?.best, ...done.map(h => h.name), ...(day?.decisions ?? []).map(x => `Decided: ${x.title}`), heard.plays > 0 && `${songs(heard.plays)}, mostly ${heard.artists[0].name}`]
          return (
            <button key={d} disabled={d > now && !here.length} className={`date${pictured ? ' pictured' : ''}${active ? ' active' : ''}${d === now ? ' now' : ''}`}
              aria-label={label.filter(Boolean).join(', ')} onClick={() => pick(d)}>
              <span className="cal-top"><b>{format(d, { day: 'numeric' })}</b><span className="cal-faces">{mood?.[0]}<i>{e?.vibes.slice(0, 3).join('')}</i></span></span>
              {pictured && <Picture id={pictured.id} />}
              {here.length > 0 && <span className="cal-moments">{here.slice(0, 3).map(m => <span key={m.id} className={`c-${typeOf(m)?.color ?? 'teal'}`}>{typeOf(m)?.icon ?? '✨'}<i> {m.title}</i></span>)}
                {here.length > 3 && <small>+{here.length - 3}</small>}</span>}
              {e?.best && <span className="cal-text">{e.best}</span>}
              {day?.decisions.map(x => <span key={x.id} className="cal-text">Decided: {x.title}</span>)}
              {heard.plays > 0 && <span className="cal-music">🎧 {heard.plays} · {heard.artists[0].name}</span>}
              {done.length > 0 && <span className="cal-marks">{done.map(h => <span key={h.id} title={h.name} className={`cal-mark c-${h.color}`}>{h.icon}</span>)}</span>}
            </button>)
        })}
      </div>
      {played > 0 && <MusicCredit />}
    </section>
  )
}

function DaySheet({ date, now, data, logs, habits, onClose }: { date: string; now: string; data: MomentData; logs: HabitLog[]; habits: Habit[]; onClose: () => void }) {
  const here = data.moments.filter(m => covers(m, date))
  return (
    <Sheet title={format(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} wide onClose={onClose}>
      {here.map(m => <MomentCard key={m.id} moment={m} data={data} />)}
      <div className="row"><button onClick={() => newMoment(date)}>Add moment</button></div>
      <Marks logs={logs} habits={habits} />
      <MusicOfDay date={date} />
      {date <= now && <DayCard key={date} date={date} />}
    </Sheet>
  )
}
