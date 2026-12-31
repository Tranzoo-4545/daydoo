import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteMoment, saveMoment, type FormPhoto } from './db'
import { format, friendly, today } from './dates'
import { coverOf, onThisDay } from './logic'
import type { DayEntry, Fields, Moment, MomentType, Photo } from './types'
import { Chips } from './forms'
import { preparePhoto, useBlobUrl, usePhoto } from './photos'
import { say, Sheet, useToday } from './ui'

export const MAX_PHOTOS = 10

// Which moment is open, from anywhere in the app.
type Preset = Partial<Fields<Moment>>
type Open = { view?: string; edit?: { id: string | null; date: string; preset?: Preset } } | null
let open: Open = null
const subs = new Set<() => void>()
const show = (o: Open) => { open = o; subs.forEach(f => f()) }
export const viewMoment = (id: string) => show({ view: id })
export const newMoment = (date = today(), preset?: Preset) => show({ edit: { id: null, date, preset } })

export function useMoments() {
  return useLiveQuery(async () => {
    const [moments, types, photos] = await Promise.all([db.moments.toArray(), db.moment_types.toArray(), db.photos.toArray()])
    const byMoment = new Map<string, Photo[]>()
    for (const p of photos.filter(p => !p.deleted).sort((a, b) => a.sort_order - b.sort_order))
      byMoment.set(p.moment_id, [...(byMoment.get(p.moment_id) ?? []), p])
    const live = moments.filter(m => !m.deleted)
    const labels = (k: 'tags' | 'people') => [...new Set(live.flatMap(m => m[k]))].sort((a, b) => a.localeCompare(b, 'cs'))
    return {
      moments: live, photos: byMoment, tags: labels('tags'), people: labels('people'),
      types: types.filter(t => !t.deleted).sort((a, b) => a.sort_order - b.sort_order),
    }
  })
}
export type MomentData = NonNullable<ReturnType<typeof useMoments>>

export function dateRange(m: Pick<Moment, 'date' | 'end_date'>) {
  const o = { day: 'numeric', month: 'long', year: 'numeric' } as const
  return m.end_date && m.end_date !== m.date ? `${format(m.date, o)} – ${format(m.end_date, o)}` : format(m.date, { weekday: 'long', ...o })
}
export const Stars = ({ n }: { n: number }) => <span className="stars" aria-label={`${n} out of 5`}>{'★'.repeat(n)}<i>{'★'.repeat(5 - n)}</i></span>
export const TypeTag = ({ type }: { type?: MomentType }) => type ? <span className={`type c-${type.color}`}>{type.icon} {type.name}</span> : null

export function Picture({ id, kind = 'thumb', alt = '' }: { id: string; kind?: 'thumb' | 'full'; alt?: string }) {
  const url = usePhoto(id, kind)
  return url ? <img src={url} alt={alt} /> : <span className="no-image" aria-label="Photo is loading" />
}

