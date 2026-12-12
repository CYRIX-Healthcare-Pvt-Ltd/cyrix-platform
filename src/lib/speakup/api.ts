/**
 * The Speak Up page's only calls, all to /api/speak-up. A named send is the one case that carries the
 * person's sign-in token; everything else carries none, so the server cannot tie it to anyone.
 */
export type Msg = { seq: number; author: 'reporter' | 'ombuds'; sealed: string; sealed_copy?: string | null; sent_on: string }
export type CaseView = { status: 'new' | 'open' | 'waiting' | 'closed'; received_on: string; messages: Msg[] }
export type ApiError = 'not_ready' | 'taken' | 'not_found' | 'sign_in' | 'bad_request' | 'unavailable'

export class SpeakUpError extends Error {
  constructor(readonly code: ApiError) { super(code) }
}

async function call<T>(body: object, token?: string): Promise<T> {
  let r: Response
  try {
    r = await fetch('/api/speak-up', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      // same-origin, not omit: Vercel's preview protection rides on a cookie, and without it every call
      // is refused before it reaches the function. The portal keeps its session in localStorage, not
      // cookies, so nothing that names the person travels with an anonymous send either way.
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch {
    throw new SpeakUpError('unavailable')
  }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new SpeakUpError((data?.error as ApiError) ?? 'unavailable')
  return data as T
}

export async function getKey(): Promise<string | null> {
  return (await call<{ publicKey: string | null }>({ action: 'key' })).publicKey
}

export interface CreateInput {
  caseNo: string
  kind: 'named' | 'anonymous'
  reporterPk: string
  accessHash: string
  sealed: string
  sealedCopy: string
}

/** token is passed only for a named send. */
export async function createCase(input: CreateInput, token?: string): Promise<void> {
  await call({ action: 'create', ...input }, input.kind === 'named' ? token : undefined)
}

export async function readCase(caseNo: string, accessHash: string): Promise<CaseView> {
  return call<CaseView>({ action: 'read', caseNo, accessHash })
}

export async function addMessage(caseNo: string, accessHash: string, sealed: string, sealedCopy: string): Promise<void> {
  await call({ action: 'add', caseNo, accessHash, sealed, sealedCopy })
}
