/**
 * Case numbers, case secrets and recovery codes for Speak Up.
 *
 * One alphabet for all three, without the characters people misread when copying by hand
 * (O and 0, I and 1, L). Everything typed is normalised before it is checked, so lower case,
 * spaces and dashes are all fine.
 */

export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** n characters drawn uniformly from ALPHABET (rejection sampling, so no character is favoured). */
export function randomChars(n: number): string {
  const limit = 256 - (256 % ALPHABET.length)
  let out = ''
  while (out.length < n) {
    const bytes = crypto.getRandomValues(new Uint8Array(n * 2))
    for (const b of bytes) {
      if (b < limit && out.length < n) out += ALPHABET[b % ALPHABET.length]
    }
  }
  return out
}

/** Upper case, with spaces and dashes removed. */
export function normalise(input: string): string {
  return (input ?? '').toUpperCase().replace(/[\s-]+/g, '')
}

const only = (s: string) => [...s].every(ch => ALPHABET.includes(ch))

export function newCaseNo(): string {
  const r = randomChars(8)
  return `SU-${r.slice(0, 4)}-${r.slice(4)}`
}

export function newSecret(): string {
  return randomChars(16)
}

/** SU-XXXX-XXXX, or null when what was typed cannot be a case number. */
export function formatCaseNo(raw: string): string | null {
  const s = normalise(raw)
  if (!s.startsWith('SU')) return null
  const body = s.slice(2)
  if (body.length !== 8 || !only(body)) return null
  return `SU-${body.slice(0, 4)}-${body.slice(4)}`
}

/** The 16-character secret, or null when what was typed cannot be one. */
export function formatSecret(raw: string): string | null {
  const s = normalise(raw)
  return s.length === 16 && only(s) ? s : null
}

/** 24 characters shown in groups of four, for printing. */
export function newRecoveryCode(): string {
  return randomChars(24).match(/.{4}/g)!.join('-')
}
