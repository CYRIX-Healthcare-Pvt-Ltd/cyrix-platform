/**
 * The wishlist features (Credits page, festival themes; the user, 2-3 Dec) are built but NOT live.
 *
 * Two locks, both must open:
 *   1. The build: never on app.cyrix.in unless VITE_WISHLIST=on is set for that deployment. A Vercel
 *      preview link or a laptop running `npm run dev` counts as "not live", so the preview works with
 *      no setup, and merging this by accident still shows nobody anything.
 *   2. The person: only E1791 (Adrian) and E1427 (Kevin) while it is being tried out.
 */
const TESTERS = new Set(['E1791', 'E1427'])
const LIVE_HOST = 'app.cyrix.in'

export const wishlistBuild =
  import.meta.env.VITE_WISHLIST === 'on' ||
  (typeof window !== 'undefined' && window.location.hostname !== LIVE_HOST)

let who = ''
/** Called by the portal once it knows who is signed in. */
export function setWishlistUser(ecode: string) { who = ecode.trim().toUpperCase() }

export function wishlistOn(ecode: string = who): boolean {
  return wishlistBuild && TESTERS.has(ecode.trim().toUpperCase())
}
