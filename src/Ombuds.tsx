/**
 * /ombuds — the ombudsperson's inbox (KPI 0343).
 *
 * Signed in with its own client and storage key (lib/speakup/ombudsClient), by a code sent to the mailbox,
 * never with an employee account, and never through the portal's device check. The private key is unwrapped
 * here with the passphrase (or the printed recovery code) and held in memory only: closing the tab, signing
 * out or 15 idle minutes forget it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, KeyRound, Loader2, LogOut, Mail, Printer, Send, ShieldCheck } from 'lucide-react'
import type { InputHTMLAttributes } from 'react'
import { ombudsSupabase as db } from './lib/speakup/ombudsClient'
import { createOmbudsKeys, open, seal, unlockOmbudsKey } from './lib/speakup/crypto'
import { MAX_CHARS } from './SpeakUp'
import './speakup.css'

const IDLE_MS = 15 * 60 * 1000

type Me = {
  is_ombuds: boolean; set_up?: boolean; public_key?: string
  wrapped_pass?: string; salt_pass?: string; wrapped_recovery?: string; salt_recovery?: string
}
type CaseRow = { case_no: string; kind: 'named' | 'anonymous'; status: string; received_on: string; last_author: string; messages: number }
type CaseFull = {
  case_no: string; kind: string; status: string; received_on: string; reporter_public_key: string
  messages: { seq: number; author: 'reporter' | 'ombuds'; sealed: string; sealed_copy: string | null; stamp: string | null; sent_on: string }[]
}

const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export default function Ombuds() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [key, setKey] = useState<Uint8Array | null>(null)

  const signOut = useCallback(() => {
    setKey(null); setMe(null)
    void db.auth.signOut({ scope: 'local' }).finally(() => setSignedIn(false))
  }, [])

  useEffect(() => {
    void db.auth.getSession().then(({ data }) => setSignedIn(!!data.session))
    const { data } = db.auth.onAuthStateChange((_e, s) => setSignedIn(!!s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!signedIn) return
    void db.rpc('ombuds_me').then(({ data }) => setMe((data as Me) ?? { is_ombuds: false }))
  }, [signedIn])

  // Idle: forget the key and sign out.
  const last = useRef(Date.now())
  useEffect(() => {
    if (!signedIn) return
    const touch = () => { last.current = Date.now() }
    const events = ['pointerdown', 'keydown', 'scroll'] as const
    events.forEach(e => window.addEventListener(e, touch, { passive: true }))
    const t = window.setInterval(() => { if (Date.now() - last.current > IDLE_MS) signOut() }, 30_000)
    return () => { events.forEach(e => window.removeEventListener(e, touch)); window.clearInterval(t) }
  }, [signedIn, signOut])

  let body
  if (signedIn === null || (signedIn && !me)) body = <p className="su-hint"><Loader2 className="spin" size={14} /> Loading…</p>
  else if (!signedIn) body = <SignIn />
  else if (!me!.is_ombuds) body = <p className="su-err">This account has no Speak Up inbox.</p>
  else if (!me!.set_up) body = <Setup onDone={(k, pk) => { setKey(k); setMe({ ...me!, set_up: true, public_key: pk }) }} />
  else if (!key) body = <Unlock me={me!} onKey={setKey} />
  else body = <Inbox privateKey={key} publicKey={me!.public_key!} />

  return (
    <div className="su">
      <header className="su-bar">
        <span className="su-back"><ShieldCheck size={16} /> Speak Up inbox</span>
        {signedIn && <button className="su-ghost" onClick={signOut}><LogOut size={14} /> Sign out</button>}
      </header>
      <main className={key ? 'su-main wide' : 'su-main'}>{body}</main>
    </div>
  )
}

/** A passphrase box with an eye to show or hide what was typed. */
function SecretInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false)
  return (
    <span className="su-secret">
      <input {...props} type={shown ? 'text' : 'password'} spellCheck={false} autoCapitalize="off" />
      <button type="button" className="su-eye" aria-label={shown ? 'Hide passphrase' : 'Show passphrase'}
        aria-pressed={shown} onClick={e => { e.preventDefault(); setShown(v => !v) }}>
        {shown ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </span>
  )
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const ask = async () => {
    setBusy(true); setErr(null)
    const { error } = await db.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: false, emailRedirectTo: `${location.origin}/ombuds` } })
    setBusy(false)
    // Same answer whether or not the address has an account: the page must not confirm which mailbox is the inbox.
    if (error && error.status !== 400 && error.status !== 422) { setErr('Could not send a code just now. Try again in a minute.'); return }
    setSent(true)
  }
  const verify = async () => {
    setBusy(true); setErr(null)
    const { error } = await db.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) setErr('That code did not work. Check it, or ask for a new one.')
  }
  return (
    <>
      <h1>Sign in</h1>
      {!sent ? (
        <>
          <label className="su-field"><span>Email</span>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
          </label>
          <div className="su-actions">
            <button className="su-btn" disabled={busy || !email.includes('@')} onClick={() => void ask()}>
              {busy ? <Loader2 className="spin" size={16} /> : <Mail size={16} />} Email me a sign-in link
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="su-lead">If this address has an inbox, a sign-in email is on its way. Open its link on this device, or type the code if the email shows one.</p>
          <label className="su-field"><span>Code</span>
            <input inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" />
          </label>
          <div className="su-actions">
            <button className="su-btn" disabled={busy || code.trim().length < 6} onClick={() => void verify()}>
              {busy ? <Loader2 className="spin" size={16} /> : <KeyRound size={16} />} Sign in
            </button>
            <button className="su-ghost" onClick={() => { setSent(false); setCode('') }}>Use another address</button>
          </div>
        </>
      )}
      {err && <p className="su-err" role="alert">{err}</p>}
    </>
  )
}

