import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveSetting } from './db'
import { defaultVibes, emojisIn } from './logic'

/** Your own emoji set, or the starter set until you change it. */
export const useVibeSet = () =>
  useLiveQuery(async () => ((await db.app_settings.get('vibes'))?.value as string[] | undefined) ?? defaultVibes)
const unique = (list: string[]) => [...new Set(list)]

function EmojiInput({ onAdd }: { onAdd: (emojis: string[]) => void }) {
  const [text, setText] = useState('')
  return (
    <label className="field">Any other emoji
      <input value={text} placeholder="On Windows, press Win + . (full stop)" onChange={e => {
        const found = emojisIn(e.target.value)
        if (found.length) onAdd(found)
        setText(found.length ? '' : e.target.value)
      }} />
    </label>
  )
}

export function VibePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const set = useVibeSet()
  const [open, setOpen] = useState(false)
  // Remembers the newest choice, so a second quick click does not undo the first before it is shown.
  const latest = useRef(value)
  useEffect(() => { latest.current = value }, [value.join()])
  const change = (v: string[]) => { latest.current = v; onChange(v) }
  if (!set) return null
  const toggle = (e: string) => change(latest.current.includes(e) ? latest.current.filter(x => x !== e) : [...latest.current, e])
  return (
    <div className="group" role="group" aria-label="Vibe">
      <span>Vibe</span>
      <div className="vibes">
        {value.map(e => <button key={e} className="vibe" aria-label={`Remove ${e}`} title="Remove" onClick={() => toggle(e)}>{e}</button>)}
        <button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Done' : value.length ? 'Change' : 'Add emojis'}</button>
      </div>
      {open && <>
        <div className="icons">{unique([...set, ...value]).map(e =>
          <button key={e} aria-label={e} aria-pressed={value.includes(e)} onClick={() => toggle(e)}>{e}</button>)}</div>
        <EmojiInput onAdd={found => {
          change(unique([...latest.current, ...found]))
          // A new emoji joins the set, so it is one click away next time.
          if (found.some(e => !set.includes(e))) saveSetting('vibes', unique([...set, ...found]))
        }} />
      </>}
    </div>
  )
}

export function VibeSettings() {
  const set = useVibeSet()
  if (!set) return null
  return (
    <section>
      <h2>Vibe emojis</h2>
      <p className="hint">The set you pick from each day. Click one to take it out. Days that already use it keep it.</p>
      <div className="vibes">{set.map(e =>
        <button key={e} className="vibe" aria-label={`Take out ${e}`} onClick={() => saveSetting('vibes', set.filter(x => x !== e))}>{e}</button>)}</div>
      <EmojiInput onAdd={found => saveSetting('vibes', unique([...set, ...found]))} />
    </section>
  )
}
