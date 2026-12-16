/*
  Greeting cards for birthdays, work anniversaries and new joiners (the user, 16 Dec: replace the hand-made Canva
  posts that go to WhatsApp). Drawn here on a canvas, 1080 x 1080, so there is nothing to upload or store: the card is
  made on the phone and handed to the share sheet (WhatsApp is one tap from there) or downloaded on a computer.

  Four designs. Each person gets one by default that changes day to day (so a busy birthday day does not post the
  same card five times), and the arrows pick another.
*/

export type CardKind = 'birthday' | 'anniversary' | 'joiner'
export interface CardPerson { full_name: string; designation: string | null; avatar: string | null }

export const CARD_STYLES = ['Cyra red', 'Gold night', 'Bunting', 'Balloons'] as const
const S = 1080
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

/** The design a person gets today: stable for the day, different between people and days. */
export function defaultStyle(id: string, day = new Date().toISOString().slice(0, 10)) {
  let h = 0
  for (const c of id + day) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h % CARD_STYLES.length
}

const clean = (n: string) => n.replace(/\s*-\s*test$/i, '').trim()
const initials = (n: string) => clean(n).split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('')
const titleCase = (n: string) => clean(n).toLowerCase().replace(/\b\w/g, c => c.toUpperCase())

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => res(im)
    im.onerror = () => res(null)
    im.src = src
  })
}

/** A seeded random, so a design looks the same every time it is drawn. */
function rng(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
}

function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, max: number, width: number) {
  let size = max
  do { ctx.font = `${weight} ${size}px ${FONT}`; size -= 2 } while (ctx.measureText(text).width > width && size > 20)
  return size + 2
}

function lines(kind: CardKind, years: number) {
  if (kind === 'anniversary') return { kicker: 'WORK ANNIVERSARY', title: `${years} ${years === 1 ? 'Year' : 'Years'} with us` }
  if (kind === 'joiner') return { kicker: 'NEW AT CYRIX', title: 'Welcome aboard' }
  return { kicker: 'WISHING YOU A', title: 'Happy Birthday' }
}

type Theme = { bg: (c: CanvasRenderingContext2D) => void; ink: string; title: string; kicker: string; ring: string; sub: string; dot: string }

