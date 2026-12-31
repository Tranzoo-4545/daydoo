import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { makeBackup, noteBackup, readBackup, restoreBackup, type Backup } from './backup'
import { db, getMeta, setMeta, syncTables } from './db'
import { daysBetween, format, today } from './dates'
import { getPhoto } from './photos'
import { sync } from './session'
import { Choice } from './forms'
import { say, Sheet, useToday } from './ui'

const long = (d: string) => format(d, { day: 'numeric', month: 'long', year: 'numeric' })
const useLastExport = () => useLiveQuery(async () => ((await db.app_settings.get('last-export'))?.value as string | undefined) ?? null)

export function BackupSettings() {
  const last = useLastExport()
  const [state, setState] = useState('')
  const [note, setNote] = useState('')
  const [backup, setBackup] = useState<Backup | null>(null)
  const exportAll = async () => {
    setNote('')
    setState('Collecting your data…')
    try {
      await sync()
      const { blob, photos, missing } = await makeBackup(getPhoto, (i, n) => setState(`Adding photo ${i} of ${n}…`))
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `daydoo-${today()}.zip`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
      if (missing) setNote(`${missing} photo${missing > 1 ? 's' : ''} could not be included. Check your connection and export again.`)
      else { await noteBackup(today()); setNote(`Exported everything, with ${photos} photo${photos === 1 ? '' : 's'}. Look in your Downloads folder.`) }
    } catch (e) { setNote(`The export did not work. ${e instanceof Error ? e.message : ''}`) }
    setState('')
  }
  return (
    <section>
      <h2>Backup</h2>
      <p>{last ? `Last export: ${long(last)}` : 'You have not exported anything yet.'}</p>
      <div className="row"><button className="primary" disabled={!!state} onClick={exportAll}>{state || 'Export everything'}</button>
        <label className="button file-button">Restore from export<input type="file" accept=".zip,application/zip" aria-label="Restore from export" onChange={async e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          setNote('')
          if (file) try { setBackup(await readBackup(file)) } catch (x) { setNote(x instanceof Error ? x.message : 'This file could not be read.') }
        }} /></label></div>
      <p className="hint">One ZIP file with all your data and photos. Keep it somewhere safe, because anyone who has it can read it.</p>
      {note && <p role="status">{note}</p>}
      {backup && <RestoreSheet backup={backup} onClose={() => setBackup(null)} onDone={setNote} />}
    </section>
  )
}

function RestoreSheet({ backup, onClose, onDone }: { backup: Backup; onClose: () => void; onDone: (t: string) => void }) {
  const [mode, setMode] = useState<'missing' | 'all'>('missing')
  const [state, setState] = useState('')
  const count = (t: (typeof syncTables)[number]) => backup.tables[t].filter(r => !r.deleted).length
  const run = async () => {
    setState('Restoring…')
    try {
      // Know the newest version of everything first.
      await sync()
      const r = await restoreBackup(backup, mode === 'all', (i, n) => setState(`Photo ${i} of ${n}…`))
      onDone(`Restored ${r.items} item${r.items === 1 ? '' : 's'} and ${r.photos} photo${r.photos === 1 ? '' : 's'}.${r.missing ? ` ${r.missing} photos were not in the file.` : ''}`)
      sync()
    } catch (e) { onDone(`The restore stopped. ${e instanceof Error ? e.message : ''} You can safely run it again.`) }
    onClose()
  }
  return (
    <Sheet title="Restore from export" onClose={onClose} mayClose={() => !state}>
      <p>From {long(backup.made)}: {count('habits')} habits and activities, {count('habit_logs')} logs for them, {count('day_entries')} days, {count('moments')} moments, {count('goals')} goals and {count('photos')} photos.</p>
      <Choice value={mode} onChange={setMode} options={[['missing', 'Bring back what is missing'], ['all', 'Also undo later edits']]} />
      <p className="hint">{mode === 'missing' ? 'Things you deleted or lost come back. Everything you have now stays as it is.' : 'Everything in the file goes back to how it was then. Later changes to those items are replaced. Things you added since are kept.'}</p>
      <button className="primary wide" disabled={!!state} onClick={run}>{state || 'Restore'}</button>
    </Sheet>
  )
}

/** A gentle line after a month without an export. */
export function BackupReminder() {
  const now = useToday()
  const last = useLastExport()
  const quiet = useLiveQuery(async () => {
    const first = [...await db.habit_logs.toArray(), ...await db.day_entries.toArray(), ...await db.moments.toArray()].filter(r => !r.deleted).map(r => r.date).sort()[0]
    return { first, until: await getMeta('backup-later') }
  })
  if (last === undefined || !quiet) return null
  const since = last ?? quiet.first
  if (!since || daysBetween(since, now) <= 31 || (quiet.until && quiet.until > now)) return null
  return (
    <aside className="sync-note backup-note"><span>{last ? `Your last backup is from ${long(last)}.` : 'You have no backup yet.'} A fresh one takes a moment.</span>
      <span className="row"><a className="button" href="#/settings">Open backup</a><button className="quiet" onClick={async () => {
        await setMeta('backup-later', new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)); say('I will remind you in a week')
      }}>Later</button></span></aside>
  )
}
