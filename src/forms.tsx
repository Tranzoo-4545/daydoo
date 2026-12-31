import { useId, useState } from 'react'

const colors = ['coral', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink']

export function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="choice">{options.map(([v, label]) =>
    <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{label}</button>)}</div>
}
export function IconPicker({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return <div className="group"><span>Icon</span><div className="icons">
    {options.map(i => <button type="button" key={i} aria-pressed={value === i} onClick={() => onChange(i)}>{i}</button>)}
    <input aria-label="Any other emoji" value={value} onChange={e => onChange(e.target.value)} /></div></div>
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
