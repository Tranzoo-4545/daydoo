import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveDay } from './db'
import type { DayEntry } from './types'
import { useSession } from './session'
import { useToday } from './ui'
import { VibePicker } from './Vibes'

export const moods = [['😞', 'Rough'], ['😕', 'Meh'], ['😐', 'Okay'], ['🙂', 'Good'], ['😄', 'Great']]

export function DayCard({ date }: { date: string }) {
  const now = useToday()
  const entry = useLiveQuery(async () => (await db.day_entries.get(date)) ?? null, [date])
  if (entry === undefined) return null
  return (
    <section className="day">
      <Text label={date === now ? 'Best thing today' : 'Best thing that day'} name="best" date={date} entry={entry} />
      <fieldset className="moods"><legend>Mood</legend>
        {moods.map(([face, name], i) => (
          <button key={name} aria-label={name} title={name} aria-pressed={entry?.mood === i + 1}
            onClick={() => saveDay(date, { mood: entry?.mood === i + 1 ? null : i + 1 })}>{face}</button>
        ))}
      </fieldset>
      <VibePicker value={entry?.vibes ?? []} onChange={vibes => saveDay(date, { vibes })} />
      <details>
        <summary>{entry?.journal ? 'Your journal' : 'Write more'}</summary>
        <Text label="Journal" name="journal" date={date} entry={entry} long />
      </details>
      <SavedNote entry={entry} />
    </section>
  )
}

/** Appears once something changes, and only says "Saved" when the server has it too. */
function SavedNote({ entry }: { entry: DayEntry | null }) {
  const { online, error } = useSession()
  const [before] = useState(entry?.rev ?? 0)
  const changed = (entry?.rev ?? 0) !== before
  return <p className="saved" role="status">{!changed ? '' : !entry!.dirty ? 'Saved ✓' : online && !error ? 'Saving…' : 'Saved on this device, will sync later'}</p>
}

function Text({ label, name, date, entry, long }: { label: string; name: 'best' | 'journal'; date: string; entry: DayEntry | null; long?: boolean }) {
  const stored = entry?.[name] ?? ''
  const [value, setValue] = useState(stored)
  const focused = useRef(false)
  // Take over text typed on another device, but never while you are typing here.
  useEffect(() => { if (!focused.current) setValue(stored) }, [stored])
  const props = {
    value,
    onFocus: () => { focused.current = true },
    onBlur: () => { focused.current = false },
    onChange: (e: { target: { value: string } }) => { setValue(e.target.value); saveDay(date, { [name]: e.target.value }) },
  }
  return <label className="field">{label}{long ? <textarea rows={7} {...props} /> : <input {...props} />}</label>
}