function Setup({ onDone }: { onDone: (key: Uint8Array, publicKey: string) => void }) {
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [made, setMade] = useState<Awaited<ReturnType<typeof createOmbudsKeys>> | null>(null)
  const [printed, setPrinted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!made) {
    const ok = p1.length >= 12 && p1 === p2
    return (
      <>
        <h1>Set up your inbox</h1>
        <p className="su-lead">
          Choose a passphrase of at least 12 characters. It unlocks every case, and it is never sent anywhere.
          Nobody, including IT, can reset it.
        </p>
        <label className="su-field"><span>Passphrase</span><SecretInput value={p1} onChange={e => setP1(e.target.value)} autoComplete="new-password" /></label>
        <label className="su-field"><span>Type it again</span><SecretInput value={p2} onChange={e => setP2(e.target.value)} autoComplete="new-password" /></label>
        {p2 && p1 !== p2 && <p className="su-hint">The two don't match yet.</p>}
        <div className="su-actions">
          <button className="su-btn" disabled={!ok || busy} onClick={async () => {
            setBusy(true); try { setMade(await createOmbudsKeys(p1)) } finally { setBusy(false) }
          }}>{busy ? <Loader2 className="spin" size={16} /> : null} Continue</button>
        </div>
      </>
    )
  }
  return (
    <>
      <h1>Your recovery code</h1>
      <p className="su-lead">
        Print this or write it down, and keep it somewhere safe. If you forget your passphrase, this code is the only
        other way in. If both are lost, existing cases can never be opened again by anyone.
      </p>
      <div className="su-recovery">{made.recoveryCode}</div>
      <div className="su-actions">
        <button className="su-btn" onClick={() => window.print()}><Printer size={16} /> Print</button>
      </div>
      <label className="su-check">
        <input type="checkbox" checked={printed} onChange={e => setPrinted(e.target.checked)} />
        I have printed or written down the recovery code
      </label>
      {err && <p className="su-err" role="alert">{err}</p>}
      <div className="su-actions">
        <button className="su-btn su-btn-dark" disabled={!printed || busy} onClick={async () => {
          setBusy(true); setErr(null)
          const { error } = await db.rpc('ombuds_set_keys', {
            p_public_key: made.publicKey, p_wrapped_pass: made.wrappedPass, p_salt_pass: made.saltPass,
            p_wrapped_recovery: made.wrappedRecovery, p_salt_recovery: made.saltRecovery,
          })
          setBusy(false)
          if (error) { setErr('Could not save the setup. Please try again.'); return }
          onDone(made.privateKey, made.publicKey)
        }}>{busy ? <Loader2 className="spin" size={16} /> : null} Finish setup</button>
      </div>
    </>
  )
}

function Unlock({ me, onKey }: { me: Me; onKey: (k: Uint8Array) => void }) {
  const [mode, setMode] = useState<'passphrase' | 'recovery'>('passphrase')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async () => {
    setBusy(true); setErr(null)
    try {
      const k = mode === 'passphrase'
        ? await unlockOmbudsKey(me.wrapped_pass!, me.salt_pass!, value, 'passphrase')
        : await unlockOmbudsKey(me.wrapped_recovery!, me.salt_recovery!, value, 'recovery')
      setValue('')
      onKey(k)
    } catch {
      setErr(mode === 'passphrase' ? "Passphrase didn't match." : "Recovery code didn't match.")
    } finally { setBusy(false) }
  }
  return (
    <>
      <h1>Unlock</h1>
      <label className="su-field"><span>{mode === 'passphrase' ? 'Passphrase' : 'Recovery code'}</span>
        {mode === 'passphrase'
          ? <SecretInput value={value} autoComplete="off"
              onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && value) void go() }} />
          : <input type="text" value={value} autoComplete="off"
              onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && value) void go() }} />}
      </label>
      {err && <p className="su-err" role="alert">{err}</p>}
      <div className="su-actions">
        <button className="su-btn" disabled={busy || !value} onClick={() => void go()}>
          {busy ? <Loader2 className="spin" size={16} /> : <KeyRound size={16} />} Unlock
        </button>
        <button className="su-ghost" onClick={() => { setMode(mode === 'passphrase' ? 'recovery' : 'passphrase'); setValue(''); setErr(null) }}>
          {mode === 'passphrase' ? 'Use recovery code' : 'Use passphrase'}
        </button>
      </div>
    </>
  )
}

