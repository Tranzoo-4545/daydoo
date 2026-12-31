import { useId, useState } from 'react'
import { findIcons } from './icons'
import { emojisIn } from './logic'

const colors = ['coral', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink']

export function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="choice">{options.map(([v, label]) =>
    <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{label}</button>)}</div>
}
export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [query, setQuery] = useState('')
  const found = findIcons(query)
  // A new emoji replaces the old one instead of joining it.
  const type = (text: string) => { const all = emojisIn(text); onChange(all.find(e => e !== value) ?? all[0] ?? text) }
  return <div className="group"><span>Icon</span>
    <div className="icon-top"><input aria-label="Any other emoji" value={value} onChange={e => type(e.target.value)} />
      <input type="search" aria-label="Find an icon" placeholder="Find an icon, like music" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} /></div>
    <div className="icon-list" role="group" aria-label="Icons">
      {found.map(([title, list]) => <div key={title}><small>{title}</small><div className="icons">
        {list.map(({ icon, words }) => <button type="button" key={icon} title={words[0]} aria-pressed={value === icon} onClick={() => onChange(icon)}>{icon}</button>)}</div></div>)}
      {!found.length && <p className="hint">No icon found. Try another word, or put any emoji in the small box.</p>}</div>
    <p className="hint">The small box shows your choice. You can put any other emoji there: on Windows, press Win + . (full stop).</p></div>
}
export function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <div className="group"><span>Color</span><div className="colors">
    {colors.map(c => <button type="button" key={c} className={`c-${c}`} aria-label={c} aria-pressed={value === c} onClick={() => onChange(c)} />)}</div></div>
}
/** Several short words: Enter or a comma adds one. */
export function Chips({ label, value, known, onChange }: { label: string; value: string[]; known: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('')
  const id = useId()
  const add = (t: string) => {
    const words = t.split(',').map(w => w.trim()).filter(Boolean)
    if (words.length) onChange([...new Set([...value, ...words])])
    setText('')
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {value.length > 0 && <div className="vibes">{value.map(v =>
        <button type="button" className="chip" key={v} aria-label={`Remove ${v}`} onClick={() => onChange(value.filter(x => x !== v))}>{v} ×</button>)}</div>}
      <input id={id} list={id + 'l'} value={text} placeholder="Type and press Enter"
        onChange={e => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(text) } }} onBlur={() => add(text)} />
      <datalist id={id + 'l'}>{known.filter(k => !value.includes(k)).map(k => <option key={k} value={k} />)}</datalist>
    </div>
  )
}
