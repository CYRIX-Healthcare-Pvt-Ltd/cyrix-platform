import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALPHABET, newCaseNo, newSecret, normalise, formatCaseNo, formatSecret } from '../src/lib/speakup/creds.ts'
import { deriveCaseKeys, seal, open, createOmbudsKeys, unlockOmbudsKey } from '../src/lib/speakup/crypto.ts'

const CASE = 'SU-7K4Q-92XM'
const SECRET = 'ABCDEFGHJKMNPQRS'

test('case keys are deterministic and change with one character', async () => {
  const a = await deriveCaseKeys(CASE, SECRET)
  const b = await deriveCaseKeys(CASE, SECRET)
  const c = await deriveCaseKeys(CASE, 'ABCDEFGHJKMNPQRT')
  assert.equal(a.publicKey, b.publicKey)
  assert.equal(a.accessHash, b.accessHash)
  assert.match(a.accessHash, /^[0-9a-f]{64}$/)
  assert.notEqual(a.publicKey, c.publicKey)
  assert.notEqual(a.accessHash, c.accessHash)
})

test('seal and open round-trip Malayalam, Hindi and emoji exactly', async () => {
  const k = await deriveCaseKeys(CASE, SECRET)
  const text = 'ആശങ്ക 😟 चिंता'
  const sealed = await seal(text, k.publicKey)
  assert.equal(await open(sealed, k.publicKey, k.privateKey), text)
})

test('open with the wrong key throws', async () => {
  const k = await deriveCaseKeys(CASE, SECRET)
  const other = await deriveCaseKeys(CASE, 'ABCDEFGHJKMNPQRT')
  const sealed = await seal('hello', k.publicKey)
  await assert.rejects(() => open(sealed, other.publicKey, other.privateKey))
})

test('ombuds key unlocks with passphrase and with recovery code', async () => {
  const keys = await createOmbudsKeys('correct horse battery')
  assert.match(keys.recoveryCode, /^([A-HJ-NP-Z2-9]{4}-){5}[A-HJ-NP-Z2-9]{4}$/)
  const sealed = await seal('to the ombudsperson', keys.publicKey)
  const viaPass = await unlockOmbudsKey(keys.wrappedPass, keys.saltPass, 'correct horse battery')
  assert.equal(await open(sealed, keys.publicKey, viaPass), 'to the ombudsperson')
  const viaRecovery = await unlockOmbudsKey(keys.wrappedRecovery, keys.saltRecovery, keys.recoveryCode, 'recovery')
  assert.equal(await open(sealed, keys.publicKey, viaRecovery), 'to the ombudsperson')
  // Recovery code typed in lower case and without dashes still works.
  const typed = keys.recoveryCode.toLowerCase().replace(/-/g, ' ')
  const viaTyped = await unlockOmbudsKey(keys.wrappedRecovery, keys.saltRecovery, typed, 'recovery')
  assert.equal(await open(sealed, keys.publicKey, viaTyped), 'to the ombudsperson')
})

test('wrong passphrase throws mismatch', async () => {
  const keys = await createOmbudsKeys('correct horse battery')
  await assert.rejects(() => unlockOmbudsKey(keys.wrappedPass, keys.saltPass, 'wrong horse'), /mismatch/)
  // A passphrase is exact: the upper-cased, space-free spelling must not open it.
  await assert.rejects(() => unlockOmbudsKey(keys.wrappedPass, keys.saltPass, 'CORRECTHORSEBATTERY'), /mismatch/)
})

test('normalise and format case numbers', () => {
  assert.equal(normalise(' su-7k4q 92xm '), 'SU7K4Q92XM')
  assert.equal(formatCaseNo(' su-7k4q 92xm '), 'SU-7K4Q-92XM')
  assert.equal(formatCaseNo('SU-7K4Q-92X'), null)
  assert.equal(formatCaseNo('SU-7K4Q-92X0'), null)
})

test('format secret: alphabet, length, typed loosely', () => {
  assert.equal(formatSecret('abcd efgh-jkmn pqrs'), SECRET)
  for (const bad of ['ABCDEFGHJKMNPQRO', 'ABCDEFGHJKMNPQR0', 'ABCDEFGHJKMNPQRI', 'ABCDEFGHJKMNPQR1', 'ABCDEFGHJKMNPQR']) {
    assert.equal(formatSecret(bad), null, bad)
  }
})

test('new case numbers and secrets use only the alphabet', () => {
  for (let i = 0; i < 50; i++) {
    const s = newSecret()
    assert.equal(s.length, 16)
    for (const ch of s) assert.ok(ALPHABET.includes(ch))
    assert.ok(formatCaseNo(newCaseNo()))
  }
})
