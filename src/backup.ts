import { inflateSync, strFromU8, strToU8, Zip, ZipPassThrough } from 'fflate'
import { db, restoreRows, saveSetting, syncTables, type SyncTable } from './db'
import type { Photo, Row } from './types'

type Tables = Record<SyncTable, Row[]>
export interface Backup { made: string; tables: Tables; file: (name: string) => Promise<Blob | null> }

// Only these columns are written back, so a changed or damaged file cannot confuse the database.
const columns: Record<SyncTable, string[]> = {
  habits: ['name', 'icon', 'color', 'sort_order', 'kind', 'unit', 'usual_amount', 'mode', 'target_type', 'target_value', 'target_period', 'season', 'status'],
  habit_logs: ['habit_id', 'date', 'amount', 'note'],
  day_entries: ['date', 'best', 'mood', 'vibes', 'journal'],
  app_settings: ['value'],
  moment_types: ['name', 'icon', 'color', 'sort_order'],
  goals: ['title', 'type', 'why', 'area', 'start_date', 'target_date', 'status', 'drop_reason', 'done_on', 'target_value', 'unit', 'count_what', 'manual_count', 'habit_ids', 'type_ids', 'tags', 'steps', 'next_step_id'],
  moments: ['title', 'date', 'end_date', 'type_id', 'place', 'people', 'tags', 'rating', 'note', 'journal', 'cover_photo_id', 'goal_ids'],
  measures: ['name', 'unit', 'sort_order', 'status'],
  measure_logs: ['measure_id', 'date', 'value'],
  decisions: ['title', 'notes', 'options', 'decide_by', 'thoughts', 'status', 'choice', 'reason', 'decided_on', 'look_back_on', 'outcome'],
  photos: ['moment_id', 'sort_order', 'width', 'height', 'size'],
}
const pick = (table: SyncTable, r: Record<string, unknown>) =>
  Object.fromEntries(['id', 'deleted', ...columns[table]].filter(k => k in r).map(k => [k, r[k]])) as unknown as Row

/** Builds the ZIP piece by piece, so many photos do not have to fit in memory at once. */
export async function makeBackup(getPhoto: (id: string, kind: 'full' | 'thumb') => Promise<Blob | null>, onProgress: (done: number, all: number) => void) {
  const tables = {} as Tables
  for (const t of syncTables) tables[t] = (await db.table<Row>(t).toArray()).map(r => pick(t, r as never))
  tables.photos = tables.photos.filter(p => !p.deleted)
  const parts: Blob[] = []
  let failed: Error | null = null
  const zip = new Zip((err, chunk) => { if (err) failed = err; else parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>])) })
  const add = (name: string, bytes: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(bytes, true) }
  add('data.json', strToU8(JSON.stringify({ app: 'daydoo', version: 1, made: new Date().toISOString(), tables }, null, 1)))
  let missing = 0
  for (const [i, p] of tables.photos.entries()) {
    onProgress(i + 1, tables.photos.length)
    const [full, thumb] = [await getPhoto(p.id, 'full'), await getPhoto(p.id, 'thumb')]
    if (!full || !thumb) { missing++; continue }
    add(`photos/${p.id}.jpg`, new Uint8Array(await full.arrayBuffer()))
    add(`thumbnails/${p.id}.jpg`, new Uint8Array(await thumb.arrayBuffer()))
  }
  zip.end()
  if (failed) throw failed
  return { blob: new Blob(parts, { type: 'application/zip' }), photos: tables.photos.length - missing, missing }
}
export const noteBackup = (date: string) => saveSetting('last-export', date)

/** Reads the list of files at the end of the ZIP, then only the parts that are needed. */
export async function readBackup(zip: Blob): Promise<Backup> {
  const bad = () => new Error('This is not a Daydoo export.')
  const tail = new DataView(await zip.slice(Math.max(0, zip.size - 66_000)).arrayBuffer())
  let e = tail.byteLength - 22
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw bad()
  const [count, size, start] = [tail.getUint16(e + 10, true), tail.getUint32(e + 12, true), tail.getUint32(e + 16, true)]
  const dir = new DataView(await zip.slice(start, start + size).arrayBuffer())
  const files = new Map<string, { method: number; size: number; at: number }>()
  // More than 65535 files would wrap the counter, so the directory itself decides when to stop.
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const n = dir.getUint16(p + 28, true)
    files.set(strFromU8(new Uint8Array(dir.buffer, p + 46, n)), { method: dir.getUint16(p + 10, true), size: dir.getUint32(p + 20, true), at: dir.getUint32(p + 42, true) })
    p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true)
  }
  if (files.size < count) throw new Error('This file is damaged or incomplete.')
  // Unpacked and zipped again, everything may sit inside a folder.
  const main = [...files.keys()].find(k => k === 'data.json' || k.endsWith('/data.json'))
  if (main === undefined) throw bad()
  const folder = main.slice(0, -'data.json'.length)
  const file = async (name: string) => {
    const f = files.get(folder + name)
    if (!f) return null
    const head = new DataView(await zip.slice(f.at, f.at + 30).arrayBuffer())
    const from = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    const raw = zip.slice(from, from + f.size, 'image/jpeg')
    return f.method === 0 ? raw : new Blob([inflateSync(new Uint8Array(await raw.arrayBuffer())) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })
  }
  let data
  try { data = JSON.parse(await (await file('data.json'))!.text()) } catch { throw new Error('This file is damaged or incomplete.') }
  if (data?.app !== 'daydoo' || typeof data.tables !== 'object') throw bad()
  if (data.version !== 1) throw new Error('This export was made by a newer Daydoo. Refresh the page and try again.')
  const tables = {} as Tables
  for (const t of syncTables) tables[t] = (Array.isArray(data.tables[t]) ? data.tables[t] : []).filter((r: Row) => typeof r?.id === 'string').map((r: Record<string, unknown>) => pick(t, r))
  return { made: String(data.made).slice(0, 10), tables, file }
}

export async function restoreBackup(b: Backup, overwrite: boolean, onProgress: (done: number, all: number) => void) {
  let items = 0, photos = 0, missing = 0
  for (const t of syncTables) {
    if (t === 'photos') continue
    const rows = t === 'app_settings' ? b.tables[t].filter(r => r.id !== 'last-export') : b.tables[t]
    items += await restoreRows(t, rows, overwrite)
  }
  for (const [i, p] of (b.tables.photos as Photo[]).entries()) {
    onProgress(i + 1, b.tables.photos.length)
    const old = await db.photos.get(p.id)
    if (old && !old.deleted) continue
    const moment = await db.moments.get(p.moment_id)
    if (!moment || moment.deleted) continue
    const [full, thumb] = [await b.file(`photos/${p.id}.jpg`), await b.file(`thumbnails/${p.id}.jpg`)]
    if (!full || !thumb) { missing++; continue }
    // Copied out of the ZIP, because the browser may lose sight of the chosen file later.
    const copy = async (x: Blob) => new Blob([await x.arrayBuffer()], { type: 'image/jpeg' })
    await db.photo_files.put({ id: p.id, uploaded: 0, full: await copy(full), thumb: await copy(thumb) })
    await restoreRows('photos', [{ ...p, purged: false } as Photo], true)
    photos++
  }
  return { items, photos, missing }
}
