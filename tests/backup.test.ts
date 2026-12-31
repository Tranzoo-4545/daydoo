import 'fake-indexeddb/auto'
import { zipSync } from 'fflate'
import { beforeEach, expect, test } from 'vitest'
import { makeBackup, readBackup, restoreBackup } from '../src/backup'
import { addHabit, addLog, db, deleteMoment, saveDay, saveDecision, saveGoal, saveMeasure, saveMoment, setValue, updateMoment, wipe } from '../src/db'
import { blankGoal, blankHabit } from '../src/logic'

const m = { title: 'Zápas č. 1', date: '2026-12-31', end_date: null, type_id: null, place: '', people: ['Pepa'], tags: [], rating: 5, note: '', journal: '', cover_photo_id: 'p1', goal_ids: [] }
const local = async (id: string, k: 'full' | 'thumb') => (await db.photo_files.get(id))?.[k] ?? null
const quiet = () => {}
async function fill() {
  await addHabit({ ...blankHabit, name: 'Běh' }, 'h')
  await addLog({ habit_id: 'h', date: '2026-12-31', amount: null, note: 'les' })
  await saveDay('2026-12-31', { best: 'Sníh', vibes: ['🎉'] })
  await saveMeasure({ name: 'Weight', unit: 'kg', sort_order: 0, status: 'active' }, 'w')
  await setValue('w', '2026-12-31', 82.4)
  await saveDecision({ title: 'Laptop?', options: ['new', 'repair'], thoughts: [{ id: 't', date: '2026-12-31', text: 'hm' }], status: 'open' }, 'd')
  await saveGoal({ ...blankGoal, title: 'Čeština', steps: [{ id: 's', text: 'a', done: true }] }, 'g')
  await saveMoment(null, m, [{ id: 'p1', width: 2, height: 3, size: 9, full: new Blob(['full photo']), thumb: new Blob(['thumb']) }])
}
beforeEach(wipe)

test('export and restore into an empty app gives everything back', async () => {
  await fill()
  const { blob, missing } = await makeBackup(local, quiet)
  expect(missing).toBe(0)
  await wipe()
  expect(await restoreBackup(await readBackup(blob), false, quiet)).toEqual({ items: 8, photos: 1, missing: 0 })
  expect((await db.moments.toArray())[0]).toMatchObject({ ...m, dirty: 1 })
  expect((await db.habit_logs.toArray())[0].note).toBe('les')
  expect((await db.day_entries.toArray())[0].vibes).toEqual(['🎉'])
  expect((await db.goals.get('g'))?.steps).toHaveLength(1)
  expect((await db.measure_logs.get('w:2026-12-31'))?.value).toBe(82.4)
  expect((await db.decisions.get('d'))?.thoughts).toHaveLength(1)
  expect(await (await db.photo_files.get('p1'))!.full!.text()).toBe('full photo')
  expect(await db.photo_files.get('p1')).toMatchObject({ uploaded: 0 })
})
test('restoring keeps newer edits unless asked, and never removes anything', async () => {
  await fill()
  const { blob } = await makeBackup(local, quiet)
  const b = await readBackup(blob)
  const id = (await db.moments.toArray())[0].id
  await updateMoment(id, { title: 'Newer' })
  await saveDay('2027-01-01', { best: 'Later' })
  expect((await restoreBackup(b, false, quiet)).items).toBe(0)
  expect((await db.moments.get(id))?.title).toBe('Newer')
  expect((await restoreBackup(b, true, quiet)).items).toBe(1)
  expect((await db.moments.get(id))?.title).toBe('Zápas č. 1')
  expect((await db.day_entries.get('2027-01-01'))?.best).toBe('Later')
})
test('a deleted moment comes back with its photo', async () => {
  await fill()
  const { blob } = await makeBackup(local, quiet)
  const id = (await db.moments.toArray())[0].id
  await deleteMoment(id)
  await db.photo_files.clear()
  expect(await restoreBackup(await readBackup(blob), false, quiet)).toMatchObject({ items: 1, photos: 1 })
  expect(await db.photos.get('p1')).toMatchObject({ deleted: false, purged: false })
})
test('a missing photo is reported, a repacked ZIP works, and wrong files are refused', async () => {
  await fill()
  expect(await makeBackup(async () => null, quiet)).toMatchObject({ photos: 0, missing: 1 })
  const b = await readBackup((await makeBackup(local, quiet)).blob)
  const data = new TextEncoder().encode(JSON.stringify({ app: 'daydoo', version: 1, made: '2026-12-31T00:00:00Z', tables: b.tables }))
  const again = await readBackup(new Blob([zipSync({ 'my folder/data.json': [data, { level: 9 }] }) as Uint8Array<ArrayBuffer>]))
  expect(again.tables.habits).toHaveLength(1)
  await expect(readBackup(new Blob(['hello']))).rejects.toThrow('not a Daydoo export')
  await expect(readBackup(new Blob([zipSync({ 'a.txt': data }) as Uint8Array<ArrayBuffer>]))).rejects.toThrow('not a Daydoo export')
})
