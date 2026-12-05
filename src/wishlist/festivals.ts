/**
 * The festival calendar (plan doc, section 4).
 *
 * Christmas and New Year fall on the same dates every year. Diwali, Onam, Pongal and the rest move,
 * so they carry an explicit date list per year and stay design-only until somebody confirms the
 * dates with HR. Every design can be previewed on any day with ?festival=<id>.
 */
export type FestivalId = 'christmas' | 'newyear' | 'diwali' | 'onam'

export type Festival = {
  id: FestivalId
  name: string
  greeting: string
  /** Fixed yearly window as MM-DD, inclusive. A window that crosses 1 Jan is fine. */
  every?: { from: string; to: string }
  /** Moving festivals: exact YYYY-MM-DD windows, to be filled once HR confirms them. */
  dates?: { from: string; to: string }[]
  /** Shown only to staff in these states, once the city-to-state list exists. Empty = everyone. */
  states?: string[]
}

export const FESTIVALS: Festival[] = [
  { id: 'christmas', name: 'Christmas', greeting: 'Merry Christmas from all of us at Cyrix', every: { from: '12-18', to: '12-26' } },
  { id: 'newyear', name: 'New Year', greeting: 'Happy New Year! Here is to a great year ahead', every: { from: '12-31', to: '01-02' } },
  { id: 'diwali', name: 'Diwali', greeting: 'Wishing you and your family a bright Diwali', dates: [] },
  { id: 'onam', name: 'Onam', greeting: 'Onashamsakal! Happy Onam', dates: [], states: ['Kerala'] },
]

const md = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const ymd = (d: Date) => `${d.getFullYear()}-${md(d)}`

function inWindow(f: Festival, d: Date): boolean {
  if (f.every) {
    const t = md(d), { from, to } = f.every
    return from <= to ? t >= from && t <= to : t >= from || t <= to
  }
  return (f.dates ?? []).some(w => ymd(d) >= w.from && ymd(d) <= w.to)
}

/** Today's festival, or the one named in ?festival= for trying a design out of season. */
export function currentFestival(now = new Date()): Festival | null {
  try {
    const asked = new URLSearchParams(window.location.search).get('festival')
    if (asked) return FESTIVALS.find(f => f.id === asked) ?? null
  } catch { /* no URL: fall through to the calendar */ }
  return FESTIVALS.find(f => inWindow(f, now)) ?? null
}
