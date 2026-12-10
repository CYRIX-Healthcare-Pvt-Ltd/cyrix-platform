import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Volume2, VolumeX, X } from 'lucide-react'
import { local, session } from '../lib/storage'
import { startScore, type Score } from './score'
import { CREDITS, type Person } from './credits'
import './credits.css'

/**
 * The Easter-egg Credits page, reached at /credits or by holding the Cyra mark for two seconds, set like a streaming service's home
 * (the user, 5 Dec: "Netflix vibe ... with all the glory ... but still professional and our theme"):
 * a short ident, a full-width billboard that features one person at a time, and a row per
 * section that scrolls sideways. Cyra's own red and black; nobody else's marks.
 *
 * Black and white until in the spotlight: the billboard's person is always in colour, row
 * cards turn colour on hover or focus. On a phone the billboard moves on every 6 s by itself;
 * a tap on a card features that person. Nothing moves under reduce motion.
 *
 * Quiet music plays underneath (score.ts, made in the browser, nothing to license), from
 * the first press on the page because browsers allow no sound before one. The speaker
 * button turns it off and the choice is remembered; it swells a little for Roll credits.
 */
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('')
const LEVEL = 0.3 // master volume, 0 to 1: kept low: about -35 dB average, -21 dB peak
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Word({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="5 -71.4 257 72.8" aria-label="Cyra">
      <path d="M33.2 1.4L33.2 1.4Q20.2 1.4 12.6-5.9Q5-13.1 5-26.6L5-26.6L5-43.4Q5-56.9 12.6-64.2Q20.2-71.4 33.2-71.4L33.2-71.4Q46.1-71.4 53.2-64.4Q60.2-57.3 60.2-45L60.2-45L60.2-44.4L47.2-44.4L47.2-45.4Q47.2-51.6 43.8-55.6Q40.3-59.6 33.2-59.6L33.2-59.6Q26.2-59.6 22.2-55.3Q18.2-51 18.2-43.6L18.2-43.6L18.2-26.4Q18.2-19.1 22.2-14.8Q26.2-10.4 33.2-10.4L33.2-10.4Q40.3-10.4 43.8-14.5Q47.2-18.5 47.2-24.6L47.2-24.6L47.2-26.4L60.2-26.4L60.2-25Q60.2-12.7 53.2-5.7Q46.1 1.4 33.2 1.4Z" />
        <path d="M98.2 0L85 0L85-24.1L61.2-70L75.9-70L90.7-40L92.5-40L107.3-70L122-70L98.2-24.1L98.2 0Z" />
        <path d="M138.6 0L125.4 0L125.4-70L155.8-70Q162.4-70 167.3-67.7Q172.2-65.4 174.9-61.2Q177.6-57 177.6-51.3L177.6-51.3L177.6-50.1Q177.6-43.8 174.6-39.9Q171.6-36 167.2-34.2L167.2-34.2L167.2-32.4Q171.2-32.2 173.4-29.7Q175.6-27.1 175.6-22.9L175.6-22.9L175.6 0L162.4 0L162.4-21Q162.4-23.4 161.2-24.9Q159.9-26.4 157-26.4L157-26.4L138.6-26.4L138.6 0ZM138.6-58L138.6-38.4L154.4-38.4Q159.1-38.4 161.8-41.0Q164.4-43.5 164.4-47.7L164.4-47.7L164.4-48.7Q164.4-52.9 161.8-55.5Q159.2-58 154.4-58L154.4-58L138.6-58Z" />
        <path d="M193.4 0L179.8 0L198.2-70L221.2-70L239.6 0L226 0L222.2-15.4L197.2-15.4L193.4 0ZM208.8-61.7L200.3-27.6L219.1-27.6L210.6-61.7L208.8-61.7Z" />
        <path className="cr-dot" d="M252.4 1.4L252.4 1.4Q248.3 1.4 245.6-1.3Q242.8-3.9 242.8-8.1L242.8-8.1Q242.8-12.3 245.6-15.0Q248.3-17.6 252.4-17.6L252.4-17.6Q256.4-17.6 259.1-15.0Q261.8-12.3 261.8-8.1L261.8-8.1Q261.8-3.9 259.1-1.3Q256.4 1.4 252.4 1.4Z" />
    </svg>
  )
}

