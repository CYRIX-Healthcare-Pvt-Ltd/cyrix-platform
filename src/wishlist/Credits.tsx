import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, Clapperboard, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { wishlistOn } from '../lib/wishlist'
import { CREDITS, type Person } from './credits'
import './wishlist.css'

/**
 * The Easter-egg Credits page (plan doc, section 1). Reached by holding the Cyra mark for two
 * seconds, or at /credits. Black and white until a card is in the spotlight: the pointer on a
 * computer, a slow rotation on a phone (a tap holds it), nothing moving at all under reduce motion.
 */
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('')

export default function Credits() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    ;(async () => {
      const { data: auth } = await supabase.auth.getUser()
      const uid = auth.user?.id
      const me = uid ? await supabase.from('employees').select('ecode').eq('auth_user_id', uid).maybeSingle() : { data: null }
      if (!alive) return
      const ok = wishlistOn(String(me.data?.ecode ?? ''))
      setAllowed(ok)
      if (!ok) window.location.replace('/')
    })()
    return () => { alive = false }
  }, [])

  const people = useMemo(() => CREDITS.flatMap(s => s.people), [])
  const [spot, setSpot] = useState<number | null>(null)
  const [rolling, setRolling] = useState(false)
  const held = useRef(0)

  // A phone has no hover: the spotlight walks the cards every 3 s; a tap holds it for 10 s.
  useEffect(() => {
    const touch = window.matchMedia('(hover: none)').matches
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!touch || still) return
    const t = window.setInterval(() => {
      if (Date.now() < held.current) return
      setSpot(s => (s === null ? 0 : (s + 1) % people.length))
    }, 3000)
    return () => window.clearInterval(t)
  }, [people.length])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setRolling(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  if (!allowed) return <div className="credits" />

  let n = -1
  return (
    <div className="credits">
      <header className="credits-bar">
        <a className="credits-back" href="/"><ArrowLeft size={16} /> Back</a>
        <button className="credits-roll" onClick={() => setRolling(true)}><Clapperboard size={15} /> Roll credits</button>
      </header>
      <div className="credits-hero">
        <p className="credits-kicker">The people behind</p>
        <h1>Cyra<span className="credits-dot">.</span></h1>
      </div>
      {CREDITS.map(sec => (
        <section key={sec.title} className="credits-sec">
          <h2>{sec.title}</h2>
          <div className="credits-grid">
            {sec.people.map(p => {
              const i = ++n
              return <Card key={p.name} p={p} lit={spot === i}
                onTap={() => { held.current = Date.now() + 10_000; setSpot(i) }} />
            })}
          </div>
        </section>
      ))}
      <p className="credits-foot">Made in India, for everyone who keeps hospital equipment running.</p>
      {rolling && <Roll onClose={() => setRolling(false)} />}
    </div>
  )
}

function Card({ p, lit, onTap }: { p: Person; lit: boolean; onTap: () => void }) {
  const [broken, setBroken] = useState(false)
  return (
    <button type="button" className={`credit${lit ? ' lit' : ''}`} style={{ '--hue': p.hue } as CSSProperties} onClick={onTap}>
      <span className="credit-pic">
        {p.photo && !broken
          ? <img src={`/credits/${p.photo}`} alt="" onError={() => setBroken(true)} />
          : <span className="credit-initials">{initials(p.name)}</span>}
      </span>
      <span className="credit-text">
        <span className="credit-name">{p.name}</span>
        <span className="credit-role">{p.role}</span>
        <span className="credit-line">{p.line}</span>
      </span>
    </button>
  )
}

/** Film-style end credits: every section rolls up the screen once, then the page returns. */
function Roll({ onClose }: { onClose: () => void }) {
  return (
    <div className="roll" role="dialog" aria-label="End credits" onClick={onClose}>
      <button className="roll-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
      <div className="roll-track" onAnimationEnd={onClose}>
        <p className="roll-title">Cyra<span className="credits-dot">.</span></p>
        {CREDITS.map(sec => (
          <div key={sec.title} className="roll-sec">
            <p className="roll-head">{sec.title}</p>
            {sec.people.map(p => <p key={p.name} className="roll-row"><span>{p.role}</span><b>{p.name}</b></p>)}
          </div>
        ))}
        <p className="roll-end">Thank you.</p>
      </div>
    </div>
  )
}
