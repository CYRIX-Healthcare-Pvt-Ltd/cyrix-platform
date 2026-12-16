import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Award, Cake, Check, ChevronRight, Image as ImageIcon, PartyPopper, Sparkles, X } from 'lucide-react'
import { supabase } from './lib/supabase'
import { useBackCloses } from './Digest'
import { BDAY_ADDONS, CardDialog, HideToggle, WishComposer, useNotes, type Milestone } from './BirthdayAddons'
import type { CardKind } from './bdayCard'
import './birthday.css'

/*
  Birthdays on the portal home (KPI 0339; the user, 12 Dec): a red bar beside the Rank 1s and Digest bars on a day
  with birthdays (a cake pill on a phone), opening a celebration pop-up of today's birthdays, each with Wish. The
  number on it is only my own people's: my teammates, my manager, my reportees. My own birthday turns my greeting red
  with balloons; Rank 1 on the same day mixes the gold in. Only the day is known here, never the year.
*/
export interface Bday {
  id: string; full_name: string; ecode: string; designation: string | null; function_name: string | null; avatar: string | null
  me: boolean; close: boolean; same_cc: boolean; wished: boolean; wishes: number | null
}
interface Wisher { full_name: string; ecode: string; designation: string | null; avatar: string | null; at: string }

const first = (n: string) => n.split(/\s+/)[0]
const initials = (n: string) => n.replace(/\s*-\s*test$/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
const TONES = ['#c8102e', '#e24b4a', '#8f1424']
// One row of five: four faces and +N when more wished (the user, 12 Dec: "only 1 row last is + count").
const WALL = 5
const KONFETTI = ['#ffd76a', '#ffffff', '#f7c1c1', '#ef9f27', '#ff8a9c']

export function useBirthdays(on: boolean) {
  const [list, setList] = useState<Bday[] | null>(null)
  useEffect(() => {
    if (!on) return
    void supabase.rpc('portal_birthdays').then(({ data }) => setList((data ?? []) as Bday[]), () => setList([]))
  }, [on])
  return [list, setList] as const
}

function Face({ p, size }: { p: { full_name: string; avatar: string | null }; size: number }) {
  const tone = TONES[(p.full_name.charCodeAt(0) + p.full_name.length) % TONES.length]
  return (
    <span className="bd-face" style={{ width: size, height: size, background: tone, fontSize: size * 0.36 }} aria-hidden>
      {p.avatar ? <img src={p.avatar} alt="" draggable={false} /> : initials(p.full_name)}
    </span>
  )
}

/** "HAPPY BIRTHDAY" after the name on my own birthday. */
export function BirthdayChip() {
  // Each letter hops in turn with a red-to-gold shine passing, and the candle flickers (the user, 12 Dec: "need good animation").
  const words = 'Happy birthday'
  return (
    <span className="bd-chip" aria-label={words}>
      <span className="bd-chip-cake" aria-hidden><i className="bd-flame" /><Cake size={16} /></span>
      <span className="bd-chip-words" aria-hidden>
        {[...words].map((ch, i) => <span key={i} style={{ animationDelay: `${i * 0.07}s` }}>{ch === ' ' ? '\u00a0' : ch}</span>)}
      </span>
    </span>
  )
}

/** Balloons rising over the whole page on my birthday; gold ones among them when I am Rank 1 too. */
export function BirthdaySky({ gold }: { gold: boolean }) {
  const balloons = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const r = (n: number) => { const x = Math.sin(i * 7121 + n * 3301) * 43758; return x - Math.floor(x) }
    const tone = gold && i % 2 === 0 ? 'gold' : ['red', 'pink', 'deep'][i % 3]
    return { left: 2 + r(1) * 94, dur: 13 + r(2) * 9, delay: -r(3) * 22, size: 22 + r(4) * 14, sway: r(5) * 30 - 15, tone }
  }), [gold])
  return (
    <div className="bd-sky" aria-hidden>
      {balloons.map((b, i) => (
        <span key={i} className={`bd-balloon ${b.tone}`} style={{ left: `${b.left}%`, width: b.size, height: b.size * 1.2,
          animationDuration: `${b.dur}s`, animationDelay: `${b.delay}s`, ['--sway' as string]: `${b.sway}px` }} />
      ))}
    </div>
  )
}

