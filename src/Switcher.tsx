import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { supabase } from './lib/supabase'

/**
 * Ctrl+K / ⌘K, the portal's copy of the shared kit's switcher (Adrian,
 * 4 Dec 2026, standard 2 of 7; the Tailwind modules carry
 * src/components/kit/Switcher.tsx, Pulse KitExtras.tsx). Type a few
 * letters, Enter: any Cyra app you can open, plus this page's own places
 * (Ops passes its sections).
 *
 * my_modules() is asked once per tab, on first open, and kept in
 * sessionStorage under the same key the modules use, so opening it again
 * here or in any module costs the database nothing.
 */
type Module = { code: string; name: string; path: string; description?: string | null }
export type Place = { id: string; label: string; go: () => void }
type Hit = { id: string; label: string; group: string; go: () => void }

const CACHE = 'cyrix.switcher.modules'
let pending: Promise<Module[]> | null = null

function loadModules(): Promise<Module[]> {
  try {
    const hit = sessionStorage.getItem(CACHE)
    if (hit) return Promise.resolve(JSON.parse(hit) as Module[])
  } catch { /* fall through */ }
  pending ??= Promise.resolve(supabase.rpc('my_modules')).then(({ data, error }) => {
    if (error || !Array.isArray(data)) { pending = null; return [] }
    const list = (data as Module[]).filter(m => m.path).map(m => ({ code: m.code, name: m.name, path: m.path, description: m.description }))
    try { sessionStorage.setItem(CACHE, JSON.stringify(list)) } catch { /* not kept */ }
    return list
  })
  return pending
}

/** CYRA has its own accounts: hand it a fresh token, as its tile does. */
async function openCyra() {
  let { data: { session } } = await supabase.auth.getSession()
  const issued = (() => {
    try { return JSON.parse(atob(session!.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).iat as number } catch { return 0 }
  })()
  if (session && Date.now() / 1000 - issued > 300) session = (await supabase.auth.refreshSession()).data.session
  if (session) window.location.assign(`/cyra/sso#pt=${encodeURIComponent(session.access_token)}`)
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const shortcut = isMac ? '⌘ K' : 'Ctrl K'

/** Ctrl+K / ⌘K anywhere opens it. */
export function useSwitcherKey(setOpen: (v: boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])
}

/** The "Go to…" box in the top bar; an icon alone on a phone. */
export function GoToButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="kit-goto" onClick={onOpen} aria-label="Go to a page or app" title={`Go to a page or app (${shortcut})`}>
      <Search size={16} />
      <span className="kit-goto-text">Go to…</span>
      <kbd>{shortcut}</kbd>
    </button>
  )
}

export default function Switcher({ here, places = [], known, onClose }: {
  here: string
  places?: Place[]
  /** The app list, when the page already has it (the portal's tiles): no call at all then. */
  known?: Array<{ code: string; name: string; path: string; description?: string | null }>
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [modules, setModules] = useState<Module[] | null>(null)
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    let alive = true
    if (known) setModules(known)
    else void loadModules().then(m => { if (alive) setModules(m) })
    return () => { alive = false }
  }, [known])

  const hits = useMemo<Hit[]>(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const match = (s: string) => words.every(w => s.toLowerCase().includes(w))
    const mine = places.filter(p => match(`${p.label} ${here}`)).map(p => ({ id: `p:${p.id}`, label: p.label, group: here, go: () => { onClose(); p.go() } }))
    const apps = [{ code: 'home', name: 'All apps', path: '/' } as Module, ...(modules ?? [])]
      .filter(m => match(`${m.name} ${m.description ?? ''}`))
      .map(m => ({ id: `m:${m.code}`, label: m.name, group: 'Apps', go: () => { onClose(); if (m.code === 'cyra') void openCyra(); else window.location.assign(m.path) } }))
    return [...mine, ...apps]
  }, [q, places, modules, here, onClose])

  useEffect(() => { setAt(0) }, [q])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(i + 1, hits.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); hits[at]?.go() }
  }

  return createPortal(
    <div className="kit-switch" role="dialog" aria-modal="true" aria-label="Go to a page or app" onKeyDown={onKey}>
      <button className="kit-switch-scrim" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div className="kit-switch-box">
        <div className="kit-switch-input">
          <Search size={17} />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Go to a page or app…" aria-label="Search pages and apps" />
          <kbd>Esc</kbd>
        </div>
        <ul>
          {hits.map((h, i) => (
            <li key={h.id}>
              {(i === 0 || hits[i - 1].group !== h.group) && <div className="kit-switch-group">{h.group}</div>}
              <button type="button" className={i === at ? 'is-on' : ''} onMouseMove={() => setAt(i)} onClick={h.go}>{h.label}</button>
            </li>
          ))}
          {!hits.length && <li className="kit-switch-none">Nothing matches.</li>}
          {modules === null && <li className="kit-switch-none">Loading your apps…</li>}
        </ul>
      </div>
    </div>,
    document.body,
  )
}
