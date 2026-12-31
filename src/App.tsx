import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, pendingCount } from './db'
import { login, sync, useAutoSync, useSession } from './session'
import { CatchUp } from './CatchUp'
import { Dashboard } from './Dashboard'
import { DecisionLayer } from './Decisions'
import { Measures } from './Measures'
import { GoalLayer, Goals } from './Goals'
import { MomentLayer } from './Moment'
import { Settings } from './Settings'
import { Timeline } from './Timeline'
import { Today } from './Today'
import { ToastView, useHash } from './ui'

export function App() {
  useAutoSync()
  const { user } = useSession()
  // Without a page in the address: the Dashboard on a big screen, Today on a phone.
  const page = useHash() || (matchMedia('(min-width: 860px)').matches ? 'dashboard' : 'today')
  if (!user) return <Login />
  const tabs = [['dashboard', '🏠', 'Dashboard'], ['today', '☀️', 'Today'], ['timeline', '📖', 'Timeline'], ['goals', '🎯', 'Goals'], ['measures', '📈', 'Measurements'], ['catch-up', '🗓️', 'Catch up'], ['settings', '⚙️', 'Settings']]
  return (
    <div className="app">
      <nav>
        <span className="brand"><img src={import.meta.env.BASE_URL + 'icon.svg'} alt="" />Daydoo</span>
        {tabs.map(([h, icon, name]) => <a key={h} className={h === 'catch-up' || h === 'measures' ? 'only-desktop' : undefined} href={`#/${h}`} aria-current={page === h || (h === 'goals' && page === 'decisions') ? 'page' : undefined}><span aria-hidden>{icon}</span>{name}</a>)}
      </nav>
      <div className="content">
        <SyncNote />
        {page === 'settings' ? <Settings /> : page === 'timeline' ? <Timeline /> : page === 'catch-up' ? <CatchUp /> : page === 'goals' || page === 'decisions' ? <Goals tab={page} /> : page === 'measures' ? <Measures /> : page === 'dashboard' ? <Dashboard /> : <Today />}
      </div>
      <GoalLayer />
      <DecisionLayer />
      <MomentLayer />
      <ToastView />
    </div>
  )
}

function SyncNote() {
  const { online, error } = useSession()
  const waiting = useLiveQuery(pendingCount) ?? 0
  const uploading = useLiveQuery(async () => {
    const ids = await db.photo_files.where('uploaded').equals(0).primaryKeys()
    return (await db.photos.bulkGet(ids)).filter(p => p && !p.deleted).length
  }) ?? 0
  if (online && !error) return uploading ? <div className="sync-note" role="status">Uploading {uploading} photo{uploading > 1 ? 's' : ''}…</div> : null
  const saved = waiting ? `${waiting} change${waiting > 1 ? 's' : ''} saved on this device, waiting to sync` : ''
  return (
    <div className="sync-note" role="status">
      <span>{online ? 'Sync is not working right now. ' : 'You are offline. '}{saved && saved + '.'}{online && error && <small>{error}</small>}</span>
      {online && <button onClick={sync}>Try again</button>}
    </div>
  )
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <main className="login">
      <img src={import.meta.env.BASE_URL + 'icon.svg'} alt="" />
      <h1>Daydoo</h1>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('')
        try { await login(email.trim(), password) }
        catch (x) {
          const m = x instanceof Error ? x.message : ''
          setError(!navigator.onLine ? 'You are offline. Connect to log in.' : /invalid login/i.test(m) ? 'That email and password do not match.' : `Could not log in. ${m}`)
          setBusy(false)
        }
      }}>
        <label className="field">Email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="field">Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary wide" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
    </main>
  )
}
