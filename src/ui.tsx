import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addLog, db, updateLog } from './db'
import { isActivity, num } from './logic'
import { friendly, today } from './dates'
import type { Habit } from './types'

export function useToday() {
  const [d, setD] = useState(() => today())
  useEffect(() => {
    const check = () => setD(today())
    const t = setInterval(check, 20_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [])
  return d
}
export function useHash() {
  return useSyncExternalStore(f => (addEventListener('hashchange', f), () => removeEventListener('hashchange', f)), () => location.hash.slice(2))
}
export const useHabits = () =>
  useLiveQuery(async () => (await db.habits.toArray()).filter(h => !h.deleted).sort((a, b) => Number(isActivity(a)) - Number(isActivity(b)) || a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'cs')))
export const useLogs = (from: string) =>
  useLiveQuery(async () => (await db.habit_logs.where('date').aboveOrEqual(from).toArray()).filter(l => !l.deleted), [from])

export function Sheet({ title, onClose, children, wide, mayClose = () => true }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; mayClose?: () => boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [level, setLevel] = useState(-1)
  useEffect(() => {
    ref.current!.showModal()
    setLevel(++depth)
    subs.forEach(f => f())
    return () => { depth--; subs.forEach(f => f()) }
  }, [])
  const close = () => { if (mayClose()) ref.current!.close() }
  return (
    <dialog ref={ref} className={wide ? 'sheet wide-sheet' : 'sheet'} aria-label={title} onClose={e => { if (e.target === ref.current) onClose() }}
      onCancel={e => { if (e.target === ref.current) { e.preventDefault(); close() } }}
      onMouseDown={e => { if (e.target === ref.current) close() }}>
      <div className="sheet-body">
        <header><h2>{title}</h2><button className="quiet" onClick={close}>Close</button></header>
        {children}
      </div>
      <ToastView level={level} />
    </dialog>
  )
}

type Toast = { text: string; undo?: () => void; key: number } | null
let toast: Toast = null
let hide: ReturnType<typeof setTimeout>
const subs = new Set<() => void>()
const setToast = (t: Toast) => { toast = t; subs.forEach(f => f()) }
export function say(text: string, undo?: () => void) {
  clearTimeout(hide)
  setToast({ text, undo, key: Date.now() })
  hide = setTimeout(() => setToast(null), 6000)
}
// An open window blocks everything behind it, so the topmost one shows the message.
let depth = 0
export function ToastView({ level = 0 }: { level?: number }) {
  const top = useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => depth)
  const t = useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => toast)
  // A window opened later does not take over an older message, which could cover its buttons.
  const [opened] = useState(() => (level ? Date.now() : 0))
  if (top !== level || (t && t.key < opened)) return null
  return (
    <div className="toast-area" role="status">
      {t && <div className="toast" key={t.key}><span>{t.text}</span>
        {t.undo && <button onClick={() => { t.undo!(); setToast(null) }}>Undo</button>}</div>}
    </div>
  )
}

export async function logHabit(h: Habit, date: string, amount = h.kind === 'amount' ? h.usual_amount : null, note = '') {
  const id = await addLog({ habit_id: h.id, date, amount, note })
  const now = today()
  say(`${h.name} logged${amount ? `, ${num(amount)} ${h.unit}` : ''}${date === now ? '' : ` for ${friendly(date, now).replace('Yesterday', 'yesterday')}`}`, () => updateLog(id, { deleted: true }))
}
export function removeLog(id: string, what: string) {
  updateLog(id, { deleted: true })
  say(`${what} removed`, () => updateLog(id, { deleted: false }))
}
/** An amount habit without a usual amount has to ask first. */
export const oneTap = (h: Habit) => h.kind === 'tick' || h.usual_amount != null
