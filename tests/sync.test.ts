import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { addLog, db, deleteHabit, deleteMoment, pendingCount, renameLabel, saveDay, saveMoment, updateHabit, updateLog, wipe } from '../src/db'
import { syncOnce } from '../src/sync'

/** A small stand-in for the server. */
function fakeServer() {
  const tables: Record<string, Map<string, any>> = {}
  let clock = Date.parse('2026-12-31T10:00:00Z')
  const server = {
    tables, files: new Map<string, Blob>(), storageDown: false, down: false,
    storage: { from: () => ({
      async upload(path: string, blob: Blob) { if (server.storageDown) return { error: { message: 'full' } }; server.files.set(path, blob); return { error: null } },
      async remove(paths: string[]) { paths.forEach(p => server.files.delete(p)); return { error: null } },
    }) }, duringUpsert: async () => {},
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

const blank = { title: 'Zápas', date: '2026-12-31', end_date: null, type_id: 'starter-football', place: '', people: [], tags: ['a', 'b'], rating: null, note: '', journal: '', cover_photo_id: null, goal_ids: [] }
const pic = (id: string) => ({ id, width: 1, height: 1, size: 3, full: new Blob(['f']), thumb: new Blob(['t']) })

test('a failed photo upload holds back only the photo', async () => {
  const s = fakeServer()
  await go(s)
  s.storageDown = true
  await saveMoment(null, blank, [pic('p1'), pic('p2')])
  await saveDay('2026-12-31', { best: 'x' })
  await expect(go(s)).rejects.toThrow('full')
  expect([s.tables.moments.size, s.tables.day_entries.size, s.tables.photos?.size ?? 0]).toEqual([1, 1, 0])
  expect(await pendingCount()).toBe(2)
  s.storageDown = false
  await go(s)
  expect([...s.files.keys()]).toEqual(['me/p1.jpg', 'me/p1-thumb.jpg', 'me/p2.jpg', 'me/p2-thumb.jpg'])
  expect(await pendingCount()).toBe(0)
})
test('deleted photos are kept for a day, then their files are removed', async () => {
  const s = fakeServer()
  await go(s)
  const id = await saveMoment(null, blank, [pic('p1')])
  await go(s)
  const undo = await deleteMoment(id)
  s.tables.photos.get('p1').updated_at = new Date().toISOString()
  await go(s)
  expect(s.files.size).toBe(2)
  await undo()
  await go(s)
  expect((await db.photos.get('p1'))?.deleted).toBe(false)
  await deleteMoment(id)
  await go(s)
  await db.photos.update('p1', { updated_at: '2020-01-01T00:00:00Z' })
  s.tables.photos.get('p1').updated_at = '2020-01-01T00:00:00Z'
  await go(s)
  expect(s.files.size).toBe(0)
  expect((await db.photos.get('p1'))?.purged).toBe(true)
})
test('renaming a tag to an existing one joins them', async () => {
  const id = await saveMoment(null, blank, [])
  await renameLabel('tags', 'a', 'b')
  expect((await db.moments.get(id))?.tags).toEqual(['b'])
  await renameLabel('tags', 'b', null)
  expect((await db.moments.get(id))?.tags).toEqual([])
})
