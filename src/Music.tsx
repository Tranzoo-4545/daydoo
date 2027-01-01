import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveSetting } from './db'
import { addDays, format, weekStart } from './dates'
import { albumUrl, artistUrl, loadMusic, musicSettings, musicSummary, songs, songUrl, testMusic, type MusicDay, type MusicSettings as Saved } from './lastfm'
import { Bar } from './Goals'
import { useSession } from './session'
import { say, useToday } from './ui'

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>
/** Last.fm asks for this credit wherever its data is shown. */
export const MusicCredit = () => <small className="credit"><Out href="https://www.last.fm">Powered by AudioScrobbler and Last.fm</Out></small>

/** Listening between two days from this device, refreshed from Last.fm while it is on screen. Null when not connected. */
export function useMusic(from: string, to: string, where: 'card' | 'calendar') {
  const { online } = useSession()
  const settings = useLiveQuery(async () => (await musicSettings()) ?? null)
  const on = !!settings && (where === 'card' || settings.calendar), user = settings?.user
  const days = useLiveQuery(async () => (on ? (await db.music_days.where('date').between(from, to, true, true).toArray()).filter(d => d.user === user) : []), [on, user, from, to])
  const [state, setState] = useState({ loading: true, error: '' })
  useEffect(() => {
    if (!on) return
    let here = true
    const go = async () => {
      let error = ''
      try { await loadMusic(from, to) } catch (e) { error = e instanceof Error ? e.message : String(e) }
      if (here) setState({ loading: false, error })
    }
    setState({ loading: true, error: '' })
    go()
    const every = setInterval(() => { if (document.visibilityState === 'visible') go() }, 5 * 60_000 + 1000)
    return () => { here = false; clearInterval(every) }
  }, [on, user, from, to, online])
  return on && days ? { ...state, user: user!, days: new Map<string, MusicDay>(days.map(d => [d.date, d])) } : null
}

export function MusicCard() {
  const now = useToday()
  const [back, setBack] = useState(0)
  const start = addDays(weekStart(now), -7 * back), before = addDays(start, -7)
  const music = useMusic(before, addDays(start, 6), 'card')
  if (!music) return null
  const all = [...music.days.values()]
  const week = musicSummary(all.filter(d => d.date >= start)), earlier = musicSummary(all.filter(d => d.date < start))
  const day = (d: string) => format(d, { day: 'numeric', month: 'short' })
  const title = back === 0 ? 'This week' : back === 1 ? 'Last week' : `${day(start)} – ${day(addDays(start, 6))}`
  return (
    <section className="card music">
      <header><h2>Music</h2><a href={`https://www.last.fm/user/${encodeURIComponent(music.user)}`} target="_blank" rel="noreferrer">Open Last.fm</a></header>
      <div className="week-nav"><button aria-label="Previous week" onClick={() => setBack(back + 1)}>‹</button><strong>{title}</strong>
        <button aria-label="Next week" disabled={back === 0} onClick={() => setBack(back - 1)}>›</button></div>
      {week.plays > 0 ? <>
        <p><b className="big">{songs(week.plays)}</b> <span className="soft">from {week.artists.length} {week.artists.length === 1 ? 'artist' : 'artists'}.{all.filter(d => d.date < start).length === 7 && ` The week before: ${earlier.plays.toLocaleString('en-GB')}.`}</span></p>
        <ol className="top" aria-label="Top artists">{week.artists.slice(0, 5).map(a => <li key={a.name}><span><Out href={artistUrl(a.name)}>{a.name}</Out></span><small>{a.plays}</small><Bar done={a.plays} target={week.artists[0].plays} label={a.name} /></li>)}</ol>
        <dl>{([['Top song', week.songs[0], songUrl], ['Top album', week.albums[0], albumUrl]] as const).map(([label, t, url]) => t &&
          <div key={label}><dt>{label}</dt><dd><b><Out href={url(t.by, t.name)}>{t.name}</Out></b> by <Out href={artistUrl(t.by)}>{t.by}</Out>, {t.plays}×</dd></div>)}</dl>
      </> : <p className="empty">{music.loading ? 'Loading from Last.fm…' : music.error ? 'Nothing saved for this week yet.' : 'No songs this week.'}</p>}
      {music.error && <p className="hint" role="status">{music.error} {week.plays > 0 && 'Showing the last saved numbers.'}</p>}
      <MusicCredit />
    </section>
  )
}

/** One line for the window with a whole day. */
export function MusicOfDay({ date }: { date: string }) {
  const music = useMusic(date, date, 'calendar'), day = music?.days.get(date)
  if (!day?.plays.length) return null
  const s = musicSummary([day])
  return <div className="music-day"><p>🎧 <b>{songs(s.plays)}</b>: {s.artists.slice(0, 5).map((a, i) => <Fragment key={a.name}>{i > 0 && ', '}<Out href={artistUrl(a.name)}>{a.name}</Out> ({a.plays})</Fragment>)}{s.artists.length > 5 && ` and ${s.artists.length - 5} more`}</p><MusicCredit /></div>
}

export function MusicSettings() {
  const saved = useLiveQuery(async () => (await musicSettings()) ?? null)
  if (saved === undefined) return null
  return <section><h2>Music from Last.fm</h2>
    <p className="hint">Shows what you listened to on the Dashboard and in the calendar. Daydoo only reads from Last.fm and sends none of your entries there. It needs a Last.fm Pro account. Copies are deleted after a week and loaded again when you look.</p>
    <MusicForm key={saved?.user ?? ''} saved={saved} /></section>
}
function MusicForm({ saved }: { saved: Saved | null }) {
  const [user, setUser] = useState(saved?.user ?? ''), [key, setKey] = useState(saved?.key ?? '')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const next = { user: user.trim(), key: key.trim() }
  const connect = async () => {
    setBusy(true); setError('')
    try { await testMusic(next); await saveSetting('lastfm', { calendar: true, ...saved, ...next }); say('Last.fm connected') }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  const disconnect = async () => { await saveSetting('lastfm', null); await db.music_days.clear(); setUser(''); setKey(''); say('Last.fm disconnected') }
  return (
    <form className="music-form" onSubmit={e => { e.preventDefault(); if (next.user && next.key && !busy) connect() }}>
      <label className="field">Last.fm username<input autoComplete="off" value={user} onChange={e => setUser(e.target.value)} /></label>
      <label className="field">API key<input autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)} /></label>
      {error && <p role="alert">{error}</p>}
      {saved && <label className="check"><input type="checkbox" checked={saved.calendar} onChange={() => saveSetting('lastfm', { ...saved, calendar: !saved.calendar })} /><span>Show music in the calendar</span></label>}
      <div className="row"><button className="primary" disabled={busy || !next.user || !next.key}>{busy ? 'Checking…' : saved ? 'Save' : 'Connect'}</button>
        {saved && <button type="button" onClick={disconnect}>Disconnect</button>}</div>
    </form>
  )
}
