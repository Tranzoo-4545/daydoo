import type { SupabaseClient } from '@supabase/supabase-js'
import { addHabit, db, getMeta, saveMeasure, saveType, setMeta, syncTables, updatePhoto, type SyncTable } from './db'
import { starters, starterTypes } from './logic'
import type { Row } from './types'

const PAGE = 500
export const BUCKET = 'photos'
export const photoPath = (userId: string, id: string, kind: 'full' | 'thumb') => `${userId}/${id}${kind === 'thumb' ? '-thumb' : ''}.jpg`

async function push(client: SupabaseClient, userId: string, name: SyncTable) {
  const table = db.table<Row>(name)
  for (;;) {
    const rows = await table.where('dirty').equals(1).limit(PAGE).toArray()
    if (!rows.length) break
    const payload = rows.map(({ dirty, rev, updated_at, ...r }) => ({ ...r, user_id: userId }))
    const { error } = await client.from(name).upsert(payload, { onConflict: 'user_id,id' })
    if (error) throw new Error(error.message)
    await db.transaction('rw', table, async () => {
      for (const r of rows) {
        const now = await table.get(r.id)
        // Edited again while uploading? Then it stays marked as waiting.
        if (now && now.rev === r.rev) await table.update(r.id, { dirty: 0 })
      }
    })
  }
}

/** Files go first, so other devices never hear about a photo they cannot load yet. */
async function pushPhotos(client: SupabaseClient, userId: string) {
  const bucket = client.storage.from(BUCKET)
  for (const id of await db.photo_files.where('uploaded').equals(0).primaryKeys()) {
    const [file, row] = [await db.photo_files.get(id), await db.photos.get(id)]
    if (!file?.full || !file.thumb || !row || row.deleted) continue
    for (const kind of ['full', 'thumb'] as const) {
      const { error } = await bucket.upload(photoPath(userId, id, kind), file[kind]!, { contentType: 'image/jpeg', upsert: true })
      if (error) throw new Error(`Photo upload: ${error.message}`)
    }
    await db.photo_files.update(id, { uploaded: 1 })
  }
  await push(client, userId, 'photos')
}

/** Frees the space of deleted photos after a day, when nobody will press Undo any more. */
async function purgePhotos(client: SupabaseClient, userId: string) {
  const limit = Date.now() - 864e5
  const old = (await db.photos.toArray()).filter(p => p.deleted && !p.purged && !p.dirty && p.updated_at && Date.parse(p.updated_at) < limit).slice(0, 100)
  if (!old.length) return
  const { error } = await client.storage.from(BUCKET).remove(old.flatMap(p => [photoPath(userId, p.id, 'full'), photoPath(userId, p.id, 'thumb')]))
  if (error) throw new Error(error.message)
  for (const p of old) { await db.photo_files.delete(p.id); await updatePhoto(p.id, { purged: true }) }
}

async function pull(client: SupabaseClient) {
  for (const name of syncTables) {
    const table = db.table<Row>(name)
    const key = 'cursor:' + name
    const cursor = await getMeta(key)
    // Look back a minute, so a save that finished slightly out of order is never skipped.
    const since = cursor ? new Date(Date.parse(cursor) - 60_000).toISOString() : '1970-01-01T00:00:00Z'
    let newest = cursor
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from(name).select('*').gte('updated_at', since)
        .order('updated_at').order('id').range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      await db.transaction('rw', table, async () => {
        for (const { user_id, ...r } of data) {
          const local = await table.get(r.id)
          if (!local?.dirty) await table.put({ ...r, dirty: 0, rev: local?.rev ?? 0 } as Row)
        }
      })
      if (data.length) newest = data[data.length - 1].updated_at
      if (data.length < PAGE) break
    }
    if (newest) await setMeta(key, newest)
  }
}

export async function syncOnce(client: SupabaseClient, userId: string) {
  for (const t of syncTables) if (t !== 'photos') await push(client, userId, t)
  // A photo that will not upload must not hold back everything else.
  let photoError: unknown
  try { await pushPhotos(client, userId) } catch (e) { photoError = e }
  await pull(client)
  // First ever use: only after we know the server holds none, not even deleted ones.
  if ((await db.habits.count()) === 0) {
    for (const { id, ...h } of starters) await addHabit(h, id)
    await push(client, userId, 'habits')
  }
  if ((await db.moment_types.count()) === 0) {
    for (const { id, ...t } of starterTypes) await saveType(t, id)
    await push(client, userId, 'moment_types')
  }
  if ((await db.measures.count()) === 0) {
    await saveMeasure({ name: 'Weight', unit: 'kg', sort_order: 0, status: 'active' }, 'starter-weight')
    await push(client, userId, 'measures')
  }
  if (photoError) throw photoError
  await purgePhotos(client, userId)
}
