/**
 * Pure helpers for /api/speak-up: request checks and the named-sender stamp. No I/O here, so the tests can
 * exercise every rule without a database.
 */

export const CASE_NO_RE = /^SU-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/
const HASH_RE = /^[0-9a-f]{64}$/
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/
// 20,000 characters of text can be up to 80,000 bytes of UTF-8 (Malayalam is 3 bytes a character), plus the
// sealed-box overhead, as base64.
export const MAX_SEALED = 110_000

const b64 = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && B64_RE.test(v)

/** { ok: true, value } with only the fields the action needs, or { ok: false }. */
export function validate(body) {
  if (!body || typeof body !== 'object') return { ok: false }
  const { action } = body
  if (action === 'key') return { ok: true, value: { action } }
  const caseOk = typeof body.caseNo === 'string' && CASE_NO_RE.test(body.caseNo)
  const hashOk = typeof body.accessHash === 'string' && HASH_RE.test(body.accessHash)
  if (action === 'create') {
    if (!caseOk || !hashOk) return { ok: false }
    if (body.kind !== 'named' && body.kind !== 'anonymous') return { ok: false }
    if (!b64(body.reporterPk, 64) || !b64(body.sealed, MAX_SEALED) || !b64(body.sealedCopy, MAX_SEALED)) return { ok: false }
    const { caseNo, kind, reporterPk, accessHash, sealed, sealedCopy } = body
    return { ok: true, value: { action, caseNo, kind, reporterPk, accessHash, sealed, sealedCopy } }
  }
  if (action === 'read') {
    if (!caseOk || !hashOk) return { ok: false }
    return { ok: true, value: { action, caseNo: body.caseNo, accessHash: body.accessHash } }
  }
  if (action === 'add') {
    if (!caseOk || !hashOk || !b64(body.sealed, MAX_SEALED) || !b64(body.sealedCopy, MAX_SEALED)) return { ok: false }
    const { caseNo, accessHash, sealed, sealedCopy } = body
    return { ok: true, value: { action, caseNo, accessHash, sealed, sealedCopy } }
  }
  return { ok: false }
}

export function stampText(name, ecode) {
  return `Verified sender: ${name} (${ecode})`
}