export default function Credits() {
  // Anyone signed in may find it; App.tsx only routes here with a session.
  // Each person with the section they appear under, for the billboard's tag line.
  const people = useMemo(() => CREDITS.flatMap(s => s.people.map(p => ({ ...p, section: s.title }))), [])
  const [hero, setHero] = useState(0)
  const [rolling, setRolling] = useState(false)
  const paused = useRef(0)
  // The ident plays once a browser session (press anywhere to skip).
  const [ident, setIdent] = useState(() => {
    if (still()) return false
    try { return session.getItem('cyra.credits.ident') !== '1' } catch { return false }
  })
  useEffect(() => {
    if (!ident) return
    try { session.setItem('cyra.credits.ident', '1') } catch { /* plays again */ }
    const t = window.setTimeout(() => setIdent(false), 2400)
    return () => window.clearTimeout(t)
  }, [ident])

  // The billboard moves on by itself; a choice holds it for 15 s.
  useEffect(() => {
    if (still()) return
    const t = window.setInterval(() => {
      if (Date.now() < paused.current || document.hidden) return
      setHero(h => (h + 1) % people.length)
    }, 6000)
    return () => window.clearInterval(t)
  }, [people.length])
  const feature = (i: number) => {
    paused.current = Date.now() + 15_000
    setHero(i)
    window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' })
  }

  const [sound, setSound] = useState(() => {
    try { return local.getItem('cyra.credits.sound') !== 'off' } catch { return true }
  })
  const score = useRef<Score | null>(null)
  useEffect(() => {
    if (!sound) return
    const s = startScore(LEVEL)
    if (!s) return
    score.current = s
    const kick = () => s.resume()
    const vis = () => (document.hidden ? s.pause() : s.resume())
    window.addEventListener('pointerdown', kick)
    window.addEventListener('keydown', kick)
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.removeEventListener('pointerdown', kick)
      window.removeEventListener('keydown', kick)
      document.removeEventListener('visibilitychange', vis)
      s.stop()
      score.current = null
    }
  }, [sound])
  useEffect(() => { score.current?.setLevel(rolling ? LEVEL * 1.6 : LEVEL) }, [rolling, sound])
  const toggleSound = () => setSound(on => {
    try { local.setItem('cyra.credits.sound', on ? 'off' : 'on') } catch { /* this visit only */ }
    return !on
  })

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setRolling(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  const p = people[hero]!
  let n = -1
  return (
    <div className="credits">
      {ident && (
        <div className="cr-ident" onClick={() => setIdent(false)} aria-hidden="true">
          <Word className="cr-ident-word" />
        </div>
      )}

      <header className="cr-nav">
        <Word className="cr-nav-word" />
        <span className="cr-nav-tag">Credits</span>
        <button className="cr-sound" onClick={toggleSound} aria-pressed={sound}
          aria-label={sound ? 'Turn music off' : 'Turn music on'} title={sound ? 'Music on' : 'Music off'}>
          {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <a className="cr-back" href="/"><ArrowLeft size={15} /> Back to Cyra</a>
      </header>

      <section className="cr-hero" style={{ '--hue': p.hue } as CSSProperties} aria-live="polite">
        <div className={`cr-hero-art${p.photo ? ' has-photo' : ''}`} key={p.name}>
          {p.photo ? <img src={`/credits/${p.photo}`} alt="" style={{ objectPosition: p.focus }} /> : <span className="cr-hero-initials">{initials(p.name)}</span>}
        </div>
        <div className="cr-hero-shade" />
        <div className="cr-hero-copy" key={`c-${p.name}`}>
          <p className="cr-badge"><span className="cr-badge-c">C</span> A Cyrix production</p>
          <h1>{p.name}</h1>
          <p className="cr-meta"><b>{p.section}</b><span>{p.role}</span><span>Cyra · 2026</span></p>
          <p className="cr-line">{p.line}</p>
          <div className="cr-actions">
            <button className="cr-btn cr-btn-play" onClick={() => setRolling(true)}><Play size={18} fill="currentColor" /> Roll credits</button>
            <button className="cr-btn cr-btn-alt" onClick={() => feature((hero + 1) % people.length)}>Next <ChevronRight size={18} /></button>
          </div>
        </div>
        <div className="cr-dots" role="tablist" aria-label="Featured">
          {people.map((q, i) => (
            <button key={q.name} role="tab" aria-selected={i === hero} aria-label={q.name}
              className={i === hero ? 'on' : undefined} onClick={() => feature(i)} />
          ))}
        </div>
      </section>

      <div className="cr-rows">
        {CREDITS.map((sec, si) => (
          <Row key={sec.title} title={sec.title} ranked={si === 0}>
            {sec.people.map((q, k) => {
              const i = ++n
              return <Card key={q.name} p={q} rank={si === 0 ? k + 1 : undefined} on={i === hero} onPick={() => feature(i)} />
            })}
          </Row>
        ))}
      </div>

      <footer className="cr-foot">
        <Word className="cr-foot-word" />
        <p>Made in India, for everyone who keeps hospital equipment running.</p>
      </footer>
      {rolling && <Roll onClose={() => setRolling(false)} />}
    </div>
  )
}

/** One section as a sideways row, with arrow buttons on a computer and finger scroll on a phone. */
function Row({ title, ranked, children }: { title: string; ranked: boolean; children: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null)
  const nudge = (dir: number) => track.current?.scrollBy({ left: dir * track.current.clientWidth * 0.8, behavior: still() ? 'auto' : 'smooth' })
  return (
    <section className={`cr-row${ranked ? ' ranked' : ''}`}>
      <h2>{title}</h2>
      <div className="cr-row-wrap">
        <button className="cr-arrow l" onClick={() => nudge(-1)} aria-label="Scroll left"><ChevronLeft size={26} /></button>
        <div className="cr-track" ref={track}>{children}</div>
        <button className="cr-arrow r" onClick={() => nudge(1)} aria-label="Scroll right"><ChevronRight size={26} /></button>
      </div>
    </section>
  )
}

function Card({ p, rank, on, onPick }: { p: Person; rank?: number; on: boolean; onPick: () => void }) {
  const [broken, setBroken] = useState(false)
  return (
    <button type="button" className={`cr-card${on ? ' on' : ''}${rank ? ' has-rank' : ''}`} style={{ '--hue': p.hue } as CSSProperties} onClick={onPick}>
      {rank && <span className="cr-rank" aria-hidden="true">{rank}</span>}
      <span className="cr-poster">
        {p.photo && !broken
          ? <img src={`/credits/${p.photo}`} alt="" style={{ objectPosition: p.focus }} onError={() => setBroken(true)} />
          : <span className="cr-initials">{initials(p.name)}</span>}
        <span className="cr-c" aria-hidden="true">C</span>
        <span className="cr-card-text">
          <span className="cr-card-name">{p.name}</span>
          <span className="cr-card-role">{p.role}</span>
        </span>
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
        <Word className="roll-word" />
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