export function MomentCard({ moment: m, data }: { moment: Moment; data: MomentData }) {
  const photos = data.photos.get(m.id) ?? []
  const cover = coverOf(m, photos)
  return (
    <button className="moment" onClick={() => viewMoment(m.id)}>
      {cover && <span className="cover"><Picture id={cover.id} />{photos.length > 1 && <b>+{photos.length - 1}</b>}</span>}
      <span className="about">
        <TypeTag type={data.types.find(t => t.id === m.type_id)} />
        <strong>{m.title}</strong>
        {(m.place || m.rating || m.end_date) && <span className="facts">
          {m.end_date && m.end_date !== m.date && <span>until {format(m.end_date, { day: 'numeric', month: 'long' })}</span>}
          {m.place && <span>{m.place}</span>}{m.rating && <Stars n={m.rating} />}</span>}
        {m.note && <span className="note">{m.note}</span>}
        {(m.people.length > 0 || m.tags.length > 0) && <span className="facts">{m.people.length > 0 && <span>with {m.people.join(', ')}</span>}{m.tags.map(t => <span key={t}>#{t}</span>)}</span>}
      </span>
    </button>
  )
}

export function MomentLayer() {
  const o = useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => open)
  const data = useMoments()
  if (!o || !data) return null
  if (o.edit) {
    const { id, date, preset } = o.edit
    const m = id ? data.moments.find(x => x.id === id) : undefined
    return <MomentForm key={id ?? 'new'} id={id} moment={m} date={date} preset={preset} data={data} onClose={() => show(id ? { view: id } : null)} />
  }
  const m = data.moments.find(x => x.id === o.view)
  return m ? <MomentView key={m.id} moment={m} data={data} /> : null
}

function MomentView({ moment: m, data }: { moment: Moment; data: MomentData }) {
  const photos = data.photos.get(m.id) ?? []
  const [picked, setPicked] = useState<string>()
  const at = Math.max(0, photos.findIndex(p => p.id === (picked ?? coverOf(m, photos)?.id)))
  const step = (by: number) => setPicked(photos[(at + by + photos.length) % photos.length].id)
  return (
    <Sheet title={m.title} wide onClose={() => show(null)}>
      {photos.length > 0 && <div className="gallery" onKeyDown={e => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1) }}>
        <div className="stage"><Picture id={photos[at].id} kind="full" alt={`Photo ${at + 1} of ${photos.length}`} />
          {photos.length > 1 && <><button aria-label="Previous photo" onClick={() => step(-1)}>‹</button><button aria-label="Next photo" onClick={() => step(1)}>›</button></>}</div>
        {photos.length > 1 && <div className="strip">{photos.map((p, i) =>
          <button key={p.id} aria-label={`Photo ${i + 1}`} aria-pressed={i === at} onClick={() => setPicked(p.id)}><Picture id={p.id} /></button>)}</div>}
      </div>}
      <div className="facts"><TypeTag type={data.types.find(t => t.id === m.type_id)} /><span>{dateRange(m)}</span>{m.place && <span>{m.place}</span>}{m.rating && <Stars n={m.rating} />}</div>
      {m.note && <p className="text">{m.note}</p>}
      {m.journal && <p className="text">{m.journal}</p>}
      {(m.people.length > 0 || m.tags.length > 0) && <div className="facts">{m.people.length > 0 && <span>with {m.people.join(', ')}</span>}{m.tags.map(t => <span key={t}>#{t}</span>)}</div>}
      <div className="row"><button className="primary" onClick={() => show({ edit: { id: m.id, date: m.date } })}>Edit</button>
        <button className="danger" onClick={async () => { const undo = await deleteMoment(m.id); show(null); say(`${m.title} deleted`, undo) }}>Delete</button></div>
    </Sheet>
  )
}

function MomentForm({ id, moment, date, preset, data, onClose }: { id: string | null; moment?: Moment; date: string; preset?: Preset; data: MomentData; onClose: () => void }) {
  const [f, setF] = useState<Fields<Moment>>(() => {
    if (moment) { const { id: _, deleted, updated_at, dirty, rev, ...rest } = moment; return rest }
    return { title: '', date, end_date: null, type_id: null, place: '', people: [], tags: [], rating: null, note: '', journal: '', cover_photo_id: null, goal_ids: [], ...preset }
  })
  const [photos, setPhotos] = useState<FormPhoto[]>(() => (moment && data.photos.get(moment.id)) ?? [])
  const goals = useLiveQuery(async () => (await db.goals.toArray()).filter(g => !g.deleted && (g.status === 'active' || f.goal_ids.includes(g.id))), [f.goal_ids]) ?? []
  const [busy, setBusy] = useState(0)
  const [problem, setProblem] = useState('')
  const changed = useRef(false)
  const up = (p: Partial<Fields<Moment>>) => { changed.current = true; setF(old => ({ ...old, ...p })) }
  const count = useRef(photos.length)
  const more = !!(f.end_date || f.place || f.people.length || f.tags.length || f.rating || f.journal || f.goal_ids.length)
  const [startOpen] = useState(more)
  const wrongEnd = !!f.end_date && f.end_date < f.date

  const add = async (files: File[]) => {
    changed.current = true
    setProblem('')
    const room = MAX_PHOTOS - count.current
    const take = files.slice(0, Math.max(0, room))
    const notes: string[] = files.length > room ? [`A moment holds up to ${MAX_PHOTOS} photos, so ${files.length - take.length} were left out.`] : []
    count.current += take.length
    setBusy(n => n + take.length)
    for (const file of take) {
      try { const p = await preparePhoto(file); setPhotos(old => [...old, p]) }
      catch { count.current--; notes.push(`${file.name} could not be read. JPG, PNG and WebP photos work.`) }
      setBusy(n => n - 1)
    }
    setProblem(notes.join(' '))
  }
  const remove = (p: FormPhoto) => {
    count.current--
    changed.current = true
    setPhotos(photos.filter(x => x.id !== p.id))
    if (f.cover_photo_id === p.id) up({ cover_photo_id: null })
  }
  const ok = f.title.trim() && f.date && !wrongEnd && !busy
  const save = async () => {
    await saveMoment(id, { ...f, title: f.title.trim(), place: f.place.trim(), end_date: f.end_date === f.date ? null : f.end_date }, photos)
    changed.current = false
    say(id ? 'Moment saved' : `${f.title.trim()} saved`)
    onClose()
  }
  return (
    <Sheet title={id ? 'Edit moment' : 'New moment'} wide onClose={onClose} mayClose={() => !changed.current || confirm('Close without saving this moment?')}>
      <form onSubmit={e => { e.preventDefault(); if (ok) save() }}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add([...e.dataTransfer.files]) }}
        onPaste={e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); add(files) } }}>
        <div className="title-row">
          <label className="field">What happened?<input autoFocus={!id} value={f.title} onChange={e => up({ title: e.target.value })} /></label>
          <label className="field">Date<input type="date" value={f.date} onChange={e => up({ date: e.target.value })} /></label>
        </div>
        {data.types.length > 0 && <div className="group"><span>Type</span><div className="choice">{data.types.map(t =>
          <button type="button" key={t.id} aria-pressed={f.type_id === t.id} onClick={() => up({ type_id: f.type_id === t.id ? null : t.id })}>{t.icon} {t.name}</button>)}</div></div>}
        <div className="group"><span>Photos</span>
          <div className="form-photos">
            {photos.map((p, i) => <FormPicture key={p.id} photo={p} cover={f.cover_photo_id ? f.cover_photo_id === p.id : i === 0}
              onCover={() => up({ cover_photo_id: p.id })} onRemove={() => remove(p)} />)}
            {photos.length + busy < MAX_PHOTOS && <label className="add-photo">{busy ? 'Preparing…' : '+ Add photos'}
              <input type="file" accept="image/*" multiple aria-label="Add photos" onChange={e => { add([...(e.target.files ?? [])]); e.target.value = '' }} /></label>}
          </div>
          <p className="hint">You can also drag photos here or paste them. {photos.length > 1 && 'Click a photo to make it the cover.'}</p>
          {problem && <p className="error" role="alert">{problem}</p>}</div>
        <label className="field">Short note<textarea rows={2} value={f.note} onChange={e => up({ note: e.target.value })} /></label>
        <details open={startOpen}><summary>More details</summary><div className="more">
          <div className="pair">
            <label className="field">Place<input value={f.place} onChange={e => up({ place: e.target.value })} /></label>
            <label className="field">Last day, if longer<input type="date" min={f.date} value={f.end_date ?? ''} onChange={e => up({ end_date: e.target.value || null })} /></label>
          </div>
          {wrongEnd && <p className="error" role="alert">The last day is before the first one.</p>}
          <div className="pair">
            <Chips label="People" value={f.people} known={data.people} onChange={people => up({ people })} />
            <Chips label="Tags" value={f.tags} known={data.tags} onChange={tags => up({ tags })} />
          </div>
          <div className="group"><span>Rating</span><div className="rate">{[1, 2, 3, 4, 5].map(n =>
            <button type="button" key={n} aria-label={`${n} out of 5`} aria-pressed={f.rating === n} className={f.rating && n <= f.rating ? 'on' : ''}
              onClick={() => up({ rating: f.rating === n ? null : n })}>★</button>)}</div></div>
          {goals.length > 0 && <div className="group"><span>Belongs to a goal</span><div className="choice">{goals.map(g => <button type="button" key={g.id} aria-pressed={f.goal_ids.includes(g.id)}
            onClick={() => up({ goal_ids: f.goal_ids.includes(g.id) ? f.goal_ids.filter(x => x !== g.id) : [...f.goal_ids, g.id] })}>{g.title}</button>)}</div></div>}
          <label className="field">Journal<textarea rows={6} value={f.journal} onChange={e => up({ journal: e.target.value })} /></label>
        </div></details>
        <button className="primary wide" disabled={!ok}>{busy ? 'Preparing photos…' : 'Save moment'}</button>
      </form>
    </Sheet>
  )
}

