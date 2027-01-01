import Dexie, { type EntityTable, type Table } from 'dexie'
import type { MusicDay } from './lastfm'
import type { DayEntry, Decision, Fields, Goal, Habit, HabitLog, Measure, MeasureLog, Moment, MomentType, Photo, PhotoFile, Row, Setting } from './types'

export const db = new Dexie('daydoo') as Dexie & {
  habits: EntityTable<Habit, 'id'>
  habit_logs: EntityTable<HabitLog, 'id'>
  day_entries: EntityTable<DayEntry, 'id'>
  app_settings: EntityTable<Setting, 'id'>
  moment_types: EntityTable<MomentType, 'id'>
  moments: EntityTable<Moment, 'id'>
  photos: EntityTable<Photo, 'id'>
  goals: EntityTable<Goal, 'id'>
  measures: EntityTable<Measure, 'id'>
  measure_logs: EntityTable<MeasureLog, 'id'>
  decisions: EntityTable<Decision, 'id'>
  photo_files: EntityTable<PhotoFile, 'id'>
  music_days: EntityTable<MusicDay, 'date'>
  meta: Table<{ key: string; value: string }, string>
}
db.version(1).stores({
  habits: 'id, dirty', habit_logs: 'id, dirty, date, habit_id', day_entries: 'id, dirty, date', meta: 'key',
})
db.version(2).stores({ app_settings: 'id, dirty' }).upgrade(tx =>
  tx.table('day_entries').toCollection().modify((e: DayEntry) => { e.vibes ??= [] }))
db.version(3).stores({
  moment_types: 'id, dirty', moments: 'id, dirty, date', photos: 'id, dirty, moment_id', photo_files: 'id, uploaded',
})
db.version(4).stores({ goals: 'id, dirty' }).upgrade(tx =>
  tx.table('moments').toCollection().modify((m: Moment) => { m.goal_ids ??= [] }))
db.version(5).stores({ measures: 'id, dirty', measure_logs: 'id, dirty, measure_id, date', decisions: 'id, dirty' })
db.version(6).stores({ music_days: 'date' })

// The order matters: logs refer to habits, moments to types, photos to moments, values to measures.
export const syncTables = ['habits', 'habit_logs', 'day_entries', 'app_settings', 'moment_types', 'goals', 'moments', 'photos', 'measures', 'measure_logs', 'decisions'] as const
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
  save('day_entries', date, { date, best: '', mood: null, vibes: [], journal: '' }, p)
export const saveSetting = (id: string, value: unknown) => save('app_settings', id, {}, { value })

export async function saveType(t: Partial<MomentType>, id: string = crypto.randomUUID()) { await save('moment_types', id, {}, t); return id }
export const updateMoment = (id: string, p: Partial<Moment>) => save('moments', id, {}, p)
export const updatePhoto = (id: string, p: Partial<Photo>) => save('photos', id, {}, p)

export async function saveGoal(g: Partial<Goal>, id: string = crypto.randomUUID()) { await save('goals', id, {}, g); return id }
export async function saveDecision(d: Partial<Decision>, id: string = crypto.randomUUID()) { await save('decisions', id, {}, d); return id }
export async function saveMeasure(m: Partial<Measure>, id: string = crypto.randomUUID()) { await save('measures', id, {}, m); return id }
/** One value per day. Null clears it. */
export async function setValue(measure_id: string, date: string, value: number | null) {
  const id = `${measure_id}:${date}`, old = await db.measure_logs.get(id)
  if (value === null ? !old || old.deleted : old && !old.deleted && old.value === value) return
  await save('measure_logs', id, {}, value === null ? { deleted: true } : { measure_id, date, value, deleted: false })
}
export async function deleteMeasure(id: string) {
  for (const l of await db.measure_logs.where('measure_id').equals(id).toArray()) if (!l.deleted) await save('measure_logs', l.id, {}, { deleted: true })
  await saveMeasure({ deleted: true }, id)
}

const { stringify } = JSON
/** Writes rows from a backup. Existing rows are only touched when `overwrite` is on. Nothing is ever deleted. */
export async function restoreRows(table: SyncTable, rows: Row[], overwrite: boolean) {
  const t = db.table<Row>(table)
  let written = 0
  await db.transaction('rw', t, async () => {
    for (const row of rows) {
      const old = await t.get(row.id)
      if (old && (row.deleted || (!old.deleted && !overwrite))) continue
      const next = { ...old, ...row }
      if (old && Object.keys(row).every(k => stringify(row[k as keyof Row]) === stringify(old[k as keyof Row]))) continue
      await t.put({ ...next, dirty: 1, rev: (old?.rev ?? 0) + 1 })
      if (!row.deleted) written++
    }
  })
  onWrite()
  return written
}

export interface FormPhoto { id: string; width: number; height: number; size: number; full?: Blob; thumb?: Blob }
/** Saves a moment together with its photos. New photos carry their files; the rest are already stored. */
export async function saveMoment(id: string | null, m: Fields<Moment>, photos: FormPhoto[]) {
  const key = id ?? crypto.randomUUID()
  await db.transaction('rw', db.moments, db.photos, db.photo_files, async () => {
    await save('moments', key, {}, m)
    for (const [i, p] of photos.entries()) {
      if (p.full) {
        await db.photo_files.put({ id: p.id, uploaded: 0, full: p.full, thumb: p.thumb })
        await save('photos', p.id, {}, { moment_id: key, sort_order: i, width: p.width, height: p.height, size: p.size, purged: false })
      } else if ((await db.photos.get(p.id))?.sort_order !== i) await updatePhoto(p.id, { sort_order: i })
    }
    const keep = new Set(photos.map(p => p.id))
    for (const p of await db.photos.where('moment_id').equals(key).toArray())
      if (!p.deleted && !keep.has(p.id)) await updatePhoto(p.id, { deleted: true })
  })
  return key
}
/** Returns a function that brings the moment and its photos back. */
export async function deleteMoment(id: string) {
  const photos = (await db.photos.where('moment_id').equals(id).toArray()).filter(p => !p.deleted)
  const mark = async (deleted: boolean) => {
    await updateMoment(id, { deleted })
    for (const p of photos) await updatePhoto(p.id, { deleted })
  }
  await mark(true)
  return () => mark(false)
}
/** Renames a tag or person everywhere, or removes it when there is no new name. */
export async function renameLabel(kind: 'tags' | 'people', from: string, to: string | null) {
  for (const m of await db.moments.toArray())
    if (!m.deleted && m[kind].includes(from))
      await updateMoment(m.id, { [kind]: [...new Set(m[kind].flatMap(x => (x === from ? (to ? [to] : []) : [x])))] })
}

export const getMeta = async (k: string) => (await db.meta.get(k))?.value
export const setMeta = (key: string, value: string) => db.meta.put({ key, value })
export async function pendingCount() {
  let n = 0
  for (const t of syncTables) n += await db.table(t).where('dirty').equals(1).count()
  return n
}
export async function wipe() { for (const t of [...syncTables, 'photo_files', 'music_days', 'meta']) await db.table(t).clear() }
