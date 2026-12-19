/*
 * Notifications on the phone and the desktop (KPI 0154).
 *
 * Registered at "/" by the portal and by KPI, so one device has one
 * subscription for the whole platform — and it replaces whatever was
 * registered at "/" before (see sw.js), which had no reason to stay.
 *
 * Registered as /push-sw.js?offline=1 (lib/offline.ts, the test logins first;
 * the user, 19 Dec) it also keeps a copy of the portal and Travel, so the app
 * opens with no data or Wi-Fi and a visit photo can still be taken. The
 * network always comes first; the copy is used only when it fails, and it is
 * renewed on every visit that reaches the network. Without ?offline=1 there
 * is no fetch handler at all, so nobody else's pages pass through here.
 *
 * The push function sends { title, body, url, tag }.
 */

self.addEventListener('install', () => self.skipWaiting())

const OFFLINE = new URL(self.location.href).searchParams.get('offline') === '1'
const CACHE = 'cyrix-offline-1'
/** Files kept at most; the least recently used go first (old builds' files). */
const KEEP = 300
const PAGES = ['/', '/travel/']

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    if (!OFFLINE) { await caches.delete(CACHE); return }
    await self.clients.claim()
    await warm()
  })())
})

// A page asks for the copy to be renewed (each online visit).
self.addEventListener('message', (event) => {
  if (OFFLINE && event.data && event.data.type === 'offline-warm') event.waitUntil(warm())
})

/** The two pages and every file they load first, fetched fresh. */
async function warm() {
  const c = await caches.open(CACHE)
  for (const key of PAGES) {
    try {
      const res = await fetch(key, { cache: 'no-store' })
      if (!res.ok || res.redirected) continue
      const html = await res.clone().text()
      await c.put(key, res)
      const files = [...html.matchAll(/(?:src|href)="(\/(?:travel\/)?assets\/[^"]+)"/g)].map(m => m[1])
      await Promise.all(files.map(async (f) => {
        if (await c.match(f)) return
        const r = await fetch(f)
        if (r.ok) await c.put(f, r)
      }))
    } catch { /* offline now: the copy stays as it is */ }
  }
  await trim(c)
}

async function trim(c) {
  const keys = await c.keys()
  const old = keys.filter(k => !PAGES.includes(new URL(k.url).pathname))
  for (const k of old.slice(0, Math.max(0, old.length - KEEP))) await c.delete(k)
}

const late = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))

/** A page: the network, kept as the copy; the copy when the network fails or takes over 10 s. */
async function page(req, key) {
  const c = await caches.open(CACHE)
  // Known to be offline: the copy at once, not after the network gives up.
  if (self.navigator && self.navigator.onLine === false) { const hit = await c.match(key); if (hit) return hit }
  try {
    const res = await Promise.race([fetch(req), late(10000)])
    if (res.ok && res.type === 'basic' && !res.redirected) await c.put(key, res.clone())
    return res
  } catch (e) {
    const hit = await c.match(key)
    if (hit) return hit
    throw e
  }
}

/** A built file (its name changes with every build): the copy if there is one, else the network. */
async function built(event) {
  const c = await caches.open(CACHE)
  const hit = await c.match(event.request)
  if (hit) {
    // Used again: moved to the back of the queue, so a file the app still loads is never the one dropped.
    event.waitUntil(c.put(event.request, hit.clone()).catch(() => {}))
    return hit
  }
  const res = await fetch(event.request)
  if (res.ok && res.type === 'basic') event.waitUntil(c.put(event.request, res.clone()).then(() => trim(c)).catch(() => {}))
  return res
}

/** Anything else of ours (icons): the network, the copy when it fails. */
async function fresh(event) {
  const c = await caches.open(CACHE)
  try {
    const res = await fetch(event.request)
    if (res.ok && res.type === 'basic') event.waitUntil(c.put(event.request, res.clone()).catch(() => {}))
    return res
  } catch (e) {
    const hit = await c.match(event.request)
    if (hit) return hit
    throw e
  }
}

if (OFFLINE) {
  self.addEventListener('fetch', (event) => {
    const req = event.request
    if (req.method !== 'GET') return
    const u = new URL(req.url)
    if (u.origin !== self.location.origin) return
    const p = u.pathname
    const travel = p === '/travel' || p.startsWith('/travel/')
    if (req.mode === 'navigate') {
      // The portal's home and Travel only; every other module goes to the network as before.
      if (p === '/' || travel) event.respondWith(page(req, travel ? '/travel/' : '/'))
      return
    }
    if (p.startsWith('/assets/') || p.startsWith('/travel/assets/')) { event.respondWith(built(event)); return }
    if (/^\/[^/]+\.(png|svg|ico|woff2?)$/.test(p) || p === '/travel/favicon.svg') event.respondWith(fresh(event))
  })
}

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = { body: event.data && event.data.text() } }
  event.waitUntil(
    self.registration.showNotification(d.title || 'Cyrix', {
      body: d.body || '',
      icon: '/icon-192.png',
      // The status-bar mark: Android draws only its shape in one colour, so it is the C of the Cyrix logo in white on nothing (the user, 12 Oct).
      badge: '/icon-badge-96.png',
      // A message's picture, shown large on Android and computers (KPI 0271); iPhone shows the text only.
      image: d.image || undefined,
      tag: d.tag || undefined,
      renotify: !!d.tag,
      data: { url: d.url || '/' },
    }),
  )
})

// Opens the page it is about: a Cyrix window already open goes there,
// otherwise a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const same = wins.find(w => w.url === url)
    if (same) return same.focus()
    const any = wins.find(w => new URL(w.url).origin === self.location.origin)
    if (any && 'navigate' in any) {
      try { const w = await any.navigate(url); if (w) return w.focus() } catch { /* not ours to steer */ }
    }
    return self.clients.openWindow(url)
  })())
})
