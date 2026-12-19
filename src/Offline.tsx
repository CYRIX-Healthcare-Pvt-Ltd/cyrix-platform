import { useEffect, useState, type CSSProperties } from 'react'
import { ArrowRight, LayoutGrid, Wifi, WifiOff, type LucideIcon } from 'lucide-react'
import CyraMark from './CyraMark'
import ThemeToggle from './ThemeToggle'
import { useOnline, type OfflineMe } from './lib/offline'

/**
 * The portal with no data or Wi-Fi (the user, 19 Dec): drawn from what the last online visit kept, nothing asked of
 * the server. Only Travel opens (its visit camera works offline); every other tile is dimmed and says so when pressed.
 * When the connection returns, one press loads it afresh (never by itself: a weak signal comes and goes, and a
 * reload then cancelled the press on Travel).
 */
export default function OfflinePortal({ me, icons }: { me: OfflineMe; icons: Record<string, LucideIcon> }) {
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => { window.cyraSplash?.done() }, [])
  const online = useOnline()
  useEffect(() => {
    if (!note) return
    const t = window.setTimeout(() => setNote(null), 3000)
    return () => window.clearTimeout(t)
  }, [note])

  return (
    <div className="portal">
      <header className="bar">
        <CyraMark />
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}><ThemeToggle /></div>
      </header>
      {online
        ? <button type="button" className="offline-bar back" onClick={() => window.location.reload()}><Wifi size={14} />Back online · Refresh</button>
        : <div className="offline-bar" role="status"><WifiOff size={14} />Offline · only Travel photos work</div>}
      <main className="portal-main">
        <h1><span className="r1-hello">Hello, </span>{me.full_name.split(/\s+/)[0]}</h1>
        <div className="tiles" style={{ marginTop: '1rem' }}>
          {me.tiles.map((m, i) => {
            const Icon = (m.icon && icons[m.icon]) || LayoutGrid
            const on = m.code === 'travel'
            return (
              <a key={m.code} className={`tile${on ? '' : ' tile-off'}`} data-module={m.code} href={on ? m.path : undefined}
                style={{ '--i': i } as CSSProperties} aria-disabled={!on}
                onClick={on ? undefined : e => { e.preventDefault(); setNote(`No internet. ${m.name} opens when you are back online.`) }}>
                <span className="tile-icon"><Icon size={22} /></span>
                <span className="tile-body">
                  <span className="tile-name">{m.name}</span>
                  <span className="tile-desc">{on ? 'Visit photo' : 'Needs internet'}</span>
                </span>
                {on && <ArrowRight className="tile-go" size={17} />}
              </a>
            )
          })}
        </div>
      </main>
      {note && <p className="offline-note" role="status">{note}</p>}
    </div>
  )
}
