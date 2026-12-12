/**
 * /speak-up — raise a concern with the ombudsperson, named or anonymous (KPI 0343).
 *
 * Everything is sealed here, in the browser, before it leaves: a message to the ombudsperson's public key,
 * and a copy to this case's own key so the sender can re-read what they wrote. The case key comes from the
 * case number and the secret shown once after sending; nobody else ever holds that secret.
 *
 * Nothing on this page is reported anywhere (lib/speakup/gate isQuietPath): no error reports, no push.
 * An anonymous send carries no sign-in token at all.
 */
import { useEffect, useState } from 'react'
import { ArrowLeft, Check, Copy, Loader2, Lock, MessageSquareText, Send, ShieldCheck } from 'lucide-react'
import { supabase } from './lib/supabase'
import { formatCaseNo, formatSecret, newCaseNo, newSecret } from './lib/speakup/creds'
import { deriveCaseKeys, open, seal, type CaseKeys } from './lib/speakup/crypto'
import { addMessage, createCase, getKey, readCase, SpeakUpError, type CaseView } from './lib/speakup/api'
import { forget, listRemembered, remember } from './lib/speakup/remember'
import './speakup.css'

export const MAX_CHARS = 20_000

type Session = { caseNo: string; secret: string; keys: CaseKeys }
type Line = { seq: number; author: 'reporter' | 'ombuds'; text: string; sent_on: string }
type View = { name: 'home' } | { name: 'write' } | { name: 'creds'; s: Session } | { name: 'check' } | { name: 'thread'; s: Session }

const ERRORS: Record<string, string> = {
  not_ready: "Speak Up isn't ready yet. Please try again later.",
  not_found: 'No case matches that case number and secret key. Check both and try again.',
  sign_in: 'Your sign-in has expired. Sign in to Cyra again to send with your name.',
  unavailable: 'Could not reach Speak Up. Check your connection and try again.',
  bad_request: 'Something in the request was not right. Please try again.',
}
const say = (e: unknown) => ERRORS[e instanceof SpeakUpError ? e.code : 'unavailable'] ?? ERRORS.unavailable

export async function sendConcern(text: string, kind: 'named' | 'anonymous'): Promise<Session> {
  const ombudsKey = await getKey()
  if (!ombudsKey) throw new SpeakUpError('not_ready')
  const token = kind === 'named' ? (await supabase.auth.getSession()).data.session?.access_token : undefined
  if (kind === 'named' && !token) throw new SpeakUpError('sign_in')
  for (let attempt = 0; attempt < 3; attempt++) {
    const caseNo = newCaseNo()
    const secret = newSecret()
    const keys = await deriveCaseKeys(caseNo, secret)
    try {
      await createCase({
        caseNo, kind, reporterPk: keys.publicKey, accessHash: keys.accessHash,
        sealed: await seal(text, ombudsKey), sealedCopy: await seal(text, keys.publicKey),
      }, token)
      return { caseNo, secret, keys }
    } catch (e) {
      if (e instanceof SpeakUpError && e.code === 'taken') continue
      throw e
    }
  }
  throw new SpeakUpError('unavailable')
}

export async function readThread(s: Session): Promise<{ view: CaseView; lines: Line[] }> {
  const view = await readCase(s.caseNo, s.keys.accessHash)
  const lines: Line[] = []
  for (const m of view.messages) {
    const box = m.author === 'reporter' ? m.sealed_copy : m.sealed
    let text = '(This message could not be opened.)'
    if (box) {
      try { text = await open(box, s.keys.publicKey, s.keys.privateKey) } catch { /* keep the placeholder */ }
    }
    lines.push({ seq: m.seq, author: m.author, text, sent_on: m.sent_on })
  }
  return { view, lines }
}

/** True when a remembered case's newest message is from the ombudsperson. Used for the dot on the portal. */
export async function hasUnreadReply(): Promise<boolean> {
  for (const r of listRemembered()) {
    try {
      const keys = await deriveCaseKeys(r.caseNo, r.secret)
      const v = await readCase(r.caseNo, keys.accessHash)
      if (v.messages[v.messages.length - 1]?.author === 'ombuds') return true
    } catch { /* a forgotten or closed case: ignore */ }
  }
  return false
}