const LABEL: Record<string, string> = { new: 'New', open: 'Open', waiting: 'Replied', closed: 'Closed' }

function Inbox({ privateKey, publicKey }: { privateKey: Uint8Array; publicKey: string }) {
  const [rows, setRows] = useState<CaseRow[] | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const loadList = useCallback(async () => {
    const { data } = await db.rpc('ombuds_cases')
    setRows((data as CaseRow[]) ?? [])
  }, [])
  useEffect(() => { void loadList() }, [loadList])
  return (
    <div className="su-split">
      <div className="su-list">
        <h1>Cases</h1>
        {!rows && <p className="su-hint"><Loader2 className="spin" size={14} /> Loading…</p>}
        {rows?.length === 0 && <p className="su-hint">No cases yet.</p>}
        {rows?.map(r => (
          <button key={r.case_no} className={pick === r.case_no ? 'su-item on' : 'su-item'} onClick={() => setPick(r.case_no)}>
            <span>{r.case_no}</span>
            <span className={r.status === 'new' ? 'su-tag new' : 'su-tag'}>{LABEL[r.status]}</span>
            <small>{r.kind === 'named' ? 'Named' : 'Anonymous'} · {day(r.received_on)} · {r.messages} message{r.messages === 1 ? '' : 's'}
              {r.last_author === 'reporter' && r.status !== 'new' ? ' · new reply' : ''}</small>
          </button>
        ))}
      </div>
      <div>{pick ? <CaseView caseNo={pick} privateKey={privateKey} publicKey={publicKey} onChanged={loadList} /> : null}</div>
    </div>
  )
}

