/**
 * Festival themes on the portal (Christmas 18-26 Dec, New Year 31 Dec-2 Jan; Diwali and Onam are
 * design-only until HR confirms their dates). Calendar in festivals.ts, look in Festive.tsx.
 *
 * On app.cyrix.in the theme shows only to the test group below until FESTIVE_LIVE is true; previews
 * and `npm run dev` show it to everyone. Any design can be tried out of season with ?festival=<id>.
 */
const FESTIVE_LIVE = false

/** Test group on the live site: Adrian, Kevin. */
const FESTIVE_TESTERS = new Set(['E1791', 'E1427'])

export function festiveOn(ecode?: string | null): boolean {
  if (FESTIVE_LIVE) return true
  if (typeof location !== 'undefined' && location.hostname !== 'app.cyrix.in') return true
  return !!ecode && FESTIVE_TESTERS.has(ecode.trim().toUpperCase())
}
