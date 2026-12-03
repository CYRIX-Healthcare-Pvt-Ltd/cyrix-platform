import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { session } from '../lib/storage'
import type { Festival } from './festivals'
import './wishlist.css'

/**
 * The festive layer over the portal (plan doc, section 4): an accent on the page, a string of
 * lights under the bar, a greeting line, and a short burst (snow, sparks, petals, confetti) once a
 * browser session. It sits on top of light and dark and changes neither.
 */
export function useFestiveRoot(f: Festival | null) {
  useEffect(() => {
    const root = document.documentElement
    if (f) root.dataset.festival = f.id
    else delete root.dataset.festival
    return () => { delete root.dataset.festival }
  }, [f])
}

export function FestiveLights() {
  return <div className="fest-lights" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
}

export function FestiveGreeting({ f }: { f: Festival }) {
  return (
    <p className="fest-greet">
      {f.id === 'onam' && <Pookalam />}
      {f.greeting}
    </p>
  )
}

/** Once per browser session, about 6 s, then it removes itself. Nothing at all under reduce motion. */
export function FestiveBurst({ f }: { f: Festival }) {
  const key = `cyrix.festive.${f.id}`
  const [show, setShow] = useState(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    if (new URLSearchParams(window.location.search).has('festival')) return true
    try { return session.getItem(key) !== '1' } catch { return false }
  })
  useEffect(() => {
    if (!show) return
    try { session.setItem(key, '1') } catch { /* plays again next time */ }
    const t = window.setTimeout(() => setShow(false), 7000)
    return () => window.clearTimeout(t)
  }, [show, key])
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({
    x: (i * 37) % 100, d: (i * 53) % 1800, s: 0.6 + ((i * 29) % 70) / 100, r: (i * 71) % 360,
  })), [])
  if (!show) return null
  return (
    <div className={`fest-burst fest-${f.id}`} aria-hidden="true">
      {bits.map((b, i) => <i key={i} style={{ '--x': `${b.x}%`, '--d': `${b.d}ms`, '--s': b.s, '--r': `${b.r}deg` } as CSSProperties} />)}
    </div>
  )
}

/** A small pookalam: rings of petals in marigold, orange and red. */
function Pookalam() {
  const ring = (n: number, r: number, size: number, fill: string) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2
      return <ellipse key={`${r}-${i}`} cx={20 + Math.cos(a) * r} cy={20 + Math.sin(a) * r} rx={size} ry={size * 0.55}
        transform={`rotate(${(a * 180) / Math.PI} ${20 + Math.cos(a) * r} ${20 + Math.sin(a) * r})`} fill={fill} />
    })
  return (
    <svg className="fest-pookalam" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="19" fill="#2f7d32" />
      {ring(16, 15, 3.4, '#f4b400')}
      {ring(12, 10, 3, '#ef6c00')}
      {ring(8, 5.5, 2.6, '#d32f2f')}
      <circle cx="20" cy="20" r="2.6" fill="#fff8e1" />
    </svg>
  )
}
