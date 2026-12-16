import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Download, Send, Share2, X } from 'lucide-react'
import { supabase } from './lib/supabase'
import { CARD_STYLES, cardFileName, cardText, defaultStyle, drawCard, shareCard, type CardKind, type CardPerson } from './bdayCard'

/*
  Add-ons to Kevin's birthdays (the user, 16 Dec: "lets add on 1,2,4,3"):
  1. a greeting card picture to share on WhatsApp, 2. a written wish, 3. four card designs and "hide my birthday",
  4. work anniversaries and new joiners. KPI 0353 holds the database side; it is written but not applied, so every call
  here falls back to what 0339 already has when the new function is missing.

  Test builds only for now: off on app.cyrix.in, on every preview link.
*/
export const BDAY_ADDONS = typeof window !== 'undefined' && window.location.hostname !== 'app.cyrix.in'

/** PostgREST's answer when a function does not exist yet (0353 not applied). */
const missing = (e: { code?: string } | null) => !!e && (e.code === 'PGRST202' || e.code === '42883')

export interface Milestone {
  id: string; full_name: string; ecode: string; designation: string | null; function_name: string | null; avatar: string | null
  kind: 'anniversary' | 'joiner'; years: number; me: boolean; close: boolean; same_cc: boolean
}

export function useMilestones(on: boolean) {
  const [list, setList] = useState<Milestone[] | null>(null)
  useEffect(() => {
    if (!on || !BDAY_ADDONS) return
    void supabase.rpc('portal_milestones').then(({ data, error }) => setList(error ? [] : ((data ?? []) as Milestone[])), () => setList([]))
  }, [on])
  return list
}

/** The card, its four designs, and Share (phone) or Download (computer). */
export function CardDialog({ p, id, kind, years, onClose }: { p: CardPerson; id: string; kind: CardKind; years: number; onClose: () => void }) {
  const [style, setStyle] = useState(() => defaultStyle(id))
  const [src, setSrc] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    void drawCard(p, kind, years, style).then(cv => { if (live) { canvas.current = cv; setSrc(cv.toDataURL('image/png')) } })
    return () => { live = false }
  }, [p, kind, years, style])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', esc, true)
    return () => document.removeEventListener('keydown', esc, true)
  }, [onClose])
  const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
  const go = async () => {
    if (!canvas.current) return
    try {
      const how = await shareCard(canvas.current, cardFileName(p, kind), cardText(p, kind, years))
      setNote(how === 'downloaded' ? 'Saved to your downloads. Attach it in WhatsApp.' : how === 'shared' ? 'Shared.' : null)
    } catch { setNote('Could not make the picture. Try again.') }
  }
  const step = (d: number) => setStyle(s => (s + d + CARD_STYLES.length) % CARD_STYLES.length)
  return createPortal(
    <div className="bdc-shade" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bdc-panel" role="dialog" aria-modal="true" aria-label="Greeting card">
        <button type="button" className="bdc-close" onClick={onClose} title="Close"><X size={18} /></button>
        <div className="bdc-stage">
          <button type="button" className="bdc-arrow" onClick={() => step(-1)} aria-label="Previous design"><ChevronLeft size={20} /></button>
          <div className="bdc-card">{src ? <img src={src} alt={cardText(p, kind, years)} /> : <span className="bdc-wait" />}</div>
          <button type="button" className="bdc-arrow" onClick={() => step(1)} aria-label="Next design"><ChevronRight size={20} /></button>
        </div>
        <div className="bdc-dots" role="tablist" aria-label="Design">
          {CARD_STYLES.map((n, i) => (
            <button key={n} type="button" role="tab" aria-selected={i === style} title={n} className={i === style ? 'on' : ''} onClick={() => setStyle(i)} />
          ))}
        </div>
        <p className="bdc-name">{CARD_STYLES[style]}</p>
        <button type="button" className="bdc-go" onClick={() => void go()} disabled={!src}>
          {phone ? <><Share2 size={16} /> Share to WhatsApp</> : <><Download size={16} /> Download card</>}
        </button>
        {note && <p className="bdc-note">{note}</p>}
      </div>
    </div>,
    document.body,
  )
}

const QUICK = ['Happy birthday! 🎂', 'Have a wonderful year ahead!', 'Many happy returns of the day!', 'Wishing you joy and success!']

/** Wish with a few words (optional). Sends with the message, or adds/changes it after a plain wish. */
export function WishComposer({ to, first, already, onSent, onCancel }: {
  to: string; first: string; already: boolean; onSent: () => void; onCancel: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const send = async () => {
    setBusy(true); setErr(null)
    let { error } = await supabase.rpc('birthday_wish_note', { p_to: to, p_message: text.trim() || null })
    if (missing(error)) {
      // 0353 not applied yet: the plain wish still goes; the words wait for the database.
      error = already ? null : (await supabase.rpc('birthday_wish', { p_to: to })).error
      if (!error && text.trim()) { setBusy(false); setErr('Wish sent. Messages are saved once the database update is applied.'); onSent(); return }
    }
    setBusy(false)
    if (error) { setErr('Could not send. Try again.'); return }
    onSent()
  }
  return (
    <div className="bdw">
      <div className="bdw-chips">
        {QUICK.map(q => <button key={q} type="button" className={text === q ? 'on' : ''} onClick={() => setText(q)}>{q}</button>)}
      </div>
      <textarea value={text} maxLength={280} rows={2} placeholder={`A few words for ${first} (optional)`} onChange={e => setText(e.target.value)} />
      <div className="bdw-foot">
        <span className="bdw-count">{text.length}/280</span>
        <button type="button" className="bdw-cancel" onClick={onCancel}>Cancel</button>
        <button type="button" className="bd-wish bdw-send" onClick={() => void send()} disabled={busy || (already && !text.trim())}>
          <Send size={14} /> {already ? 'Add message' : 'Send wish'}
        </button>
      </div>
      {err && <em className="bd-err">{err}</em>}
    </div>
  )
}

export interface Note { full_name: string; ecode: string; avatar: string | null; at: string; message: string | null }

/** The written wishes I got today (0353 birthday_wishers2); null when the database has none yet. */
export function useNotes(on: boolean) {
  const [notes, setNotes] = useState<Note[] | null>(null)
  useEffect(() => {
    if (!on || !BDAY_ADDONS) return
    void supabase.rpc('birthday_wishers2').then(({ data, error }) => setNotes(error ? null : ((data ?? []) as Note[]).filter(n => n.message)), () => setNotes(null))
  }, [on])
  return notes
}

/** "Hide my birthday and work anniversary" (0353). */
export function HideToggle() {
  const [hidden, setHidden] = useState<boolean | null>(null)
  const [ready, setReady] = useState(true)
  useEffect(() => {
    void supabase.rpc('my_bday_prefs').then(({ data, error }) => {
      if (missing(error)) { setReady(false); return }
      setHidden(!!(data as { hidden: boolean }[] | null)?.[0]?.hidden)
    }, () => setReady(false))
  }, [])
  const flip = async () => {
    if (hidden === null) return
    const next = !hidden
    setHidden(next)
    const { error } = await supabase.rpc('set_my_bday_hidden', { p_hidden: next })
    if (error) setHidden(!next)
  }
  return (
    <label className={ready ? 'bdh' : 'bdh off'}>
      <input type="checkbox" checked={!!hidden} disabled={!ready || hidden === null} onChange={() => void flip()} />
      <span>Hide my birthday and work anniversary from others{!ready && ' (after the database update)'}</span>
    </label>
  )
}
