import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { db, saveSetting, wipe } from '../src/db'
import { albumUrl, isFresh, loadMusic, musicSummary, pruneMusic, resetPause, songUrl, type MusicDay } from '../src/lastfm'

const track = (iso: string, artist: string, name: string, album = '') => ({ artist: { '#text': artist }, album: { '#text': album }, name, date: { uts: String(Date.parse(iso) / 1000) } })
let calls: URL[] = [], pages: unknown[][] = [], fail: object | null = null
beforeEach(async () => {
  await wipe(); resetPause(); calls = []; fail = null
  await saveSetting('lastfm', { user: 'me', key: 'k', calendar: true })
  vi.stubGlobal('fetch', async (u: string) => {
    const url = new URL(u); calls.push(url)
    return { status: 200, json: async () => fail ?? { recenttracks: { track: pages[Number(url.searchParams.get('page')) - 1], '@attr': { totalPages: String(pages.length) } } } }
  })
})

test('songs from all pages land on the right local day, and finished days are not fetched again', async () => {
  // 23:30 UTC is already the next day in Prague. The song playing now has no date.
  pages = [[{ artist: { '#text': 'X' }, name: 'now' }, track('2026-03-02T23:30:00Z', 'Björk', 'Jóga')], [track('2026-03-02T12:00:00Z', 'Björk', 'Jóga'), track('2026-03-02T11:00:00Z', 'Björk', 'Jóga')]]
  await loadMusic('2026-03-02', '2026-03-04')
  expect((await db.music_days.toArray()).map(d => [d.date, d.plays])).toEqual([['2026-03-02', [['Björk', '', 'Jóga', 2]]], ['2026-03-03', [['Björk', '', 'Jóga', 1]]], ['2026-03-04', []]])
  expect(calls).toHaveLength(2)
  await loadMusic('2026-03-02', '2026-03-04')
  expect(calls).toHaveLength(2)
})
test('a problem is explained, keeps saved days, and does not block the next try', async () => {
  fail = { error: 10, message: 'x' }
  await expect(loadMusic('2026-03-02', '2026-03-02')).rejects.toThrow('does not accept this API key')
  fail = null; pages = [[]]
  await loadMusic('2026-03-02', '2026-03-02')
  expect(await db.music_days.count()).toBe(1)
})
test('a recent day is refreshed after a few minutes, and another user is never mixed in', () => {
  const at = Date.parse('2026-03-02T20:00:00Z'), d: MusicDay = { date: '2026-03-02', user: 'me', fetched: at, plays: [] }
  expect(isFresh(d, 'me', at + 60_000)).toBe(true)
  expect(isFresh(d, 'me', at + 600_000)).toBe(false)
  expect(isFresh({ ...d, fetched: Date.parse('2026-03-06T00:00:00Z') }, 'me', Date.parse('2026-03-08T00:00:00Z'))).toBe(true)
  expect(isFresh({ ...d, fetched: Date.parse('2026-03-06T00:00:00Z') }, 'me', Date.parse('2026-03-14T00:00:00Z'))).toBe(false)
  expect(isFresh(d, 'you', at)).toBe(false)
})
test('the summary adds up days and keeps same-named songs by different artists apart', () => {
  const day = (plays: MusicDay['plays']): MusicDay => ({ date: '', user: '', fetched: 0, plays })
  const s = musicSummary([day([['A', 'One', 'Home', 2], ['B', '', 'Home', 1]]), day([['A', 'One', 'Away', 1]])])
  expect(s.plays).toBe(4)
  expect(s.artists.map(a => [a.name, a.plays])).toEqual([['A', 3], ['B', 1]])
  expect(s.songs[0]).toEqual({ name: 'Home', by: 'A', plays: 2 }); expect(s.albums).toEqual([{ name: 'One', by: 'A', plays: 3 }])
})
test('when Last.fm is overloaded, no more requests are made for a while', async () => {
  fail = { error: 29, message: 'Rate limit' }
  await expect(loadMusic('2026-03-02', '2026-03-02')).rejects.toThrow('busy')
  await expect(loadMusic('2026-03-02', '2026-03-02')).rejects.toThrow('busy')
  expect(calls).toHaveLength(1)
})
test('copies are deleted after a week, and at once when disconnected', async () => {
  const now = Date.now(), d = (date: string, age: number): MusicDay => ({ date, user: 'me', fetched: now - age * 864e5, plays: [] })
  await db.music_days.bulkPut([d('2026-03-01', 8), d('2026-03-02', 6)])
  await pruneMusic(now)
  expect((await db.music_days.toArray()).map(x => x.date)).toEqual(['2026-03-02'])
  await saveSetting('lastfm', null); await pruneMusic(now)
  expect(await db.music_days.count()).toBe(0)
})
test('links lead to the right Last.fm pages', () => {
  expect(songUrl('AC/DC', 'Back in Black')).toBe('https://www.last.fm/music/AC%2FDC/_/Back+in+Black')
  expect(albumUrl('Björk', 'Post')).toBe('https://www.last.fm/music/Bj%C3%B6rk/Post')
})
