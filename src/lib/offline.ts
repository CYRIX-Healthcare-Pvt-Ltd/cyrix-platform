import { useEffect, useState } from 'react'

/*
  The app with no data or Wi-Fi (the user, 19 Dec: "it can load, but a status bar shows offline, so they can choose
  travel module and camera"). The portal opens from the copy public/push-sw.js?offline=1 keeps, shows an Offline bar,
  and only Travel opens, for its visit camera. Test logins first.
*/
const TEST = new Set(['E6666', 'E7777', 'E8888', 'E9999'])
export const offlineOn = (ecode?: string | null) => !!ecode && TEST.has(ecode.toUpperCase())

const KEY = 'cyrix.offline.portal'
export type OfflineTile = { code: string; name: string; path: string; icon: string | null }
export type OfflineMe = { uid: string; id?: string; ecode: string; full_name: string; tiles: OfflineTile[] }

/** Whose session this browser holds now, read straight from storage (works with no network). */
function sessionUid(): string | null {
  try {
    // This project only: a phone can still hold the old project's sign-in from before the Mumbai move (19 Dec).
    const ref = new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0]
    const id = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) ?? 'null')?.user?.id
    if (id) return String(id)
  } catch { /* storage refused */ }
  return null
}

/** Kept after each online visit, for the offline screen; anyone the offline copy is not for, forgotten. */
export function rememberMe(me: OfflineMe) {
  try {
    if (offlineOn(me.ecode)) localStorage.setItem(KEY, JSON.stringify(me))
    else localStorage.removeItem(KEY)
  } catch { /* storage refused */ }
}

/** Temporary (19 Dec): why the offline screen was not used, shown under the load error. */
export function offlineWhy(): string {
  try {
    const raw = localStorage.getItem(KEY)
    const me = raw ? (JSON.parse(raw) as OfflineMe) : null
    const sid = sessionUid()
    return ['key:' + (me ? me.ecode : 'none'), 'session:' + (sid ? (me && sid === me.uid ? 'same' : 'other') : 'none'),
      'sw:' + (navigator.serviceWorker?.controller?.scriptURL.split('/').pop() ?? 'none'), 'net:' + navigator.onLine].join(' ')
  } catch (e) { return 'err ' + String(e).slice(0, 40) }
}

/** The person kept, only while the same person is still signed in on this browser. */
export function savedMe(): OfflineMe | null {
  try {
    const me = JSON.parse(localStorage.getItem(KEY) ?? 'null') as OfflineMe | null
    if (!me || !offlineOn(me.ecode)) return null
    return me.uid === sessionUid() ? me : null
  } catch { return null }
}

/** Whether the phone has a connection; changes as it comes and goes. */
export function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine !== false)
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

/** The worker at "/" with the offline copy for those it is for, without it for everybody else; the copy renewed now. */
export async function offlineWorker(ecode: string | null | undefined) {
  try {
    if (!('serviceWorker' in navigator) || navigator.onLine === false) return
    const cur = await navigator.serviceWorker.getRegistration('/')
    const script = cur?.active?.scriptURL ?? cur?.waiting?.scriptURL ?? cur?.installing?.scriptURL ?? ''
    const has = script.includes('offline=1')
    if (offlineOn(ecode)) {
      const reg = has && cur ? cur : await navigator.serviceWorker.register('/push-sw.js?offline=1', { scope: '/' })
      reg.active?.postMessage({ type: 'offline-warm' })
    } else if (has) {
      await navigator.serviceWorker.register('/push-sw.js', { scope: '/' })
    }
  } catch { /* the app works as before without it */ }
}