const THEMES: Theme[] = [
  { // Cyra red: the brand red, confetti
    bg: c => {
      const g = c.createLinearGradient(0, 0, S, S); g.addColorStop(0, '#d61a35'); g.addColorStop(1, '#6e0717')
      c.fillStyle = g; c.fillRect(0, 0, S, S)
      const r = rng(7); const cols = ['#ffd76a', '#ffffff', '#f7c1c1', '#ef9f27']
      for (let i = 0; i < 70; i++) {
        c.save(); c.translate(r() * S, r() * S); c.rotate(r() * Math.PI); c.globalAlpha = 0.35 + r() * 0.5
        c.fillStyle = cols[i % cols.length]!; c.fillRect(-7, -3, 14 + r() * 10, 6); c.restore()
      }
    },
    ink: '#ffffff', title: '#ffffff', kicker: '#ffd76a', ring: '#ffffff', sub: 'rgba(255,255,255,0.82)', dot: '#ffd76a',
  },
  { // Gold night: black with gold rings
    bg: c => {
      const g = c.createRadialGradient(S / 2, 380, 60, S / 2, 420, 760); g.addColorStop(0, '#2a2418'); g.addColorStop(1, '#09090b')
      c.fillStyle = g; c.fillRect(0, 0, S, S)
      c.strokeStyle = 'rgba(232,194,106,0.25)'
      for (let i = 0; i < 6; i++) { c.lineWidth = 2; c.beginPath(); c.arc(S / 2, 400, 250 + i * 46, 0, Math.PI * 2); c.stroke() }
      const r = rng(11)
      for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(255,215,120,${0.2 + r() * 0.6})`; c.beginPath(); c.arc(r() * S, r() * S, 1 + r() * 2.6, 0, Math.PI * 2); c.fill() }
    },
    ink: '#ffffff', title: '#f1d48a', kicker: '#e8c26a', ring: '#e8c26a', sub: 'rgba(255,255,255,0.7)', dot: '#ed1c24',
  },
  { // Bunting: light, flags along the top
    bg: c => {
      c.fillStyle = '#fff7f4'; c.fillRect(0, 0, S, S)
      const cols = ['#c8102e', '#ef9f27', '#e24b4a', '#ffd76a', '#8f1424']
      for (const [y0, sag, off] of [[40, 70, 0], [0, 60, 1]] as const) {
        c.strokeStyle = '#8f1424'; c.lineWidth = 3; c.beginPath(); c.moveTo(-10, y0); c.quadraticCurveTo(S / 2, y0 + sag * 2, S + 10, y0); c.stroke()
        for (let i = 0; i < 12; i++) {
          const t = (i + 0.5 + off * 0.5) / 12; const x = t * S; const y = y0 + 2 * sag * 2 * t * (1 - t) * 0.5 * 2
          c.fillStyle = cols[(i + off) % cols.length]!; c.beginPath(); c.moveTo(x - 30, y); c.lineTo(x + 30, y); c.lineTo(x, y + 62); c.closePath(); c.fill()
        }
      }
    },
    ink: '#1d1d1f', title: '#c8102e', kicker: '#8f1424', ring: '#c8102e', sub: '#5b5b60', dot: '#ed1c24',
  },
  { // Balloons: soft pink, balloons at the sides
    bg: c => {
      const g = c.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#fff0f1'); g.addColorStop(1, '#fbd3d8')
      c.fillStyle = g; c.fillRect(0, 0, S, S)
      const balloons: [number, number, string][] = [[110, 300, '#c8102e'], [200, 180, '#ef9f27'], [90, 560, '#e24b4a'], [970, 260, '#e24b4a'], [880, 140, '#c8102e'], [990, 520, '#ffd76a']]
      for (const [x, y, col] of balloons) {
        c.strokeStyle = 'rgba(80,20,30,0.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y + 70); c.quadraticCurveTo(x + 20, y + 160, x - 10, y + 260); c.stroke()
        c.fillStyle = col; c.beginPath(); c.ellipse(x, y, 54, 66, 0, 0, Math.PI * 2); c.fill()
        c.fillStyle = 'rgba(255,255,255,0.45)'; c.beginPath(); c.ellipse(x - 18, y - 24, 12, 20, -0.5, 0, Math.PI * 2); c.fill()
      }
    },
    ink: '#3a0d15', title: '#8f1424', kicker: '#c8102e', ring: '#ffffff', sub: '#6b3a42', dot: '#ed1c24',
  },
]

export async function drawCard(p: CardPerson, kind: CardKind, years: number, style: number): Promise<HTMLCanvasElement> {
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S
  const c = cv.getContext('2d')!
  const t = THEMES[style % THEMES.length]!
  t.bg(c)

  // Photo, or initials on the brand red.
  const cx = S / 2, cy = 400, r = 190
  c.save(); c.shadowColor = 'rgba(0,0,0,0.28)'; c.shadowBlur = 40; c.shadowOffsetY = 12
  c.fillStyle = t.ring; c.beginPath(); c.arc(cx, cy, r + 14, 0, Math.PI * 2); c.fill(); c.restore()
  const im = p.avatar ? await loadImage(p.avatar) : null
  c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip()
  if (im) {
    const k = Math.max((2 * r) / im.width, (2 * r) / im.height)
    const w = im.width * k, h = im.height * k
    c.drawImage(im, cx - w / 2, cy - h / 2.4, w, h) // a little above centre: faces sit high in a portrait
  } else {
    c.fillStyle = '#c8102e'; c.fillRect(cx - r, cy - r, 2 * r, 2 * r)
    c.fillStyle = '#ffffff'; c.font = `800 150px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.fillText(initials(p.full_name), cx, cy + 6)
  }
  c.restore()

  const { kicker, title } = lines(kind, years)
  c.textAlign = 'center'; c.textBaseline = 'alphabetic'
  c.fillStyle = t.kicker; c.font = `800 30px ${FONT}`
  ;(c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '8px'
  c.fillText(kicker, cx, 680)
  ;(c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '0px'
  fit(c, title, 800, 96, 940); c.fillStyle = t.title; c.fillText(title, cx, 775)
  const name = titleCase(p.full_name)
  fit(c, name, 700, 62, 900); c.fillStyle = t.ink; c.fillText(name, cx, 858)
  if (p.designation) { fit(c, p.designation, 500, 32, 860); c.fillStyle = t.sub; c.fillText(p.designation, cx, 908) }

  // Signature: Cyra by Cyrix, with the red dot.
  c.font = `800 40px ${FONT}`; const w1 = c.measureText('CYRA').width
  c.font = `500 26px ${FONT}`; const w2 = c.measureText('  ·  Cyrix Healthcare').width
  const x0 = cx - (w1 + 16 + w2) / 2
  c.textAlign = 'left'; c.fillStyle = t.ink; c.font = `800 40px ${FONT}`; c.fillText('CYRA', x0, 1010)
  c.fillStyle = t.dot; c.beginPath(); c.arc(x0 + w1 + 8, 1004, 7, 0, Math.PI * 2); c.fill()
  c.fillStyle = t.sub; c.font = `500 26px ${FONT}`; c.fillText('  ·  Cyrix Healthcare', x0 + w1 + 16, 1008)
  return cv
}

export function cardFileName(p: CardPerson, kind: CardKind) {
  const who = clean(p.full_name).split(/\s+/)[0]!.toLowerCase().replace(/[^a-z0-9]/g, '')
  return `${kind === 'birthday' ? 'happy-birthday' : kind === 'anniversary' ? 'work-anniversary' : 'welcome'}-${who || 'card'}.png`
}

export function cardText(p: CardPerson, kind: CardKind, years: number) {
  const n = titleCase(p.full_name)
  if (kind === 'anniversary') return `Congratulations ${n} on ${years} ${years === 1 ? 'year' : 'years'} at Cyrix!`
  if (kind === 'joiner') return `Welcome to Cyrix, ${n}!`
  return `Happy birthday, ${n}!`
}

/** Phone: the share sheet with the picture (WhatsApp is there). Computer, or a browser without file sharing: download. */
export async function shareCard(cv: HTMLCanvasElement, file: string, text: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await new Promise<Blob | null>(res => cv.toBlob(res, 'image/png'))
  if (!blob) throw new Error('Could not make the picture')
  const f = new File([blob], file, { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  const phone = window.matchMedia('(pointer: coarse)').matches
  if (phone && nav.canShare?.({ files: [f] })) {
    try { await nav.share({ files: [f], text }); return 'shared' } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file
  document.body.appendChild(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  return 'downloaded'
}
