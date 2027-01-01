import { createClient } from '@supabase/supabase-js'
import { useEffect, useSyncExternalStore } from 'react'
import { getMeta, pendingCount, setMeta, setOnWrite, wipe } from './db'
import { syncOnce } from './sync'
import { pruneMusic } from './lastfm'

// Both values are public by design. Row Level Security in the database protects the data.
export const supabase = createClient(
  'https://jlaweutpowmxhxkijuob.supabase.co',
  'sb_publishable_A6PfZ0NZgiy7ZA0SeSSeVA_h0evkKoL',
)

type State = { user: string | null; syncing: boolean; error: string | null; online: boolean }
let state: State = { user: localStorage.getItem('user'), syncing: false, error: null, online: navigator.onLine }
const listeners = new Set<() => void>()
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach(l => l()) }
export const useSession = () => useSyncExternalStore(l => (listeners.add(l), () => listeners.delete(l)), () => state)

let again = false
let leaving = false
let running: Promise<void> = Promise.resolve()
export function sync(): Promise<void> {
  if (!state.user || !navigator.onLine || leaving) return Promise.resolve()
  if (state.syncing) { again = true; return running }
  return (running = run())
}
async function run() {
  set({ syncing: true })
  try {
    const { data } = await supabase.auth.getSession()
    // The remembered user keeps the app usable offline; the server only accepts a real session.
    if (data.session) await syncOnce(supabase, data.session.user.id)
    else if (state.user) throw new Error('Could not confirm your login yet')
    set({ error: null })
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e) })
  } finally {
    set({ syncing: false })
    if (again) { again = false; schedule() }
  }
}
let timer: ReturnType<typeof setTimeout>
let waitingSince = 0
/** Syncs shortly after the last change, but never waits longer than 3 seconds while changes keep coming. */
export function schedule() {
  waitingSince ||= Date.now()
  clearTimeout(timer)
  timer = setTimeout(() => { waitingSince = 0; sync() }, Math.max(0, Math.min(600, waitingSince + 3000 - Date.now())))
}

export async function login(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  const owner = await getMeta('owner')
  if (owner && owner !== data.user.id) await wipe()
  await setMeta('owner', data.user.id)
  location.hash = '#/'
  localStorage.setItem('user', data.user.id)
  set({ user: data.user.id, error: null })
  navigator.storage?.persist?.()
  sync()
}

export async function logout() {
  await running
  if (await pendingCount()) await sync()
  const left = await pendingCount()
  if (left && !confirm(`${left} change(s) have not synced yet and will be lost. Log out anyway?`)) return
  // The login page must not appear, and no sync may write, until this device has been cleared.
  leaving = true
  try {
    await running
    await supabase.auth.signOut({ scope: 'local' })
    localStorage.removeItem('user')
    await wipe()
    set({ user: null, error: null })
  } finally {
    leaving = false
  }
}

export function useAutoSync() {
  useEffect(() => {
    setOnWrite(schedule)
    pruneMusic()
    const { data } = supabase.auth.onAuthStateChange(event => {
      // The login expired or was revoked. Data on this device is kept for the next login.
      if (event === 'SIGNED_OUT' && !leaving) { localStorage.removeItem('user'); set({ user: null }) }
    })
    const net = () => { set({ online: navigator.onLine }); sync() }
    const seen = () => { if (document.visibilityState === 'visible') sync() }
    addEventListener('online', net); addEventListener('offline', net)
    document.addEventListener('visibilitychange', seen)
    const every = setInterval(sync, 60_000)
    sync()
    return () => {
      data.subscription.unsubscribe(); clearInterval(every)
      removeEventListener('online', net); removeEventListener('offline', net)
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])
}
