import Dexie, { type EntityTable, type Table } from 'dexie'
import type { DayEntry, Fields, Habit, HabitLog, Row } from './types'

export const db = new Dexie('daydoo') as Dexie & {
  habits: EntityTable<Habit, 'id'>
  habit_logs: EntityTable<HabitLog, 'id'>
  day_entries: EntityTable<DayEntry, 'id'>
  meta: Table<{ key: string; value: string }, string>
}
db.version(1).stores({
  habits: 'id, dirty', habit_logs: 'id, dirty, date, habit_id', day_entries: 'id, dirty, date', meta: 'key',
})

// Habits come first: logs refer to them.
export const syncTables = ['habits', 'habit_logs', 'day_entries'] as const
export type SyncTable = (typeof syncTables)[number]

let onWrite = () => {}
export const setOnWrite = (f: () => void) => { onWrite = f }

/** Every change goes through here: saved on this device at once and marked as waiting to sync. */
async function save(table: SyncTable, id: string, create: object, patch: object) {
  const t = db.table<Row>(table)
  await db.transaction('rw', t, async () => {
    const old = await t.get(id)
    await t.put({ ...create, deleted: false, ...old, ...patch, id, dirty: 1, rev: (old?.rev ?? 0) + 1 } as Row)
  })
  onWrite()
}

export async function addHabit(h: Fields<Habit>, id: string = crypto.randomUUID()) { await save('habits', id, h, {}); return id }
export const updateHabit = (id: string, p: Partial<Habit>) => save('habits', id, {}, p)
export async function deleteHabit(id: string) {
  for (const l of await db.habit_logs.where('habit_id').equals(id).toArray()) if (!l.deleted) await updateLog(l.id, { deleted: true })
  await updateHabit(id, { deleted: true })
}
export async function addLog(l: Fields<HabitLog>) {
  // Starts with the time, so sorting by id gives the order of logging.
  const id = `${Date.now().toString(36)}-${crypto.randomUUID()}`
  await save('habit_logs', id, l, {})
  return id
}
export const updateLog = (id: string, p: Partial<HabitLog>) => save('habit_logs', id, {}, p)
export const saveDay = (date: string, p: Partial<Fields<DayEntry>>) =>
  save('day_entries', date, { date, best: '', mood: null, journal: '' }, p)

export const getMeta = async (k: string) => (await db.meta.get(k))?.value
export const setMeta = (key: string, value: string) => db.meta.put({ key, value })
export async function pendingCount() {
  let n = 0
  for (const t of syncTables) n += await db.table(t).where('dirty').equals(1).count()
  return n
}
export async function wipe() { for (const t of [...syncTables, 'meta']) await db.table(t).clear() }
