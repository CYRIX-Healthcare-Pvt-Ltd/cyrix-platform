import { useEffect, useRef, useState } from 'react'
import {
  Activity, Bot, Bug, Check, Clock, GitCommit, Grid2x2, LineChart, PanelLeft, Server, ShieldCheck, Timer, Users, BarChart3,
  type LucideIcon,
} from 'lucide-react'

/**
 * Ops' side menu: cyrix-nav-kit v2's panel (the modules' AppFrame.tsx), ported to the portal's plain CSS because the
 * portal has no Tailwind. Same look, same three ways to sit (Expanded / Collapsed / Expand on hover) and the same
 * `cyrix.nav` key, so the choice made in My Task or Workplace holds here (Adrian, 4 Dec: "do ops, workplace and pulse").
 *
 * Ops is one long page, so each row jumps to a section, and the row for the section on screen is lit as you scroll.
 * Computer only; on a phone the sideways section links in the toolbar stay.
 */
type Mode = 'open' | 'folded' | 'hover'
const KEY = 'cyrix.nav'
const MODES: Array<[Mode, string]> = [['open', 'Expanded'], ['folded', 'Collapsed'], ['hover', 'Expand on hover']]

function readMode(): Mode {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'open' || v === 'folded' || v === 'hover') return v
  } catch { /* private window */ }
  return window.innerWidth < 1280 ? 'folded' : 'open'
}

/** Icon and colour per section, like the tiles: one look for each kind of thing. */
const LOOK: Record<string, [LucideIcon, string]> = {
  status: [Activity, 'teal'], online: [Users, 'sky'], uptime: [Timer, 'green'], errors: [Bug, 'red'],
  usage: [BarChart3, 'blue'], ai: [Bot, 'violet'], pulse: [LineChart, 'indigo'], security: [ShieldCheck, 'rose'],
  cron: [Clock, 'amber'], infra: [Server, 'slate'], changes: [GitCommit, 'cyan'],
}

export default function OpsNav({ sections }: { sections: ReadonlyArray<readonly [string, string]> }) {
  const [mode, setModeState] = useState<Mode>(readMode)
  const [hovering, setHovering] = useState(false)
  const [menu, setMenu] = useState(false)
  const [current, setCurrent] = useState<string>(sections[0]?.[0] ?? '')
  const folded = !(mode === 'open' || (mode === 'hover' && (hovering || menu)))

  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) setModeState(readMode()) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Light the section on screen: the last one whose top has passed a third of the way down.
  useEffect(() => {
    const onScroll = () => {
      const line = window.innerHeight / 3
      let at = sections[0]?.[0] ?? ''
      for (const [id] of sections) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top < line) at = id
      }
      setCurrent(at)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [sections])

  const setMode = (m: Mode) => {
    try { localStorage.setItem(KEY, m) } catch { /* not kept */ }
    setModeState(m); setMenu(false); if (m !== 'hover') setHovering(false)
  }

  return (
    <div className={`kit-rail${mode === 'open' ? ' is-open' : ''}`}>
      <aside
        className={`kit-panel${folded ? ' is-folded' : ''}${mode === 'hover' && !folded ? ' is-floating' : ''}`}
        aria-label="Ops sections"
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onFocus={() => setHovering(true)}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHovering(false) }}
      >
        <div className="kit-head">{folded ? <span className="kit-dot" aria-hidden="true" /> : <span>Ops</span>}</div>
        <nav className="kit-list">
          {sections.map(([id, name]) => {
            const [Icon, tone] = LOOK[id] ?? [Activity, 'slate']
            return (
              <a key={id} href={`#${id}`} className={`kit-link${current === id ? ' is-on' : ''}`} aria-current={current === id ? 'location' : undefined}
                title={folded ? name : undefined} aria-label={folded ? name : undefined}>
                <span className={`kit-chip tone-${tone}`}><Icon size={16} /></span>
                {!folded && <span className="kit-label">{name}</span>}
              </a>
            )
          })}
        </nav>
        <div className="kit-foot">
          <a href="/" className="kit-link" title={folded ? 'All apps' : undefined}>
            <span className="kit-chip tone-plain"><Grid2x2 size={16} /></span>
            {!folded && <span className="kit-label">All apps</span>}
          </a>
          <div className="kit-menu-wrap">
            <button type="button" className="kit-link kit-quiet" onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-haspopup="menu"
              title={`Side menu: ${MODES.find(([m]) => m === mode)?.[1]}`}>
              <span className="kit-chip"><PanelLeft size={16} /></span>
              {!folded && <span className="kit-label">Side menu</span>}
            </button>
            {menu && <ModeMenu mode={mode} onPick={setMode} onClose={() => setMenu(false)} />}
          </div>
        </div>
      </aside>
    </div>
  )
}

function ModeMenu({ mode, onPick, onClose }: { mode: Mode; onPick: (m: Mode) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: PointerEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [onClose])
  return (
    <div ref={ref} role="menu" aria-label="Side menu" className="kit-menu">
      <p>Side menu</p>
      {MODES.map(([m, label]) => (
        <button key={m} type="button" role="menuitemradio" aria-checked={mode === m} onClick={() => onPick(m)}>
          <span className="kit-tick">{mode === m && <Check size={15} />}</span>{label}
        </button>
      ))}
    </div>
  )
}
