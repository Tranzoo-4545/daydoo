import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, test } from 'vitest'

test('entries saved by the first version survive the upgrade', async () => {
  const old = new Dexie('daydoo')
  old.version(1).stores({ habits: 'id, dirty', habit_logs: 'id, dirty, date, habit_id', day_entries: 'id, dirty, date', meta: 'key' })
  await old.table('day_entries').put({ id: '2026-12-31', date: '2026-12-31', best: 'Snow', mood: 4, journal: '', deleted: false, dirty: 1, rev: 1 })
  old.close()
  const { db } = await import('../src/db')
  expect(await db.day_entries.get('2026-12-31')).toMatchObject({ best: 'Snow', mood: 4, vibes: [], dirty: 1 })
})
