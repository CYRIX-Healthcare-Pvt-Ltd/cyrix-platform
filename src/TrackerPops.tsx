import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from './lib/supabase'

/*
 * The ticket tracker's Revive Lab and PI pop-ups (BEMMP RevivePopup.jsx / ProcPopup.jsx), for Expert Link (the user,
 * 9 Dec: "clicking rl and pi ticket ... it should be like ticket tracker"). Read only: rl_summary (0100) and
 * tracker_proc_links (0106), both open to any signed-in person. Anything pressed calls openPop; one PopHost shows it.
 */
type Pop = { kind: 'rl' | 'pi'; no: string; project?: string | null }
export const openPop = (p: Pop) => window.dispatchEvent(new CustomEvent<Pop>('el-pop', { detail: p }))

export function PopHost() {
  const [p, setP] = useState<Pop | null>(null)
  useEffect(() => {
    const on = (e: Event) => setP((e as CustomEvent<Pop>).detail)
    window.addEventListener('el-pop', on)
    return () => window.removeEventListener('el-pop', on)
  }, [])
  useEffect(() => {
    if (!p) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setP(null) }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [p])
  if (!p) return null
  const close = () => setP(null)
  return p.kind === 'rl' ? <RevivePop code={p.no} onClose={close} /> : <PiPop no={p.no} project={p.project ?? null} onClose={close} />
}

/** Press-able code: opens its pop-up and never the row it sits in. */
export function PopLink({ kind, no, project, children }: Pop & { children?: React.ReactNode }) {
  return (
    <button type="button" className="tp-link" onClick={e => { e.stopPropagation(); openPop({ kind, no, project }) }}>
      {children ?? no}
    </button>
  )
}

const STATUS: Record<string, [string, string]> = {
  awaiting_approval: ['Waiting for approval', '#c026d3'], not_approved: ['Not approved', '#db2777'],
  approved: ['Approved', '#059669'], pending_acceptance: ['Pending acceptance', '#dc2626'],
  transferred: ['Transferred', '#7c3aed'], accepted: ['Accepted', '#d97706'], assigned: ['Assigned', '#0284c7'],
  in_repair: ['In repair', '#4f46e5'], parts_requested: ['Component requested', '#ea580c'],
  parts_ordered: ['Purchasing', '#ca8a04'], parts_ready: ['Component ready', '#0891b2'],
  pi_requested: ['Waiting for PI', '#c026d3'], repaired: ['Pending dispatch', '#65a30d'],
  not_repairable: ['Not repairable', '#e11d48'], service_denied: ['Customer denied', '#64748b'],
  in_transit_return: ['In transit back', '#0d9488'], received_back: ['Received back', '#2563eb'],
  closed: ['Closed', '#16a34a'],
}
const KIND: Record<string, string> = { observation: 'Observation', eta: 'Expected date', courier: 'Courier', component: 'Component', review: 'Review' }
const look = (t: { status: string; closure?: string | null }): [string, string] => {
  if (t.status === 'closed' && t.closure === 'scrapped') return ['Scrapped', '#64748b']
  if (t.status === 'closed' && t.closure === 'discarded') return ['Discarded', '#64748b']
  return STATUS[t.status] ?? [t.status, '#64748b']
}
const when = (v: string | null | undefined, time = true) => (v ? new Date(v).toLocaleString('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}), timeZone: 'Asia/Kolkata',
}) : '—')
const fact = (k: string, v: string | null | undefined) => <div><span>{k}</span>{v || '—'}</div>

