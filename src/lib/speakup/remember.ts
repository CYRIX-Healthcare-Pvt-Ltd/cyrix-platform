/**
 * "Remember this case on this device": opt-in, off by default, kept only in this browser. Nothing about it
 * reaches the server, which is why it is safe; it is also why it is wrong on a shared computer.
 */
const KEY = 'cyrix.speakup.cases'
export type Remembered = { caseNo: string; secret: string }

export function listRemembered(): Remembered[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter(x => x && typeof x.caseNo === 'string' && typeof x.secret === 'string') : []
  } catch {
    return []
  }
}

export function remember(c: Remembered): void {
  const rest = listRemembered().filter(x => x.caseNo !== c.caseNo)
  try { localStorage.setItem(KEY, JSON.stringify([...rest, c])) } catch { /* storage refused */ }
}

export function forget(caseNo: string): void {
  try { localStorage.setItem(KEY, JSON.stringify(listRemembered().filter(x => x.caseNo !== caseNo))) } catch { /* */ }
}
