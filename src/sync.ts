import type { SupabaseClient } from '@supabase/supabase-js'
import { addHabit, db, getMeta, setMeta, syncTables } from './db'
import { starters } from './logic'
import type { Row } from './types'

const PAGE = 500

async function push(client: SupabaseClient, userId: string) {
  for (const name of syncTables) {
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
  await push(client, userId)
  await pull(client)
  // First ever use: only after we know the server holds no habits, not even deleted ones.
  if ((await db.habits.count()) === 0) {
    for (const { id, ...h } of starters) await addHabit(h, id)
    await push(client, userId)
  }
}
