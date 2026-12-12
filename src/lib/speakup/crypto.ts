/**
 * Speak Up's locks. Everything here runs in the browser (and in Node for tests); nothing in it
 * ever sends a key anywhere.
 *
 * - A message to the ombudsperson is a sealed box to their public key: only their private key opens it.
 * - Each case has its own key pair, derived from the case number and the secret the sender was shown.
 *   Replies are sealed to that public key, so only somebody holding the secret can read them.
 *   The same derivation yields an access hash, which is how the server knows who may fetch the case.
 * - The ombudsperson's private key is stored on the server only wrapped: once under their passphrase,
 *   once under a printed recovery code. Without one of the two it cannot be unwrapped by anyone.
 *
 * Pinned to libsodium-wrappers-sumo 0.7.13: 0.7.14+ ship a broken ESM build.
 */
import sodiumModule from 'libsodium-wrappers-sumo'
import { newRecoveryCode, normalise } from './creds.ts'

const ready = async () => {
  await sodiumModule.ready
  return sodiumModule
}

const B64 = () => sodiumModule.base64_variants.ORIGINAL
const toB64 = (u: Uint8Array) => sodiumModule.to_base64(u, B64())
const fromB64 = (s: string) => sodiumModule.from_base64(s, B64())

export interface CaseKeys {
  publicKey: string
  privateKey: Uint8Array
  accessHash: string
}

export async function deriveCaseKeys(caseNo: string, secret: string): Promise<CaseKeys> {
  const s = await ready()
  const salt = s.crypto_generichash(s.crypto_pwhash_SALTBYTES, s.from_string(normalise(caseNo)))
  const bytes = s.crypto_pwhash(
    64,
    s.from_string(normalise(secret)),
    salt,
    s.crypto_pwhash_OPSLIMIT_MODERATE,
    s.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    s.crypto_pwhash_ALG_ARGON2ID13,
  )
  const pair = s.crypto_box_seed_keypair(bytes.slice(0, 32))
  const accessHash = s.to_hex(s.crypto_generichash(32, bytes.slice(32)))
  return { publicKey: toB64(pair.publicKey), privateKey: pair.privateKey, accessHash }
}

export async function seal(text: string, publicKeyB64: string): Promise<string> {
  const s = await ready()
  return toB64(s.crypto_box_seal(s.from_string(JSON.stringify({ v: 1, body: text })), fromB64(publicKeyB64)))
}

export async function open(sealedB64: string, publicKeyB64: string, privateKey: Uint8Array): Promise<string> {
  const s = await ready()
  const plain = s.crypto_box_seal_open(fromB64(sealedB64), fromB64(publicKeyB64), privateKey)
  const parsed = JSON.parse(s.to_string(plain)) as { v: number; body: string }
  if (parsed.v !== 1 || typeof parsed.body !== 'string') throw new Error('unreadable')
  return parsed.body
}

async function wrap(privateKey: Uint8Array, secret: string): Promise<{ wrapped: string; salt: string }> {
  const s = await ready()
  const salt = s.randombytes_buf(s.crypto_pwhash_SALTBYTES)
  const key = s.crypto_pwhash(
    s.crypto_secretbox_KEYBYTES,
    s.from_string(secret),
    salt,
    s.crypto_pwhash_OPSLIMIT_MODERATE,
    s.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    s.crypto_pwhash_ALG_ARGON2ID13,
  )
  const nonce = s.randombytes_buf(s.crypto_secretbox_NONCEBYTES)
  const box = s.crypto_secretbox_easy(privateKey, nonce, key)
  const joined = new Uint8Array(nonce.length + box.length)
  joined.set(nonce)
  joined.set(box, nonce.length)
  return { wrapped: toB64(joined), salt: toB64(salt) }
}

export interface OmbudsKeys {
  publicKey: string
  privateKey: Uint8Array
  wrappedPass: string
  saltPass: string
  wrappedRecovery: string
  saltRecovery: string
  recoveryCode: string
}

/** The passphrase is used exactly as typed; the recovery code is normalised (see unlockOmbudsKey). */
export async function createOmbudsKeys(passphrase: string): Promise<OmbudsKeys> {
  const s = await ready()
  const pair = s.crypto_box_keypair()
  const recoveryCode = newRecoveryCode()
  const p = await wrap(pair.privateKey, passphrase)
  const r = await wrap(pair.privateKey, normalise(recoveryCode))
  return {
    publicKey: toB64(pair.publicKey),
    privateKey: pair.privateKey,
    wrappedPass: p.wrapped,
    saltPass: p.salt,
    wrappedRecovery: r.wrapped,
    saltRecovery: r.salt,
    recoveryCode,
  }
}

/**
 * A passphrase is used exactly as typed; a recovery code is normalised first, so lower case,
 * spaces and dashes are fine. Throws Error('mismatch') when it does not open.
 */
export async function unlockOmbudsKey(
  wrapped: string,
  salt: string,
  secret: string,
  kind: 'passphrase' | 'recovery' = 'passphrase',
): Promise<Uint8Array> {
  const s = await ready()
  const joined = fromB64(wrapped)
  const nonce = joined.slice(0, s.crypto_secretbox_NONCEBYTES)
  const box = joined.slice(s.crypto_secretbox_NONCEBYTES)
  const key = s.crypto_pwhash(
    s.crypto_secretbox_KEYBYTES,
    s.from_string(kind === 'recovery' ? normalise(secret) : secret),
    fromB64(salt),
    s.crypto_pwhash_OPSLIMIT_MODERATE,
    s.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    s.crypto_pwhash_ALG_ARGON2ID13,
  )
  try {
    return s.crypto_secretbox_open_easy(box, nonce, key)
  } catch {
    throw new Error('mismatch')
  }
}