const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export default function SpeakUp() {
  const [view, setView] = useState<View>({ name: 'home' })
  const remembered = listRemembered()
  return (
    <div className="su">
      <header className="su-bar">
        {view.name === 'home'
          ? <a className="su-back" href="/"><ArrowLeft size={16} /> Cyra</a>
          : <button className="su-back" onClick={() => setView({ name: 'home' })}><ArrowLeft size={16} /> Speak Up</button>}
      </header>
      <main className="su-main">
        {view.name === 'home' && (
          <>
            <h1><ShieldCheck size={26} /> Speak Up</h1>
            <p className="su-lead">
              Raise a concern with the company ombudsperson, with your name or anonymously.
              Your message is locked on this device before it is sent. Only the ombudsperson can read it.
            </p>
            <div className="su-cards">
              <button className="su-card" onClick={() => setView({ name: 'write' })}>
                <MessageSquareText size={22} /><b>Raise a concern</b><span>Write to the ombudsperson</span>
              </button>
              <button className="su-card" onClick={() => setView({ name: 'check' })}>
                <Lock size={22} /><b>Check my case</b><span>Read replies and answer questions</span>
              </button>
            </div>
            {remembered.length > 0 && (
              <section className="su-remembered">
                <h2>Cases saved on this device</h2>
                {remembered.map(r => (
                  <RememberedRow key={r.caseNo} caseNo={r.caseNo} secret={r.secret} onOpen={s => setView({ name: 'thread', s })} />
                ))}
              </section>
            )}
          </>
        )}
        {view.name === 'write' && <Write onSent={s => setView({ name: 'creds', s })} />}
        {view.name === 'creds' && <Creds s={view.s} onDone={() => setView({ name: 'thread', s: view.s })} />}
        {view.name === 'check' && <CheckCase onOpen={s => setView({ name: 'thread', s })} />}
        {view.name === 'thread' && <Thread s={view.s} />}
      </main>
    </div>
  )
}

function RememberedRow({ caseNo, secret, onOpen }: { caseNo: string; secret: string; onOpen: (s: Session) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="su-row">
      <button className="su-link" disabled={busy} onClick={async () => {
        setBusy(true)
        try { onOpen({ caseNo, secret, keys: await deriveCaseKeys(caseNo, secret) }) } finally { setBusy(false) }
      }}>{busy ? <Loader2 className="spin" size={14} /> : null}{caseNo}</button>
      <button className="su-ghost" onClick={() => { forget(caseNo); location.reload() }}>Forget</button>
    </div>
  )
}

