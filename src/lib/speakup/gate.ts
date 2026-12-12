/** Speak Up is preview-only until the core group says yes: never on the live address. */
export function speakUpEnabled(): boolean {
  return typeof location !== 'undefined' && location.hostname !== 'app.cyrix.in'
}

