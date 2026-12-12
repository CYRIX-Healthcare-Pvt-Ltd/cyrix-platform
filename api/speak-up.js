/**
 * /api/speak-up — the only road between the Speak Up page and the database (KPI 0343).
 *
 * Why a function at all: a browser that called the database directly would leave its internet address in
 * Supabase's request logs. Through here, the database sees only Vercel.
 *
 * What it holds: the public anon key and SPEAKUP_RELAY_KEY, a secret the speakup_* database functions check, so
 * they answer nobody but this function. No service key: the portal holds none for the shared database.
 *
 * What it never does: log a body, a header, a token or an address; read the Authorization header of an
 * anonymous send; store who sent anything. For a named send it asks speakup_whoami() with the sender's own
 * token, seals "Verified sender: name (code)" to the ombudsperson's public key, stores that sealed stamp and
 * forgets the name. Every message arrives already sealed by the sender's browser; nothing here can read it.
 *
 * POST { action: 'key' | 'create' | 'read' | 'add', ... } — see _speakup.js for the shapes.
 */
import sodium from 'libsodium-wrappers-sumo'
import { validate, stampText } from './_speakup.js'

const URL_BASE = () => process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
const ANON = () => process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
const RELAY = () => process.env.SPEAKUP_RELAY_KEY || ''

function reply(res, status, body) {
  res.status(status)
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function rpc(name, args, bearer) {
  const r = await fetch(`${URL_BASE()}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: ANON(), Authorization: `Bearer ${bearer || ANON()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  })
  if (!r.ok) throw new Error(`rpc ${r.status}`)
  return r.json()
}

async function sealStamp(text, publicKeyB64) {
  await sodium.ready
  const v = sodium.base64_variants.ORIGINAL
  const sealed = sodium.crypto_box_seal(
    sodium.from_string(JSON.stringify({ v: 1, body: text })),
    sodium.from_base64(publicKeyB64, v),
  )
  return sodium.to_base64(sealed, v)
}

function notifyOmbudsperson() {
  // Fire and forget: the case is already stored; a missed email is not the sender's failure.
  const url = `${URL_BASE()}/functions/v1/speak-up-mail`
  fetch(url, { method: 'POST', headers: { 'x-relay-key': RELAY(), apikey: ANON() }, signal: AbortSignal.timeout(8_000) })
    .catch(() => {})
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'bad_request' })
  if (!URL_BASE() || !ANON() || !RELAY()) return reply(res, 503, { error: 'unavailable' })
  let body = req.body
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch { body = null }
  }
  const checked = validate(body)
  if (!checked.ok) return reply(res, 400, { error: 'bad_request' })
  const v = checked.value
  const p_relay = RELAY()
  try {
    if (v.action === 'key') {
      return reply(res, 200, { publicKey: await rpc('speakup_public_key', { p_relay }) })
    }
    if (v.action === 'create') {
      const publicKey = await rpc('speakup_public_key', { p_relay })
      if (!publicKey) return reply(res, 409, { error: 'not_ready' })
      let stamp = null
      if (v.kind === 'named') {
        const auth = req.headers?.authorization || ''
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
        if (!token) return reply(res, 401, { error: 'sign_in' })
        let who
        try { who = await rpc('speakup_whoami', {}, token) } catch { return reply(res, 401, { error: 'sign_in' }) }
        if (!who || !who.name || !who.ecode) return reply(res, 401, { error: 'sign_in' })
        stamp = await sealStamp(stampText(who.name, who.ecode), publicKey)
        who = null
      }
      const out = await rpc('speakup_create_case', {
        p_relay, p_case_no: v.caseNo, p_kind: v.kind, p_reporter_pk: v.reporterPk,
        p_access_hash: v.accessHash, p_sealed: v.sealed, p_sealed_copy: v.sealedCopy, p_stamp: stamp,
      })
      if (out === 'taken') return reply(res, 409, { error: 'taken' })
      if (out === 'not_ready') return reply(res, 409, { error: 'not_ready' })
      if (out !== 'ok') return reply(res, 503, { error: 'unavailable' })
      notifyOmbudsperson()
      return reply(res, 200, { ok: true })
    }
    if (v.action === 'read') {
      const out = await rpc('speakup_read_case', { p_relay, p_case_no: v.caseNo, p_access_hash: v.accessHash })
      if (!out) return reply(res, 404, { error: 'not_found' })
      return reply(res, 200, out)
    }
    if (v.action === 'add') {
      const ok = await rpc('speakup_add_message', {
        p_relay, p_case_no: v.caseNo, p_access_hash: v.accessHash, p_sealed: v.sealed, p_sealed_copy: v.sealedCopy,
      })
      if (!ok) return reply(res, 404, { error: 'not_found' })
      return reply(res, 200, { ok: true })
    }
  } catch {
    return reply(res, 503, { error: 'unavailable' })
  }
  return reply(res, 400, { error: 'bad_request' })
}
