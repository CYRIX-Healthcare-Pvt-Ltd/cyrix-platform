import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import sodium from 'libsodium-wrappers-sumo'
import { validate, stampText } from '../api/_speakup.js'
import handler from '../api/speak-up.js'

const HASH = 'a'.repeat(64)
const good = { action: 'create', caseNo: 'SU-7K4Q-92XM', kind: 'anonymous', reporterPk: 'QUJD', accessHash: HASH, sealed: 'QUJD', sealedCopy: 'QUJD' }

test('validate accepts a good create and keeps only its fields', () => {
  const r = validate({ ...good, extra: 'x' })
  assert.equal(r.ok, true)
  assert.deepEqual(Object.keys(r.value).sort(), ['accessHash', 'action', 'caseNo', 'kind', 'reporterPk', 'sealed', 'sealedCopy'])
})

test('validate rejects bad case numbers, oversize sealed, unknown action and kind', () => {
  assert.equal(validate({ ...good, caseNo: 'SU-7K4Q-92X0' }).ok, false)
  assert.equal(validate({ ...good, caseNo: 'su-7k4q-92xm' }).ok, false)
  assert.equal(validate({ ...good, sealed: 'A'.repeat(110_004) }).ok, false)
  assert.equal(validate({ ...good, action: 'delete' }).ok, false)
  assert.equal(validate({ ...good, kind: 'secret' }).ok, false)
  assert.equal(validate({ ...good, accessHash: 'xyz' }).ok, false)
  assert.equal(validate(null).ok, false)
})

test('stamp text', () => {
  assert.equal(stampText('Asha K', 'E1234'), 'Verified sender: Asha K (E1234)')
})

// --- handler, with fetch stubbed --------------------------------------------------------------

let calls
let pk
beforeEach(async () => {
  await sodium.ready
  pk = sodium.to_base64(sodium.crypto_box_keypair().publicKey, sodium.base64_variants.ORIGINAL)
  process.env.SUPABASE_URL = 'https://db.example'
  process.env.SUPABASE_ANON_KEY = 'anon-key'
  process.env.SPEAKUP_RELAY_KEY = 'relay-key'
  calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers, body: init.body ? JSON.parse(init.body) : null })
    const name = String(url).split('/').pop()
    const answers = { speakup_public_key: pk, speakup_create_case: 'ok', speakup_whoami: { name: 'Asha K', ecode: 'E1234' } }
    return new Response(JSON.stringify(answers[name] ?? null), { status: 200 })
  }
})

function fakeRes() {
  const res = { statusCode: 0, headers: {}, body: '' }
  res.status = c => { res.statusCode = c; return res }
  res.setHeader = (k, v) => { res.headers[k] = v }
  res.end = b => { res.body = b }
  return res
}

test('anonymous create never reads the caller token and never asks whoami', async () => {
  const res = fakeRes()
  await handler({ method: 'POST', headers: { authorization: 'Bearer user-token' }, body: good }, res)
  assert.equal(res.statusCode, 200)
  const rpcCalls = calls.filter(c => c.url.includes('/rpc/'))
  assert.ok(rpcCalls.every(c => c.headers.Authorization === 'Bearer anon-key'))
  assert.ok(!calls.some(c => c.url.endsWith('speakup_whoami')))
  assert.ok(!JSON.stringify(calls).includes('user-token'))
  const create = calls.find(c => c.url.endsWith('speakup_create_case'))
  assert.equal(create.body.p_stamp, null)
  assert.equal(res.headers['Cache-Control'], 'no-store')
})

test('named create asks whoami with the caller token and stores a sealed stamp, not the name', async () => {
  const res = fakeRes()
  await handler({ method: 'POST', headers: { authorization: 'Bearer user-token' }, body: { ...good, kind: 'named' } }, res)
  assert.equal(res.statusCode, 200)
  const who = calls.find(c => c.url.endsWith('speakup_whoami'))
  assert.equal(who.headers.Authorization, 'Bearer user-token')
  const create = calls.find(c => c.url.endsWith('speakup_create_case'))
  assert.ok(create.body.p_stamp)
  assert.ok(!JSON.stringify(create.body).includes('Asha'))
  assert.ok(!JSON.stringify(create.body).includes('E1234'))
})

test('named create without a token is refused', async () => {
  const res = fakeRes()
  await handler({ method: 'POST', headers: {}, body: { ...good, kind: 'named' } }, res)
  assert.equal(res.statusCode, 401)
})

test('create before the ombudsperson has keys answers not_ready and stores nothing', async () => {
  pk = null
  const res = fakeRes()
  await handler({ method: 'POST', headers: {}, body: good }, res)
  assert.equal(res.statusCode, 409)
  assert.deepEqual(JSON.parse(res.body), { error: 'not_ready' })
  assert.ok(!calls.some(c => c.url.endsWith('speakup_create_case')))
})