function FormPicture({ photo, cover, onCover, onRemove }: { photo: FormPhoto; cover: boolean; onCover: () => void; onRemove: () => void }) {
  const fresh = useBlobUrl(photo.thumb)
  return (
    <div className={cover ? 'form-photo is-cover' : 'form-photo'}>
      <button type="button" aria-label="Make this the cover" aria-pressed={cover} onClick={onCover}>
        {photo.thumb ? fresh && <img src={fresh} alt="" /> : <Picture id={photo.id} />}</button>
      {cover && <b>Cover</b>}
      <button type="button" className="remove" aria-label="Remove photo" onClick={onRemove}>×</button>
    </div>
  )
}

export function MemoryCard() {
  const now = useToday()
  const data = useMoments()
  const entries = useLiveQuery(() => db.day_entries.toArray())
  if (!data || !entries) return null
  return <MemoryInner now={now} data={data} entries={entries} />
}
function MemoryInner({ now, data, entries }: { now: string; data: MomentData; entries: DayEntry[] }): ReactNode {
  const memory = onThisDay(data.moments, entries, [...data.photos.values()].flat(), now)
  if (!memory) return null
  return (
    <section className="memory">
      <h2>On this day, {memory.ago}</h2>
      {memory.moment ? <MomentCard moment={memory.moment} data={data} />
        : <p className="text"><small>{friendly(memory.date, now)}</small>{memory.entry!.best}</p>}
    </section>
  )
}
