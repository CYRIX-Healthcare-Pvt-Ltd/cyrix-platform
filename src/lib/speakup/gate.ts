/**
 * Speak Up switches.
 *
 * The pages (/speak-up and /ombuds) are live everywhere. The header icon that leads staff to /speak-up is shown on
 * app.cyrix.in only to the test group below until Speak Up is announced (Adrian, 12 Dec 2026); previews show it to
 * everyone. To go public, set SPEAK_UP_ICON_LIVE to true.
 */
const SPEAK_UP_ICON_LIVE = false

/** Test group on the live site: Adrian, Kevin, Saranya, Sreemon, Namitha. */
const SPEAK_UP_TESTERS = new Set(['E1791', 'E1427', 'E1337', 'E2266', 'E1542'])

export function speakUpEnabled(): boolean {
  return true
}

export function speakUpIconVisible(ecode?: string | null): boolean {
  if (SPEAK_UP_ICON_LIVE) return true
  if (typeof location !== 'undefined' && location.hostname !== 'app.cyrix.in') return true
  return !!ecode && SPEAK_UP_TESTERS.has(ecode.trim().toUpperCase())
}
