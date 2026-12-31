import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, renameLabel, saveType } from './db'
import type { MomentType } from './types'
import { ColorPicker, IconPicker } from './forms'
import { useMoments } from './Moment'
import { say, Sheet } from './ui'

const icons = ['⚽', '🎶', '🧳', '🍽️', '💛', '✨', '🎭', '🎬', '🏒', '⛰️', '🏕️', '🎂', '🎁', '🍻', '🏛️', '🎨', '📚', '🚲', '🐾', '🏆']

export function TypeSettings() {
  const data = useMoments()
  const [editing, setEditing] = useState<MomentType | 'new' | null>(null)
  if (!data) return null
  const move = async (i: number, by: number) => {
    const next = [...data.types]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    for (const [n, t] of next.entries()) if (t.sort_order !== n) await saveType({ sort_order: n }, t.id)
  }
  return (
    <section>
      <h2>Moment types</h2>
      <ul className="list">{data.types.map((t, i) => (
        <li key={t.id} className={`c-${t.color}`}>
          <button className="item" onClick={() => setEditing(t)}><span className="dot">{t.icon}</span><span>{t.name}</span></button>
          <button className="quiet" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button className="quiet" aria-label={`Move ${t.name} down`} disabled={i === data.types.length - 1} onClick={() => move(i, 1)}>↓</button>
        </li>))}</ul>
      <button className="primary" onClick={() => setEditing('new')}>Add type</button>
      {editing && <TypeForm type={editing === 'new' ? null : editing} order={data.types.length} onClose={() => setEditing(null)} />}
    </section>
  )
}

function TypeForm({ type, order, onClose }: { type: MomentType | null; order: number; onClose: () => void }) {
  const [f, setF] = useState({ name: type?.name ?? '', icon: type?.icon ?? '✨', color: type?.color ?? 'teal', sort_order: type?.sort_order ?? order })
  const ok = f.name.trim() && f.icon.trim()
  return (
    <Sheet title={type ? 'Edit type' : 'New type'} onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); if (!ok) return; await saveType({ ...f, name: f.name.trim(), icon: f.icon.trim() }, type?.id); onClose() }}>
        <label className="field">Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <IconPicker value={f.icon} options={icons} onChange={icon => setF({ ...f, icon })} />
        <ColorPicker value={f.color} onChange={color => setF({ ...f, color })} />
        <button className="primary wide" disabled={!ok}>Save type</button>
        {type && <button type="button" className="danger wide" onClick={async () => {
          await saveType({ deleted: true }, type.id)
          say(`${type.name} deleted. Its moments are kept.`, () => saveType({ deleted: false }, type.id))
          onClose()
        }}>Delete type, keep its moments</button>}
      </form>
    </Sheet>
  )
}

export function LabelSettings() {
  const data = useMoments()
  const [editing, setEditing] = useState<{ kind: 'tags' | 'people'; name: string } | null>(null)
  const [text, setText] = useState('')
  if (!data) return null
  const list = (kind: 'tags' | 'people', title: string) => (
    <div className="group"><span>{title}</span>
      {data[kind].length ? <div className="vibes">{data[kind].map(n => <button key={n} className="chip" onClick={() => { setEditing({ kind, name: n }); setText(n) }}>{n}</button>)}</div>
        : <p className="hint">None yet. Add them under More details in a moment.</p>}</div>)
  const apply = async (to: string | null) => { await renameLabel(editing!.kind, editing!.name, to); setEditing(null) }
  return (
    <section>
      <h2>Tags and people</h2>
      {list('tags', 'Tags')}{list('people', 'People')}
      {editing && <Sheet title={`Edit ${editing.name}`} onClose={() => setEditing(null)}>
        <form onSubmit={e => { e.preventDefault(); if (text.trim()) apply(text.trim()) }}>
          <label className="field">Name<input value={text} onChange={e => setText(e.target.value)} /></label>
          <p className="hint">This changes it in every moment. Using a name that already exists joins the two.</p>
          <button className="primary wide" disabled={!text.trim()}>Save</button>
          <button type="button" className="danger wide" onClick={() => { if (confirm(`Remove ${editing.name} from all moments?`)) apply(null) }}>Remove from all moments</button>
        </form></Sheet>}
    </section>
  )
}

export function StorageSettings() {
  const bytes = useLiveQuery(async () => (await db.photos.toArray()).reduce((a, p) => a + (p.purged ? 0 : p.size), 0))
  if (bytes === undefined) return null
  const share = bytes / 1024 ** 3
  return (
    <section>
      <h2>Photo storage</h2>
      <p>{(bytes / 1024 ** 2).toFixed(1)} MB of 1024 MB used</p>
      <meter aria-label="Photo storage used" min={0} max={1} high={0.85} value={Math.min(1, share)} />
      {share > 0.85 && <p className="hint">Getting full. Deleting photos you do not need frees space after a day.</p>}
    </section>
  )
}