export default function Birthdays({ list, miles = [], onWished }: { list: Bday[]; miles?: Milestone[]; onWished: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  useBackCloses(open, () => setOpen(false))
  const mine = list.find(x => x.me)
  const others = list.filter(x => !x.me)
  const close = others.filter(x => x.close)
  // Mine first on the bar: my own people, then my cost centre, then the rest.
  const shown = [...close, ...others.filter(x => !x.close && x.same_cc), ...others.filter(x => !x.close && !x.same_cc)]
  // Work anniversaries and new joiners join the bar on a day with none of their own (0353, test builds).
  const milesShown = [...miles.filter(m => m.close), ...miles.filter(m => !m.close)]
  const line = mine
    ? `Happy birthday · ${mine.wishes ?? 0} ${mine.wishes === 1 ? 'wish' : 'wishes'}`
    : shown.length === 0 && milesShown.length
      ? milesShown.length === 1 ? `${first(milesShown[0]!.full_name)} · ${milesShown[0]!.kind === 'joiner' ? 'new joiner' : 'work anniversary'}` : `${milesShown.length} celebrations today`
    : shown.length <= 2 ? `${shown.map(x => first(x.full_name)).join(', ')} · birthday today` : `${shown.length} birthdays today`
  return (
    <>
      <button type="button" className="bd-bar" onClick={() => setOpen(true)} aria-label={line}>
        <span className="bd-tag"><Cake size={16} /><span className="bd-tag-words">Today</span></span>
        <span className="bd-faces">{(mine ? [mine] : shown.length ? shown : milesShown).slice(0, 3).map(x => <Face key={x.id} p={x} size={24} />)}</span>
        <span className="bd-line">{line}</span>
        <ChevronRight size={16} className="bd-go" />
        {close.length > 0 && <span className="bd-count">{close.length}</span>}
      </button>
      {open && <Sheet list={list} miles={milesShown} mine={mine} onClose={() => setOpen(false)} onWished={onWished} />}
    </>
  )
}

function Sheet({ list, miles, mine, onClose, onWished }: { list: Bday[]; miles: Milestone[]; mine?: Bday; onClose: () => void; onWished: (id: string) => void }) {
  const notes = useNotes(!!mine)
  const [card, setCard] = useState<{ p: Bday | Milestone; kind: CardKind; years: number } | null>(null)
  const openCard = (p: Bday | Milestone, kind: CardKind, years = 0) => setCard({ p, kind, years })
  const others = list.filter(x => !x.me)
  const groups = [
    { title: 'Your team', rows: others.filter(x => x.close) },
    { title: 'Your cost centre', rows: others.filter(x => !x.close && x.same_cc) },
    { title: 'Everyone', rows: others.filter(x => !x.close && !x.same_cc) },
  ].filter(g => g.rows.length)
  const [wishers, setWishers] = useState<Wisher[] | null>(null)
  const [allWishers, setAllWishers] = useState(false)
  useEffect(() => {
    if (!mine) return
    void supabase.rpc('birthday_wishers').then(({ data }) => setWishers((data ?? []) as Wisher[]), () => setWishers([]))
  }, [mine])
  useEffect(() => {
    const html = document.documentElement, body = document.body
    const was = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden'
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.bdc-shade')) onClose() }
    document.addEventListener('keydown', esc)
    return () => { html.style.overflow = was[0]; body.style.overflow = was[1]; document.removeEventListener('keydown', esc) }
  }, [onClose])
  const confetti = useMemo(() => Array.from({ length: 22 }, (_, i) => {
    const r = (n: number) => { const x = Math.sin(i * 911 + n * 7907) * 10000; return x - Math.floor(x) }
    return { left: r(1) * 98, dur: 2.4 + r(2) * 2.2, delay: -r(3) * 4, c: KONFETTI[i % KONFETTI.length], rot: r(4) * 180 }
  }), [])
  const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  return createPortal(
    <div className="leaders-shade" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="leaders-panel bd-panel" role="dialog" aria-modal="true" aria-label="Birthdays today">
        <div className="bd-head">
          <span className="bd-bunting" aria-hidden>{Array.from({ length: 15 }, (_, i) => <i key={i} style={{ animationDelay: `${-i * 0.3}s` }} />)}</span>
          <span className="bd-confetti" aria-hidden>{confetti.map((c, i) => (
            <i key={i} style={{ left: `${c.left}%`, background: c.c, animationDuration: `${c.dur}s`, animationDelay: `${c.delay}s`, rotate: `${c.rot}deg` }} />
          ))}</span>
          <span className="bd-head-balloon b1" aria-hidden /><span className="bd-head-balloon b2" aria-hidden /><span className="bd-head-balloon b3" aria-hidden />
          <span className="bd-head-cake" aria-hidden><Cake size={34} strokeWidth={1.8} /></span>
          <h2>{mine ? `Happy birthday, ${first(mine.full_name)}` : miles.length ? 'Celebrations today' : 'Birthdays today'}</h2>
          <span className="bd-head-sub">{day} · {list.length + miles.length === 1 ? '1 person' : `${list.length + miles.length} people`}</span>
          <button type="button" className="leaders-close bd-close" onClick={onClose} title="Close"><X size={18} /><span className="sr">Close</span></button>
        </div>
        <div className="bd-list">
          {mine && (
            <section className="bd-mine">
              <h3><PartyPopper size={15} aria-hidden /> {wishers?.length ?? mine.wishes ?? 0} {(wishers?.length ?? mine.wishes) === 1 ? 'wish' : 'wishes'} for you</h3>
              {/* Faces with first names, the latest ten; "+40" opens everybody with the time (the user, 12 Dec: "what if 50 people wishes?"). */}
              {!allWishers ? (
                <div className="bd-wall">
                  {wishers?.slice(0, (wishers.length > WALL ? WALL - 1 : WALL)).map((w, i) => (
                    <span key={w.ecode} className="bd-wall-one" style={{ animationDelay: `${0.25 + i * 0.05}s` }} title={w.full_name}>
                      <Face p={w} size={42} /><span>{first(w.full_name)}</span>
                    </span>
                  ))}
                  {(wishers?.length ?? 0) > WALL && (
                    <button type="button" className="bd-wall-more" onClick={() => setAllWishers(true)}>+{wishers!.length - (WALL - 1)}</button>
                  )}
                </div>
              ) : wishers?.map(w => (
                <div key={w.ecode} className="bd-row">
                  <Face p={w} size={36} />
                  <span className="bd-text"><b>{w.full_name}</b><span>{w.designation ?? w.ecode} · {new Date(w.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</span></span>
                </div>
              ))}
              {!!notes?.length && (
                <div className="bd-notes">
                  {notes.map(n => (
                    <div key={n.ecode} className="bd-note"><Face p={n} size={30} /><p><b>{first(n.full_name)}</b>{n.message}</p></div>
                  ))}
                </div>
              )}
              {BDAY_ADDONS && <button type="button" className="bd-card-btn mine" onClick={() => openCard(mine, 'birthday')}><ImageIcon size={14} /> My birthday card</button>}
            </section>
          )}
          {groups.map(g => (
            <section key={g.title}>
              {(groups.length > 1 || mine) && <h3>{g.title}</h3>}
              {g.rows.map(x => <Row key={x.id} x={x} onWished={onWished} onCard={() => openCard(x, 'birthday')} />)}
            </section>
          ))}
          {[{ title: 'Work anniversaries', kind: 'anniversary' as const, Icon: Award }, { title: 'New joiners', kind: 'joiner' as const, Icon: Sparkles }].map(({ title, kind, Icon }) => {
            const rows = miles.filter(m => m.kind === kind)
            return !!rows.length && (
              <section key={kind}>
                <h3><Icon size={14} aria-hidden /> {title}</h3>
                {rows.map(m => (
                  <div key={m.id} className="bd-row">
                    <span className="bd-ring"><Face p={m} size={38} /></span>
                    <span className="bd-text"><b>{m.me ? 'You' : m.full_name}</b>
                      <span>{kind === 'anniversary' ? `${m.years} ${m.years === 1 ? 'year' : 'years'} at Cyrix` : 'Joined in the last two weeks'}{m.designation ? ` · ${m.designation}` : ''}</span></span>
                    <button type="button" className="bd-card-btn" onClick={() => openCard(m, kind, m.years)}><ImageIcon size={14} /> Card</button>
                  </div>
                ))}
              </section>
            )
          })}
          {BDAY_ADDONS && <HideToggle />}
        </div>
      </div>
      {card && <CardDialog p={card.p} id={card.p.id} kind={card.kind} years={card.years} onClose={() => setCard(null)} />}
    </div>,
    document.body,
  )
}

function Row({ x, onWished, onCard }: { x: Bday; onWished: (id: string) => void; onCard: () => void }) {
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [burst, setBurst] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const wish = async () => {
    // Test builds: the wish opens a few words first (0353); sending lands back here through onSent.
    if (BDAY_ADDONS) { setWriting(w => !w); return }
    if (x.wished || busy) return
    setBusy(true); setErr(null); setBurst(true)
    const { error } = await supabase.rpc('birthday_wish', { p_to: x.id })
    setBusy(false)
    window.setTimeout(() => setBurst(false), 800)
    if (error) { setErr('Could not send. Try again.'); return }
    onWished(x.id)
  }
  const sent = () => {
    setWriting(false); setBurst(true); window.setTimeout(() => setBurst(false), 800)
    onWished(x.id)
  }
  return (
    <>
    <div className={writing ? 'bd-row writing' : 'bd-row'}>
      <span className="bd-ring"><Face p={x} size={38} /></span>
      <span className="bd-text"><b>{x.full_name}</b><span>{[x.designation, x.function_name].filter(Boolean).join(' · ')}</span>
        {err && <em className="bd-err">{err}</em>}</span>
      {BDAY_ADDONS && <button type="button" className="bd-card-btn icon" onClick={onCard} title="Birthday card to share"><ImageIcon size={15} /><span className="sr">Card</span></button>}
      <button type="button" className={x.wished ? 'bd-wish done' : 'bd-wish'} onClick={() => void wish()} disabled={busy}
        title={BDAY_ADDONS && x.wished ? 'Add a message' : undefined} style={BDAY_ADDONS && x.wished ? { cursor: 'pointer' } : undefined}>
        {x.wished ? <><Check size={14} /> Wished</> : <><PartyPopper size={14} /> Wish</>}
        {burst && <span className="bd-burst" aria-hidden>{Array.from({ length: 14 }, (_, k) => (
          <i key={k} style={{ ['--a' as string]: `${k * (360 / 14)}deg`, background: KONFETTI[k % KONFETTI.length] }} />
        ))}</span>}
      </button>
    </div>
    {writing && <WishComposer to={x.id} first={first(x.full_name)} already={x.wished} onSent={sent} onCancel={() => setWriting(false)} />}
    </>
  )
}
