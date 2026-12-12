/**
 * Speak Up switches.
 *
 * The pages (/speak-up and /ombuds) are live everywhere. The header icon that leads staff to /speak-up stays
 * hidden on app.cyrix.in until Speak Up is tested and announced (Adrian, 12 Dec 2026); previews still show it.
 * To go public, set SPEAK_UP_ICON_LIVE to true.
 */
const SPEAK_UP_ICON_LIVE = false

export function speakUpEnabled(): boolean {
  return true
}

export function speakUpIconVisible(): boolean {
  return SPEAK_UP_ICON_LIVE || (typeof location !== 'undefined' && location.hostname !== 'app.cyrix.in')
}