function CaseView({ caseNo, privateKey, publicKey, onChanged }: { caseNo: string; privateKey: Uint8Array; publicKey: string; onChanged: () => void }) {
  const [c, setC] = useState<CaseFull | null>(null)
  const [lines, setLines] = useState<{ seq: number; author: string; text: string; sent_on: string }[]>([])
  const [stamp, setStamp] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('ombuds_case', { p_case_no: caseNo })
    if (error || !data) { setErr('Could not open this case.'); return }
    const full = data as CaseFull
    const out = []
    let st: string | null = null
    for (const m of full.messages) {
      const box = m.author === 'reporter' ? m.sealed : m.sealed_copy
      let t = '(This message could not be opened.)'
      if (box) { try { t = await open(box, publicKey, privateKey) } catch { /* placeholder */ } }
      if (m.stamp && !st) { try { st = await open(m.stamp, publicKey, privateKey) } catch { st = null } }
      out.push({ seq: m.seq, author: m.author, text: t, sent_on: m.sent_on })
    }
    setC(full); setLines(out); setStamp(st); setErr(null)
    // Opening a new case marks it open.
    if (full.status === 'new') { await db.rpc('ombuds_set_status', { p_case_no: caseNo, p_status: 'open' }); onChanged() }
  }, [caseNo, privateKey, publicKey, onChanged])
  useEffect(() => { setC(null); setLines([]); setStamp(null); void load() }, [load])

  const reply = async () => {
    if (!c) return
    setBusy(true); setErr(null)
    const body = text.trim()
    const { error } = await db.rpc('ombuds_reply', {
      p_case_no: caseNo, p_sealed: await seal(body, c.reporter_public_key), p_sealed_copy: await seal(body, publicKey),
    })
    setBusy(false)
    if (error) { setErr('Could not send the reply. Please try again.'); return }
    setText(''); await load(); onChanged()
  }
  const setStatus = async (s: string) => {
    await db.rpc('ombuds_set_status', { p_case_no: caseNo, p_status: s }); await load(); onChanged()
  }

  if (!c) return err ? <p className="su-err">{err}</p> : <p className="su-hint"><Loader2 className="spin" size={14} /> Opening…</p>
  return (
    <>
      <h1>{c.case_no}</h1>
      <p className="su-status">{c.kind === 'named' ? 'Named' : 'Anonymous'} · received {day(c.received_on)} · {LABEL[c.status]}</p>
      {stamp && <div className="su-stamp">{stamp}</div>}
      {c.kind === 'anonymous' && <p className="su-hint">Anonymous: nobody, including you, can see who sent this.</p>}
      <div className="su-thread">
        {lines.map(l => (
          <div key={l.seq} className={l.author === 'ombuds' ? 'su-msg' : 'su-msg su-msg-them'}>
            <div className="su-who">{l.author === 'ombuds' ? 'You' : 'Sender'} · {day(l.sent_on)}</div>
            <div className="su-body">{l.text}</div>
          </div>
        ))}
      </div>
      {err && <p className="su-err" role="alert">{err}</p>}
      <textarea className="su-text" rows={4} value={text} maxLength={MAX_CHARS} disabled={busy}
        placeholder="Reply or ask a question. The sender sees it when they check their case." onChange={e => setText(e.target.value)} />
      <div className="su-actions">
        <button className="su-btn" disabled={busy || !text.trim()} onClick={() => void reply()}>
          {busy ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send reply
        </button>
        {c.status !== 'closed'
          ? <button className="su-ghost" onClick={() => void setStatus('closed')}>Close case</button>
          : <button className="su-ghost" onClick={() => void setStatus('open')}>Reopen</button>}
      </div>
    </>
  )
}
