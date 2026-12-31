import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { addLog, db, deleteHabit, pendingCount, saveDay, updateHabit, updateLog, wipe } from '../src/db'
import { syncOnce } from '../src/sync'

/** A small stand-in for the server. */
function fakeServer() {
  const tables: Record<string, Map<string, any>> = {}
  let clock = Date.parse('2026-12-31T10:00:00Z')
  const server = {
    tables, down: false, duringUpsert: async () => {},
    from(name: string) {
      const t = (tables[name] ??= new Map())
      return {
        async upsert(rows: any[]) {
          if (server.down) return { error: { message: 'down' } }
          for (const r of rows) t.set(r.id, { ...t.get(r.id), ...r, updated_at: new Date(clock += 5).toISOString() })
          await server.duringUpsert()
          return { error: null }
        },
        select() {
          let since = ''
          const q = {
            gte: (_: string, v: string) => (since = v, q), order: () => q,
            async range(a: number, b: number) {
              const all = [...t.values()].filter(r => r.updated_at >= since).sort((x, y) => x.updated_at < y.updated_at ? -1 : 1)
              return { data: all.slice(a, b + 1), error: null }
            },
          }
          return q
        },
      }
    },
  }
  return server
}
beforeEach(wipe)
const go = (s: any) => syncOnce(s, 'me')

test('first use adds starter habits once, and deleted ones stay deleted on a new device', async () => {
  const s = fakeServer()
  await go(s)
  expect(await db.habits.count()).toBe(3)
  for (const h of await db.habits.toArray()) await deleteHabit(h.id)
  await go(s)
  await wipe()
  await go(s)
  expect((await db.habits.toArray()).filter(h => !h.deleted)).toEqual([])
})
test('changes made while the server is unreachable are kept and sent later', async () => {
  const s = fakeServer()
  await go(s)
  s.down = true
  const id = await addLog({ habit_id: 'starter-exercise', date: '2026-12-31', amount: null, note: 'běhal' })
  await saveDay('2026-12-31', { best: 'Snow' })
  await expect(go(s)).rejects.toThrow('down')
  expect(await pendingCount()).toBe(2)
  s.down = false
  await go(s)
  expect(await pendingCount()).toBe(0)
  await wipe()
  await go(s)
  expect((await db.habit_logs.get(id))?.note).toBe('běhal')
  expect((await db.day_entries.get('2026-12-31'))?.best).toBe('Snow')
})
test('an edit made during upload is not lost', async () => {
  const s = fakeServer()
  await go(s)
  await updateHabit('starter-walk', { name: 'A' })
  s.duringUpsert = async () => { s.duringUpsert = async () => {}; await updateHabit('starter-walk', { name: 'B' }) }
  await go(s)
  expect(s.tables.habits.get('starter-walk').name).toBe('B')
  expect((await db.habits.get('starter-walk'))?.name).toBe('B')
})
test('more rows than one page, and undo syncs', async () => {
  const s = fakeServer()
  await go(s)
  const ids: string[] = []
  for (let i = 0; i < 620; i++) ids.push(await addLog({ habit_id: 'starter-walk', date: '2026-12-30', amount: null, note: '' }))
  await updateLog(ids[0], { deleted: true })
  await go(s)
  await wipe()
  await go(s)
  expect(await db.habit_logs.count()).toBe(620)
  expect((await db.habit_logs.get(ids[0]))?.deleted).toBe(true)
})
