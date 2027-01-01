import { db } from './db'
import { addDays, daysBetween, today } from './dates'

export interface MusicSettings { user: string; key: string; calendar: boolean }
/** What was played on one day: artist, album, song, number of plays. A copy of Last.fm data, kept on this device only. */
export type Play = [artist: string, album: string, song: string, plays: number]
export interface MusicDay { date: string; user: string; fetched: number; plays: Play[] }

export const musicSettings = async () => {
  const row = await db.app_settings.get('lastfm')
  const v = row && !row.deleted ? row.value as MusicSettings | null : null
  return v?.user && v.key ? v : null
}

// Last.fm's terms: at most 2 requests a second, wait after errors, and keep copies only for a while.
const GAP = 600, KEEP = 7 * 864e5
let lastAsked = 0, pausedUntil = 0, pause = 60_000
export const resetPause = () => { pausedUntil = 0; pause = 60_000 }
function slowDown(): never {
  pausedUntil = Date.now() + pause
  pause = Math.min(pause * 2, 3_600_000)
  throw new Error('Last.fm is busy. Daydoo will try again later.')
}
/** Deletes copies older than a week, or all of them when Last.fm is not connected. */
export async function pruneMusic(now = Date.now()) {
  if (!await musicSettings()) return db.music_days.clear()
  await db.music_days.filter(d => now - d.fetched > KEEP).delete()
}

interface Track { artist: { '#text': string }; album?: { '#text': string }; name: string; date?: { uts: string } }
async function ask(s: Pick<MusicSettings, 'user' | 'key'>, params: Record<string, string>) {
  const q = new URLSearchParams({ method: 'user.getrecenttracks', format: 'json', user: s.user, api_key: s.key, ...params })
  if (Date.now() < pausedUntil) throw new Error('Last.fm is busy. Daydoo will try again later.')
  const wait = lastAsked + GAP - Date.now()
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  lastAsked = Date.now()
  let data, status
  try { const r = await fetch(`https://ws.audioscrobbler.com/2.0/?${q}`); status = r.status; data = await r.json().catch(() => null) } catch { throw new Error('Could not reach Last.fm.') }
  // 8, 11, 16: trouble on their side. 29: too many requests.
  if (status === 429 || status >= 500 || !data || [8, 11, 16, 29].includes(data.error)) slowDown()
  pause = 60_000
  if (data.error) throw new Error(
    data.error === 6 ? 'Last.fm does not know this username.'
      : data.error === 10 || data.error === 26 ? 'Last.fm does not accept this API key.'
      : data.error === 17 ? 'Your listening is hidden on Last.fm. Turn off "Hide recent listening information" in its privacy settings.'
      : `Last.fm says: ${data.message}`)
  const list = data.recenttracks?.track ?? []
  return { tracks: (Array.isArray(list) ? list : [list]) as Track[], pages: Number(data.recenttracks?.['@attr']?.totalPages ?? 1) }
}
export const testMusic = (s: Pick<MusicSettings, 'user' | 'key'>) => ask(s, { limit: '1' })

/** Songs may arrive late, from a phone that was offline, so a day counts as final only 2 days after it ended. */
export const isFresh = (d: MusicDay | undefined, user: string, now: number) =>
  !!d && d.user === user && now - d.fetched < KEEP && (now - d.fetched < 5 * 60_000 || d.fetched > Date.parse(d.date + 'T00:00:00Z') + 3 * 864e5)

async function load(from: string, to: string) {
  const s = await musicSettings()
  if (!s) return
  await pruneMusic()
  const now = Date.now(), last = to < today() ? to : today()
  if (from > last) return
  const wanted = Array.from({ length: daysBetween(from, last) + 1 }, (_, i) => addDays(from, i))
  const stored = await db.music_days.bulkGet(wanted)
  const missing = wanted.filter((_, i) => !isFresh(stored[i], s.user, now))
  if (!missing.length) return
  const days = new Map(wanted.filter(d => d >= missing[0] && d <= missing.at(-1)!).map(d => [d, new Map<string, Play>()]))
  // Asks for a little more on both ends, then sorts songs into days by local time.
  const uts = (d: string) => String(Date.parse(d + 'T00:00:00Z') / 1000)
  const range = { from: uts(addDays(missing[0], -1)), to: uts(addDays(missing.at(-1)!, 2)), limit: '500' }
  for (let page = 1, pages = 1; page <= pages; page++) {
    const r = await ask(s, { ...range, page: String(page) })
    pages = r.pages
    for (const t of r.tracks) {
      // The song playing right now has no date yet.
      const day = t.date && days.get(today(new Date(Number(t.date.uts) * 1000)))
      if (!day) continue
      const play: Play = [t.artist['#text'], t.album?.['#text'] ?? '', t.name, 0], key = JSON.stringify(play)
      if (!day.has(key)) day.set(key, play)
      day.get(key)![3]++
    }
  }
  if ((await musicSettings())?.user !== s.user) return
  await db.music_days.bulkPut([...days].map(([date, plays]) => ({ date, user: s.user, fetched: now, plays: [...plays.values()] })))
}
let queue: Promise<unknown> = Promise.resolve()
/** One request at a time, so two cards never fetch the same days twice. */
export function loadMusic(from: string, to: string): Promise<void> {
  const mine = queue.then(() => load(from, to))
  queue = mine.catch(() => {})
  return mine
}

export interface Top { name: string; by: string; plays: number }
export function musicSummary(days: MusicDay[]) {
  const all = days.flatMap(d => d.plays)
  const top = (name: (p: Play) => string, by: (p: Play) => string): Top[] => {
    const m = new Map<string, Top>()
    for (const p of all) {
      if (!name(p)) continue
      const key = JSON.stringify([name(p), by(p)]), t = m.get(key) ?? { name: name(p), by: by(p), plays: 0 }
      t.plays += p[3]; m.set(key, t)
    }
    return [...m.values()].sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name, 'cs'))
  }
  return { plays: all.reduce((a, p) => a + p[3], 0), artists: top(p => p[0], () => ''), songs: top(p => p[2], p => p[0]), albums: top(p => p[1], p => p[0]) }
}
const part = (s: string) => encodeURIComponent(s).replace(/%20/g, '+')
export const artistUrl = (artist: string) => `https://www.last.fm/music/${part(artist)}`
export const albumUrl = (artist: string, album: string) => `${artistUrl(artist)}/${part(album)}`
export const songUrl = (artist: string, song: string) => `${artistUrl(artist)}/_/${part(song)}`
export const songs = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'song' : 'songs'}`