type Step = { l: string; c: string; at: string | null; by?: string | null; note?: string | null }
function Timeline({ steps }: { steps: Step[] }) {
  return (
    <section className="tp-side">
      <h3 className="tp-h">History</h3>
      <ul className="tp-tl">
        {steps.map((s, i) => (
          <li key={i} className={i === 0 ? 'now' : undefined} style={{ '--c': s.c } as React.CSSProperties}>
            <i />
            <div>
              <b>{s.l}</b>{i === 0 && <span className="tp-now">Now</span>}{s.by ? <span className="tp-by"> · {s.by}</span> : null}
              {s.note && <p>{s.note}</p>}
            </div>
            <time>{s.at ? when(s.at) : 'Pending'}</time>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Shell({ title, badge, label, onClose, children }: { title: string; badge?: [string, string]; label: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="el-sheet-back tp-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="el-sheet tp-pop" role="dialog" aria-modal="true" aria-label={label}>
        <header className="el-sheet-head">
          <b>{title}</b>
          {badge && <span className="tp-badge" style={{ '--c': badge[1] } as React.CSSProperties}>{badge[0]}</span>}
          <span className="el-spacer" />
          <button className="el-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        {children}
      </div>
    </div>
  )
}

type Rl = {
  code: string; status: string; closure: string | null; spare: string | null; equipment: string | null; make: string | null; model: string | null
  facility: string | null; district: string | null; lab: string | null; engineer: string | null; raised_by: string | null
  created_at: string; closed_at: string | null; expected_by: string | null
  in_courier: string | null; in_awb: string | null; in_dispatched_on: string | null; out_courier: string | null; out_awb: string | null; out_dispatched_on: string | null
  events: Array<{ at: string; kind: string; status: string | null; note: string | null; by: string | null }>
}
function RevivePop({ code, onClose }: { code: string; onClose: () => void }) {
  const [t, setT] = useState<Rl | null | undefined>(undefined)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    void supabase.rpc('rl_summary', { p_code: code }).then(({ data, error }) => {
      if (gone) return
      if (error) setErr(error.message); else setT((data as Rl) ?? null)
    })
    return () => { gone = true }
  }, [code])
  const days = t ? Math.max(0, Math.floor(((t.closed_at ? Date.parse(t.closed_at) : Date.now()) - Date.parse(t.created_at)) / 86400000)) : 0
  const way = (c: string | null, a: string | null, d: string | null) => [c, a, d && when(d, false)].filter(Boolean).join(' · ')
  const steps: Step[] = t ? [...t.events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(e => {
    const [l, c] = e.kind === 'status' ? (STATUS[e.status ?? ''] ?? [e.status ?? '', '#64748b']) : [KIND[e.kind] ?? e.kind, '#94a3b8']
    return { l, c, at: e.at, by: e.by, note: e.note }
  }) : []
  return (
    <Shell title={t?.code ?? code} badge={t ? look(t) : undefined} label={`Revive Lab ticket ${code}`} onClose={onClose}>
      {t === undefined && !err && <p className="el-note">Loading…</p>}
      {err && <p className="tp-err" role="alert">{err}</p>}
      {t === null && <p className="tp-err" role="alert">No Revive Lab ticket {code}</p>}
      {t && (
        <>
          <p className="tp-sub">Raised {when(t.created_at, false)}{t.raised_by ? ` by ${t.raised_by}` : ''} · {t.closed_at ? `closed ${when(t.closed_at, false)}` : `${days} ${days === 1 ? 'day' : 'days'} open`}</p>
          <div className="tp-cols">
            <div className="tp-facts">
              {fact('Spare', t.spare)}
              {fact('Equipment', [t.equipment, [t.make, t.model].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}
              {fact('Facility', [t.facility, t.district].filter(Boolean).join(', '))}
              {fact('Revive Lab', t.lab)}
              {fact('Sent in', way(t.in_courier, t.in_awb, t.in_dispatched_on))}
              {fact('Sent back', way(t.out_courier, t.out_awb, t.out_dispatched_on))}
              {fact('Engineer', t.engineer)}
              {fact('Expected by', t.expected_by ? when(t.expected_by, false) : null)}
            </div>
            <Timeline steps={steps} />
          </div>
        </>
      )}
    </Shell>
  )
}

type Proc = {
  t: string; key: string; pi: string; pi_date: string | null; status: string | null; item: string | null; code: string | null; qty: string | null
  facility: string | null; district: string | null; asset: string | null; requestor: string | null; remarks: string | null
  levels: Array<{ who: string | null; status: string | null; at: string | null }>
  dm: { status: string; by: string | null; at: string | null; remark: string | null } | null
  itr: { no: string; at: string | null; by: string | null; from: string | null } | null
  pr: { no: string; at: string | null; by: string | null; note: string | null } | null
  po: { no: string; at: string | null; by: string | null; vendor: string | null } | null
}
const STATE: Record<string, string> = { Kerala: 'kl', 'Andhra Pradesh': 'ap', 'Uttar Pradesh': 'up', Rajasthan: 'rj' }
const procCache = new Map<string, Promise<Proc[]>>()
const procOf = (state: string) => {
  if (!procCache.has(state)) {
    procCache.set(state, Promise.resolve(supabase.rpc('tracker_proc_links', { p_state: state })).then(({ data, error }) => {
      if (error) { procCache.delete(state); throw error }
      return (data ?? []) as Proc[]
    }))
  }
  return procCache.get(state)!
}
const TONE: Record<string, string> = { approved: '#16a34a', pending: '#d97706', rejected: '#dc2626' }
const pDate = (v: string | null | undefined) => {
  if (!v) return null
  const m = String(v).match(/^(\d{2})-(\d{2})-(\d{4})(?: (\d{2}):(\d{2}))?/)
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? '00'}:${m[5] ?? '00'}:00+05:30` : v
}

function PiPop({ no, project, onClose }: { no: string; project: string | null; onClose: () => void }) {
  const [p, setP] = useState<Proc | null | undefined>(undefined)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    const want = no.trim().toUpperCase()
    const states = project && STATE[project] ? [STATE[project], ...Object.values(STATE).filter(s => s !== STATE[project])] : Object.values(STATE)
    ;(async () => {
      try {
        for (const s of states) {
          const hit = (await procOf(s)).find(x => (x.pi ?? '').toUpperCase() === want || x.pr?.no === no || x.po?.no === no)
          if (hit) { if (!gone) setP(hit); return }
        }
        if (!gone) setP(null)
      } catch (e) { if (!gone) setErr((e as Error).message) }
    })()
    return () => { gone = true }
  }, [no, project])

  const steps: Step[] = p ? [
    { l: 'PI raised', at: pDate(p.pi_date), by: p.requestor, c: '#94a3b8' },
    ...(p.dm ? [{ l: `Divisional Manager ${p.dm.status}`, at: p.dm.at, by: p.dm.by, note: p.dm.remark, c: TONE[p.dm.status] ?? '#64748b' }] : []),
    ...p.levels.filter(x => x.who).map((x, i) => ({ l: `Level ${i + 1} ${String(x.status || 'Pending').toLowerCase()}`, at: pDate(x.at), by: x.who, c: TONE[String(x.status).toLowerCase()] ?? '#d97706' })),
    ...(p.itr ? [{ l: `Stock transfer ${p.itr.no}`, at: p.itr.at, by: p.itr.by, note: p.itr.from ? `From ${p.itr.from}` : null, c: '#0891b2' }] : []),
    ...(p.pr ? [{ l: `PR ${p.pr.no}`, at: p.pr.at, by: p.pr.by, note: p.pr.note, c: '#7c3aed' }] : []),
    ...(p.po ? [{ l: `PO ${p.po.no}`, at: p.po.at, by: p.po.by, note: p.po.vendor, c: '#2563eb' }] : []),
  ] : []
  const dated = steps.filter(s => s.at).sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!))
  const pending = steps.filter(s => !s.at).reverse()
  const badge: [string, string] | undefined = p ? (p.po ? ['PO made', '#2563eb'] : p.pr ? ['PR raised', '#7c3aed'] : [p.status ?? 'PI', '#d97706']) : undefined

  return (
    <Shell title={p?.pi ?? no} badge={badge} label={`Procurement ${no}`} onClose={onClose}>
      {p === undefined && !err && <p className="el-note">Loading…</p>}
      {err && <p className="tp-err" role="alert">{err}</p>}
      {p === null && <p className="tp-err" role="alert">{no} is not in Procurement</p>}
      {p && (
        <>
          <p className="tp-sub">Raised {when(pDate(p.pi_date), false)}{p.requestor ? ` by ${p.requestor}` : ''}</p>
          <div className="tp-cols">
            <div className="tp-facts">
              {fact('Spare', [p.item, p.qty && `Qty ${p.qty}`].filter(Boolean).join(' · '))}
              {fact('Item code', p.code)}
              {fact('Equipment', p.asset)}
              {fact('Facility', [p.facility, p.district].filter(Boolean).join(', '))}
              {fact('PR', p.pr ? `${p.pr.no} · ${when(p.pr.at, false)}` : null)}
              {fact('PO', p.po ? `${p.po.no} · ${when(p.po.at, false)}` : null)}
              {fact('Vendor', p.po?.vendor)}
              {fact('Remarks', p.remarks)}
            </div>
            <Timeline steps={[...pending, ...dated]} />
          </div>
        </>
      )}
    </Shell>
  )
}