function Write({ onSent }: { onSent: (s: Session) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<null | 'named' | 'anonymous'>(null)
  const [err, setErr] = useState<string | null>(null)
  const send = async (kind: 'named' | 'anonymous') => {
    setBusy(kind); setErr(null)
    try { onSent(await sendConcern(text.trim(), kind)) } catch (e) { setErr(say(e)) } finally { setBusy(null) }
  }
  const empty = text.trim().length === 0
  return (
    <>
      <h1>Raise a concern</h1>
      <textarea className="su-text" value={text} maxLength={MAX_CHARS} rows={10} disabled={!!busy}
        placeholder="What happened, when, and who was involved. Write as much or as little as you like."
        onChange={e => setText(e.target.value)} />
      <div className="su-count">{text.length.toLocaleString('en-IN')} / {MAX_CHARS.toLocaleString('en-IN')}</div>
      <p className="su-note">
        If you send anonymously, nobody can find out who sent it, including the ombudsperson. Details in what you
        write, such as a date, a place or a phrase you often use, can still point to you.
      </p>
      {err && <p className="su-err" role="alert">{err}</p>}
      <div className="su-actions">
        <button className="su-btn" disabled={empty || !!busy} onClick={() => void send('named')}>
          {busy === 'named' ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send with my name
        </button>
        <button className="su-btn su-btn-dark" disabled={empty || !!busy} onClick={() => void send('anonymous')}>
          {busy === 'anonymous' ? <Loader2 className="spin" size={16} /> : <ShieldCheck size={16} />} Send anonymously
        </button>
      </div>
      {busy && <p className="su-hint">Locking your message on this device…</p>}
    </>
  )
}

function Creds({ s, onDone }: { s: Session; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const [keep, setKeep] = useState(false)
  const [saved, setSaved] = useState(false)
  return (
    <>
      <h1><Check size={24} /> Sent</h1>
      <p className="su-lead">
        Write these down or take a screenshot. You need both to read replies. Nobody can recover the secret key,
        not even IT, because nobody else ever has it.
      </p>
      <div className="su-creds">
        <div><span>Case number</span><b>{s.caseNo}</b></div>
        <div><span>Secret key</span><b>{s.secret.match(/.{4}/g)!.join(' ')}</b></div>
      </div>
      <button className="su-ghost" onClick={() => {
        void navigator.clipboard?.writeText(`Speak Up case ${s.caseNo}\nSecret key ${s.secret}`).then(() => setCopied(true))
      }}><Copy size={14} /> {copied ? 'Copied' : 'Copy both'}</button>
      <label className="su-check">
        <input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} />
        Remember this case on this device (not on a shared computer)
      </label>
      <label className="su-check">
        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} />
        I have saved the case number and secret key
      </label>
      <div className="su-actions">
        <button className="su-btn" disabled={!saved} onClick={() => { if (keep) remember({ caseNo: s.caseNo, secret: s.secret }); onDone() }}>
          Continue
        </button>
      </div>
    </>
  )
}

function CheckCase({ onOpen }: { onOpen: (s: Session) => void }) {
  const [caseNo, setCaseNo] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async () => {
    const c = formatCaseNo(caseNo)
    const k = formatSecret(secret)
    if (!c || !k) { setErr(ERRORS.not_found); return }
    setBusy(true); setErr(null)
    try {
      const s = { caseNo: c, secret: k, keys: await deriveCaseKeys(c, k) }
      await readCase(s.caseNo, s.keys.accessHash)
      onOpen(s)
    } catch (e) { setErr(say(e)) } finally { setBusy(false) }
  }
  return (
    <>
      <h1>Check my case</h1>
      <label className="su-field"><span>Case number</span>
        <input value={caseNo} onChange={e => setCaseNo(e.target.value)} placeholder="SU-XXXX-XXXX" autoComplete="off" spellCheck={false} />
      </label>
      <label className="su-field"><span>Secret key</span>
        <input value={secret} onChange={e => setSecret(e.target.value)} placeholder="16 letters and numbers" autoComplete="off" spellCheck={false} />
      </label>
      {err && <p className="su-err" role="alert">{err}</p>}
      <div className="su-actions">
        <button className="su-btn" disabled={busy || !caseNo || !secret} onClick={() => void go()}>
          {busy ? <Loader2 className="spin" size={16} /> : <Lock size={16} />} Open case
        </button>
      </div>
    </>
  )
}

const STATUS: Record<string, string> = {
  new: 'Received, not opened yet', open: 'Being looked at', waiting: 'The ombudsperson has replied', closed: 'Closed',
}

function Thread({ s }: { s: Session }) {
  const [data, setData] = useState<{ view: CaseView; lines: Line[] } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => readThread(s).then(setData).catch(e => setErr(say(e)))
  useEffect(() => { void load() }, [s.caseNo])
  const send = async () => {
    setBusy(true); setErr(null)
    try {
      const ombudsKey = await getKey()
      if (!ombudsKey) throw new SpeakUpError('not_ready')
      const body = text.trim()
      await addMessage(s.caseNo, s.keys.accessHash, await seal(body, ombudsKey), await seal(body, s.keys.publicKey))
      setText('')
      await load()
    } catch (e) { setErr(say(e)) } finally { setBusy(false) }
  }
  return (
    <>
      <h1>Case {s.caseNo}</h1>
      {data && <p className="su-status">{STATUS[data.view.status]} · received {day(data.view.received_on)}</p>}
      {!data && !err && <p className="su-hint"><Loader2 className="spin" size={14} /> Opening…</p>}
      <div className="su-thread">
        {data?.lines.map(l => (
          <div key={l.seq} className={l.author === 'ombuds' ? 'su-msg su-msg-them' : 'su-msg'}>
            <div className="su-who">{l.author === 'ombuds' ? 'Ombudsperson' : 'You'} · {day(l.sent_on)}</div>
            <div className="su-body">{l.text}</div>
          </div>
        ))}
      </div>
      {err && <p className="su-err" role="alert">{err}</p>}
      {data && (
        <>
          <textarea className="su-text" rows={4} value={text} maxLength={MAX_CHARS} disabled={busy}
            placeholder={data.view.status === 'closed' ? 'Writing again reopens the case.' : 'Reply or add more detail'}
            onChange={e => setText(e.target.value)} />
          <div className="su-actions">
            <button className="su-btn" disabled={busy || !text.trim()} onClick={() => void send()}>
              {busy ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send
            </button>
          </div>
        </>
      )}
    </>
  )
}
