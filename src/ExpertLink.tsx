import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, CircleAlert, CircleCheck, ClipboardList, Headset, Columns3, Download, LayoutDashboard, Timer, List, Loader2, Pencil, PlusCircle, RefreshCw, Search, Trash2, X } from 'lucide-react'
import ThemeToggle from './ThemeToggle'
import KitFrame, { type KitItem, type KitModule } from './kit/KitFrame'
import { go, useLocation } from './kit/router'
import { setTheme } from './lib/theme'
import './kit/kit-frame.css'
import { supabase } from './lib/supabase'
import { PopHost, PopLink } from './TrackerPops'
import { saveBlob, writeBook } from './lib/xlsx'
import './expert.css'

/**
 * app.cyrix.in/expert — Expert Link, the Google "CEL" complaint log (Complaint Management System) moved into Cyra
 * (the user, 9 Dec: "this is new module ... Expert Link"; own tile on the portal). The data and every rule live in
 * KPI 0332: cel_me / cel_list / cel_save / cel_delete. The old form's choices, required fields and closing rules are
 * kept as they were; the screens follow our own design (phone first, errors beside the button, decisions ask first).
 *
 * Expert Link engineers add and edit their own open complaints; anybody above them in the reporting line sees the
 * team's (summary, engineer filter, Excel, Delete) — the old app's Manager login.
 */

interface Me { role?: 'engineer' | 'manager' | 'observer' | 'admin'; admin?: boolean; add: boolean; team: boolean; all: boolean; delete?: boolean; name: string; ecode: string }
interface Row {
  id: number; cel_no: string; employee_id: string | null; ecode: string | null; name: string | null
  mode: string | null; logged_at: string; call_mode: string | null; project: string | null; barcode: string | null
  ticket_no: string | null; customer: string | null; equipment: string | null; manufacturer: string | null
  model: string | null; complaint: string | null; contact_name: string | null; contact_no: string | null
  status: 'Open' | 'Closed'; follow_up: string | null; remarks: string | null; completed_on: string | null
  cel_remark: string | null; closed_by: string | null; repeated: number; mine: boolean
  field: { status: string | null; closed: boolean | null; closed_on: string | null; live: boolean; at?: string } | null
  rl: Array<{ code: string; status: string; spare: string | null }> | null
  pi: Array<{ no: string; status: string | null }> | null
}
interface Found {
  project?: string; ticket: string; barcode: string | null; hospital: string | null; district?: string | null; equipment: string | null
  make: string | null; model: string | null; status: string | null; closed: boolean; closed_on: string | null
}
interface Live { status: string | null; closed: boolean; closed_on: string | null; image: string | null; image_type: string | null; engineer: string | null; found: Found }

// The old form's choices, word for word.
const MODES = ['Online', 'Offline']
const CALL_MODES = ['Vox Bay', 'Call', 'Email', 'WhatsApp', 'On Field']
/** As BEMMP names its projects (the user, 9 Dec). */
const PROJECTS = ['Andhra Pradesh', 'Care 360', 'Kerala', 'Private Service', 'Rajasthan', 'Uttar Pradesh']
const EQUIPMENT = ['Anesthesia WC', 'C-Arm', 'CR System', 'USG', 'Ventilator', 'X-Ray', 'DR', 'OTHERS']
const CLOSED = 'Trouble shooting done & Closed'
const REMARKS = [CLOSED, 'Pending to close', 'Pending In Purchase', 'Pending in Revive Lab', 'Pending in Engineer', 'Others']
const CLOSED_BY = ['Closed by CEL', 'Closed by Engineer', 'Closed by Revive Lab']

type Tab = 'summary' | 'new' | 'list'
type Period = 'month' | 'all' | 'custom'
interface Filter {
  q: string; eng: string; equipment: string; project: string; status: '' | 'Open' | 'Closed'
  aging: '' | 'le3' | '4to7' | 'gt7' | 'le7'; remark: string; closedBy: string; month: string
}
const NO_FILTER: Filter = { q: '', eng: '', equipment: '', project: '', status: '', aging: '', remark: '', closedBy: '', month: '' }

/* ------------------------------------------------------------------ dates and TAT */
const IST = 'Asia/Kolkata'
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: IST }) // yyyy-mm-dd
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: IST })
const showDay = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const showWhen = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: IST })
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5))
/** As the old sheet: days from the complaint date to the completed date, or to today while open. */
const tatOf = (r: Row) => days(dayOf(r.logged_at), r.status === 'Closed' && r.completed_on ? r.completed_on : todayIso())
const monthKey = (r: Row) => dayOf(r.logged_at).slice(0, 7)
const said = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())

/** The ticket as each project writes it: a bare number is AP's "AP…" in AP (the user, 9 Dec). */
const ticketFor = (typed: string, project: string) => {
  const t = typed.trim().toUpperCase().replace(/\s+/g, '')
  return project === 'Andhra Pradesh' && /^\d+$/.test(t) ? `AP${t}` : t
}
/** Asked of the live BEMP sites: AP tickets, and Care 360 jobs (PMPT_000023). */
const liveId = (ticket: string | null, project: string | null) => {
  const t = (ticket ?? '').trim().toUpperCase().replace(/\s+/g, '')
  if (project === 'Andhra Pradesh') { const a = /^\d+$/.test(t) ? `AP${t}` : t; return /^AP\d+$/.test(a) ? a : null }
  if (project !== 'Care 360') return null
  const m = /^(?:PMPT_?)?0*(\d+)$/.exec(t)
  return m ? `PMPT_${m[1].padStart(6, '0')}` : null
}
/** "09-Nov-2026 14:12" or "2026-11-09 ..." → yyyy-mm-dd. */
const isoOf = (s: string | null | undefined) => {
  if (!s) return null
  const d = new Date(s.replace(/-/g, ' '))
  return isNaN(d.getTime()) ? (/^\d{4}-\d{2}-\d{2}/.exec(s)?.[0] ?? null) : d.toLocaleDateString('en-CA')
}
async function askLive(ticket: string): Promise<Live> {
  const { data, error } = await supabase.functions.invoke('bemp-ticket', { body: { ticket, from: 'expert' } })
  if (error) {
    let msg = 'Ticket look-up did not answer, try again'
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error } catch { /* keep */ }
    throw new Error(msg)
  }
  const t = data.ticket ?? {}
  const resolved = isoOf(t.resolved)
  const closed = !!resolved || /clos|complet|resolv/i.test(String(t.status ?? ''))
  return {
    status: t.status ?? null, closed, closed_on: resolved, image: data.image ?? null, image_type: data.image_type ?? null, engineer: t.engineer ?? null,
    found: { ticket: t.id, barcode: t.barcode ?? null, hospital: t.hospital ?? null, equipment: t.equipment ?? null, make: t.make ?? null,
      model: t.model ?? null, status: t.status ?? null, closed, closed_on: resolved },
  }
}
const fieldText = (f: Row['field']) => (!f ? '' : f.closed ? 'Closed' : said(f.status) || 'Open')

const monthName = (k: string) => new Date(k + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })

function inPeriod(r: Row, p: Period, from: string, to: string) {
  const d = dayOf(r.logged_at)
  if (p === 'month') return d.slice(0, 7) === todayIso().slice(0, 7)
  if (p === 'custom') return (!from || d >= from) && (!to || d <= to)
  return true
}

function applyFilter(rows: Row[], f: Filter) {
  const q = f.q.trim().toLowerCase()
  return rows.filter(r => {
    if (f.eng && r.name !== f.eng) return false
    if (f.equipment && (r.equipment ?? '') !== f.equipment) return false
    if (f.project && r.project !== f.project) return false
    if (f.status && r.status !== f.status) return false
    if (f.remark && (r.status !== 'Open' || r.cel_remark !== f.remark)) return false
    if (f.closedBy && (r.status !== 'Closed' || r.closed_by !== f.closedBy)) return false
    if (f.month && monthKey(r) !== f.month) return false
    if (f.aging) {
      const t = tatOf(r)
      if (f.aging !== 'le7' && r.status !== 'Open') return false
      if (f.aging === 'le3' && t > 3) return false
      if (f.aging === '4to7' && (t < 4 || t > 7)) return false
      if (f.aging === 'gt7' && t <= 7) return false
      if (f.aging === 'le7' && t > 7) return false
    }
    if (q && ![r.cel_no, r.name, r.project, r.barcode, r.ticket_no, r.customer, r.equipment, r.manufacturer, r.model,
      r.complaint, r.contact_name, r.contact_no, r.follow_up, r.remarks, r.cel_remark, r.closed_by]
      .some(v => (v ?? '').toLowerCase().includes(q))) return false
    return true
  })
}

/* ------------------------------------------------------------------ page */
export default function ExpertLink() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  // Each tab is its own address in the Cyrix frame (the user, 9 Dec: "our cyra design").
  const { pathname } = useLocation()
  const tab: Tab = pathname.startsWith(PATH.new) ? 'new' : pathname.startsWith(PATH.list) ? 'list' : 'summary'
  const setTab = (t: Tab) => go(PATH[t])
  const [period, setPeriod] = useState<Period>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [filter, setFilter] = useState<Filter>(NO_FILTER)
  const [sumEng, setSumEng] = useState('')
  const [sumEquip, setSumEquip] = useState('')
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    setErr(null)
    const { data, error } = await supabase.rpc('cel_list', { p_from: null, p_to: null })
    if (error) { setErr(error.message); return }
    setRows((data ?? []) as Row[])
  }, [])

  useEffect(() => {
    void supabase.rpc('cel_me').then(({ data, error }) => {
      if (error) { setErr(error.message); setMe(null); return }
      const m = (data ?? null) as Me | null
      setMe(m)
      if (m) {
        if (window.location.pathname.replace(/\/+$/, '') === '/expert') go(m.add ? PATH.new : PATH.summary, true)
        void load()
      }
    })
  }, [load])

  const inRange = useMemo(() => (rows ?? []).filter(r => inPeriod(r, period, from, to)), [rows, period, from, to])
  const engineers = useMemo(() => [...new Set((rows ?? []).map(r => r.name ?? '').filter(Boolean))].sort(), [rows])

  const openList = (f: Partial<Filter>) => { setFilter({ ...NO_FILTER, ...f }); setTab('list') }

  const items: KitItem[] = [
    { to: PATH.summary, label: 'Summary', icon: <LayoutDashboard />, tone: '#0f766e' },
    ...(me?.add ? [{ to: PATH.new, label: 'New complaint', short: 'New', icon: <PlusCircle />, tone: '#e30613' }] : []),
    { to: PATH.list, label: 'Complaints', icon: <List />, tone: '#2563eb', badge: undefined },
  ]
  const frame = (body: ReactNode) => (
    <KitFrame app="Expert Link" appCode="expert" items={items}
      user={me ? { name: me.name, code: me.ecode, role: me.role ? me.role[0].toUpperCase() + me.role.slice(1) + (me.admin && me.role !== 'admin' ? ' · Admin' : '') : 'Expert Link' } : undefined}
      onSignOut={() => { void supabase.auth.signOut().finally(() => window.location.assign('/')) }}
      onTheme={setTheme} loadModules={portalModules}
      actions={<ThemeToggle />}>
      <div className="el">{body}<PopHost /></div>
    </KitFrame>
  )
  if (me === undefined) return frame(<main className="el-main"><Spinner /></main>)
  if (me === null) return frame(<main className="el-main"><p className="el-note">{err ?? 'Expert Link is not open for you.'}</p></main>)

  const title = tab === 'new' ? 'New complaint' : tab === 'list' ? 'Complaints' : 'Summary'
  return frame(
    <>
      <main className="el-main">
        <header className="el-head">
          <div>
            <h1>{title}{tab !== 'new' && rows && <span className="el-count">{inRange.length.toLocaleString('en-IN')}</span>}</h1>
          </div>
          {tab !== 'new' && (
            <PeriodBar period={period} from={from} to={to} onPeriod={setPeriod} onFrom={setFrom} onTo={setTo} onRefresh={() => void load()}>
              {/* The Summary's engineer and equipment filters beside the period (the user, 9 Dec). */}
              {tab === 'summary' && me.team && (
                <select className="el-sel" value={sumEng} onChange={e => setSumEng(e.target.value)} aria-label="Engineer">
                  <option value="">All engineers</option>
                  {engineers.map(n => <option key={n}>{n}</option>)}
                </select>
              )}
              {tab === 'summary' && (
                <select className="el-sel" value={sumEquip} onChange={e => setSumEquip(e.target.value)} aria-label="Equipment">
                  <option value="">All equipment</option>
                  {EQUIPMENT.map(n => <option key={n}>{n}</option>)}
                </select>
              )}
            </PeriodBar>
          )}
        </header>
        {err && <p className="el-err">{err}</p>}
        {tab === 'new' && <NewComplaint onSent={no => { setNote(`${no} sent.`); void load().then(() => openList({})) }} />}
        {tab === 'summary' && (rows ? <Summary rows={inRange} team={me.team} eng={sumEng} equip={sumEquip} onList={openList} /> : <Spinner />)}
        {tab === 'list' && (rows
          ? <Complaints rows={inRange} me={me} engineers={engineers} filter={filter} onFilter={setFilter}
              onChanged={msg => { setNote(msg); void load() }} />
          : <Spinner />)}
      </main>
      {note && <Message text={note} onOk={() => setNote(null)} />}
    </>
  )
}

const PATH: Record<Tab, string> = { summary: '/expert/summary', new: '/expert/new', list: '/expert/complaints' }

/** The Go to… box's other modules: the portal's own list. */
async function portalModules(): Promise<KitModule[]> {
  const { data } = await supabase.rpc('my_modules')
  return ((data ?? []) as Array<{ code: string; name: string; path: string; description: string | null }>)
    .map(m => ({ code: m.code, name: m.name, path: m.path, description: m.description }))
}

const Spinner = () => <p className="el-note"><Loader2 className="spin" size={18} /> Loading…</p>

function PeriodBar(p: { period: Period; from: string; to: string; onPeriod: (v: Period) => void; onFrom: (v: string) => void; onTo: (v: string) => void; onRefresh: () => void; children?: ReactNode }) {
  return (
    <div className="el-period">
      {p.children}
      <div className="el-seg" role="group" aria-label="Period">
        {([['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']] as Array<[Period, string]>).map(([k, l]) => (
          <button key={k} className={p.period === k ? 'on' : ''} onClick={() => p.onPeriod(k)}>{l}</button>
        ))}
      </div>
      {p.period === 'custom' && (
        <div className="el-dates">
          <label>From<input type="date" value={p.from} max={p.to || undefined} onChange={e => p.onFrom(e.target.value)} /></label>
          <label>To<input type="date" value={p.to} min={p.from || undefined} onChange={e => p.onTo(e.target.value)} /></label>
        </div>
      )}
      <button className="el-icon" onClick={p.onRefresh} aria-label="Refresh"><RefreshCw size={16} /></button>
    </div>
  )
}

/* ------------------------------------------------------------------ summary */
/*
 * The Summary (the user, 9 Dec: "very beautiful and understandable, user friendly"). Five headline cards; the months
 * as columns; how complaints were closed as a ring; what is open now, why, and the oldest; then where complaints come
 * from. Every number opens the Complaints list with that filter. Colours: closing parties are the validated
 * categorical trio (aqua, blue, orange), open is the status red, ages are good / warning / critical.
 */
const BY: Array<{ key: string; label: string; cls: string }> = [
  { key: 'Closed by CEL', label: 'Expert Link', cls: 'c1' },
  { key: 'Closed by Engineer', label: 'Engineer', cls: 'c2' },
  { key: 'Closed by Revive Lab', label: 'Revive Lab', cls: 'c3' },
  { key: '', label: 'Not recorded', cls: 'c0' },
]
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0)

function Summary({ rows, team, eng, equip, onList }: { rows: Row[]; team: boolean; eng: string; equip: string; onList: (f: Partial<Filter>) => void }) {
  const data = useMemo(() => rows.filter(r => (!eng || r.name === eng) && (!equip || (r.equipment ?? '') === equip)), [rows, eng, equip])
  const base = { eng, equipment: equip }

  const s = useMemo(() => {
    const open = data.filter(r => r.status === 'Open'), closed = data.filter(r => r.status === 'Closed')
    const avg = (xs: Row[]) => (xs.length ? Math.round(xs.reduce((t, r) => t + tatOf(r), 0) / xs.length * 10) / 10 : 0)
    const count = (xs: Row[], key: (r: Row) => string) => {
      const m = new Map<string, { total: number; open: number }>()
      for (const r of xs) {
        const k = key(r)
        const v = m.get(k) ?? { total: 0, open: 0 }
        v.total++; if (r.status === 'Open') v.open++
        m.set(k, v)
      }
      return [...m.entries()].sort((x, y) => y[1].total - x[1].total)
    }
    const aging = { le3: 0, '4to7': 0, gt7: 0 }
    for (const r of open) { const t = tatOf(r); if (t <= 3) aging.le3++; else if (t <= 7) aging['4to7']++; else aging.gt7++ }
    const by = BY.map(b => ({ ...b, n: closed.filter(r => (b.key ? r.closed_by === b.key : !BY.some(x => x.key && x.key === r.closed_by))).length }))
    return {
      total: data.length, open: open.length, closed: closed.length, openTat: avg(open), closedTat: avg(closed), aging, by,
      month: count(data, monthKey).sort((x, y) => x[0].localeCompare(y[0])).slice(-12),
      project: count(data, r => r.project ?? ''), equipment: count(data, r => r.equipment ?? ''), eng: count(data, r => r.name ?? ''),
      waiting: count(open, r => r.cel_remark ?? ''),
      oldest: [...open].sort((x, y) => tatOf(y) - tatOf(x)).slice(0, 5),
    }
  }, [data])
  const byEl = s.by[0].n
  const [drill, setDrill] = useState<Drill | null>(null)
  const [hot, setHot] = useState<string | null>(null)

  if (!s.total) return <p className="el-note">No complaints in this period</p>
  return (
    <div className="el-sum">
      <div className="el-kpis">
        <Kpi icon={<ClipboardList />} tone="blue" label="Complaints" value={s.total.toLocaleString('en-IN')} onClick={() => onList(base)} />
        <Kpi icon={<CircleAlert />} tone="red" label="Open" value={s.open.toLocaleString('en-IN')}
          sub={s.aging.gt7 ? `${s.aging.gt7} over 7 days` : undefined} onClick={() => onList({ ...base, status: 'Open' })} />
        <Kpi icon={<CircleCheck />} tone="green" label="Closed" value={s.closed.toLocaleString('en-IN')} sub={`${pct(s.closed, s.total)}%`}
          onClick={() => onList({ ...base, status: 'Closed' })} />
        {/* FTFR: logged by Expert Link and resolved by Expert Link itself, of every complaint logged (the user, 9 Dec). */}
        <Kpi icon={<Headset />} tone="aqua" label="FTFR" value={`${pct(byEl, s.total)}%`} sub={`${byEl.toLocaleString('en-IN')} of ${s.total.toLocaleString('en-IN')}`}
          more onClick={() => setDrill('ftfr')} />
        <Kpi icon={<Timer />} tone="amber" label="Resolution TAT" value={`${s.closedTat}`} unit="days" sub={s.open ? `Open: ${s.openTat} days` : undefined}
          more onClick={() => setDrill('tat')} />
      </div>

      <div className="el-grid two">
        <section className="el-panel">
          <h3>Complaints by month</h3>
          <div className="el-cols" role="list">
            {(() => {
              const max = Math.max(1, ...s.month.map(m => m[1].total))
              return s.month.map(([k, v]) => (
                <button key={k} className="el-col" role="listitem" onClick={() => onList({ ...base, month: k })}
                  data-tip={`${monthName(k)} · ${v.total} complaints · ${v.open} open`}>
                  <span className="el-col-n">{v.total}</span>
                  <span className="el-col-bar" style={{ height: `${Math.max(4, (v.total / max) * 100)}%` }}>
                    {v.open > 0 && <span className="el-col-open" style={{ height: `${(v.open / v.total) * 100}%` }} />}
                  </span>
                  <span className="el-col-k">{monthName(k).replace(/ \d+$/, '')}</span>
                </button>
              ))
            })()}
          </div>
          <p className="el-legend"><i className="k-blue" /> Complaints <i className="k-red" /> Still open</p>
        </section>

        <section className="el-panel">
          <h3>How they were closed</h3>
          <div className="el-ring-wrap">
            <Donut by={s.by} total={s.closed} hot={hot} onHot={setHot} onPick={k => onList({ ...base, closedBy: k })} />
            <ul className="el-ring-key">
              {s.by.filter(b => b.n).map(b => (
                <li key={b.label}>
                  <button className={hot === b.label ? 'hot' : ''} onMouseEnter={() => setHot(b.label)} onMouseLeave={() => setHot(null)}
                    onClick={() => b.key && onList({ ...base, closedBy: b.key })} disabled={!b.key}>
                    <i className={b.cls} /><span>{b.label}</span><b>{b.n.toLocaleString('en-IN')}</b><em>{b.n && pct(b.n, s.closed) === 0 ? '<1' : pct(b.n, s.closed)}%</em>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <section className="el-panel">
        <h3>Open now <span className="el-h-n">{s.open}</span></h3>
        {s.open === 0 ? <p className="el-none">Nothing open</p> : (
          <div className="el-open">
            <div>
              <div className="el-age" role="list">
                {([['le3', '≤ 3 days', 'good'], ['4to7', '4–7 days', 'warn'], ['gt7', '> 7 days', 'crit']] as const).map(([k, l, c]) => s.aging[k] > 0 && (
                  <button key={k} role="listitem" className={`el-age-seg ${c}`} style={{ flexGrow: s.aging[k] }} onClick={() => onList({ ...base, aging: k })}
                    data-tip={`${s.aging[k]} open ${l}`}>
                    <b>{s.aging[k]}</b><span>{l}</span>
                  </button>
                ))}
              </div>
              <h4>Waiting on</h4>
              <ul className="el-wait">
                {s.waiting.map(([k, v]) => (
                  <li key={k}><button onClick={() => onList({ ...base, status: 'Open', remark: k })}>
                    <span>{k || 'Not set'}</span><b>{v.total}</b>
                  </button></li>
                ))}
              </ul>
            </div>
            <div>
              <h4>Open longest</h4>
              <ul className="el-oldest">
                {s.oldest.map(r => (
                  <li key={r.id}><button onClick={() => onList({ q: r.cel_no })}>
                    <span className="el-o-main"><b>{r.cel_no}</b> {r.customer}</span>
                    <span className="el-o-sub">{[r.equipment, r.name].filter(Boolean).join(' · ')}</span>
                    <span className={`el-o-days ${tatOf(r) > 7 ? 'crit' : tatOf(r) > 3 ? 'warn' : 'good'}`}>{tatOf(r)} d</span>
                  </button></li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {drill && <Breakdown kind={drill} rows={data} team={team && !eng} onKind={setDrill} onClose={() => setDrill(null)}
        onList={f => { setDrill(null); onList({ ...base, ...f }) }} />}

      <div className={`el-grid ${team && !eng ? 'three' : 'two'}`}>
        <Ranked title="Project" rows={s.project} onPick={k => onList({ ...base, project: k })} onOpen={k => onList({ ...base, project: k, status: 'Open' })} />
        <Ranked title="Equipment" rows={s.equipment} onPick={k => onList({ ...base, equipment: k })} onOpen={k => onList({ ...base, equipment: k, status: 'Open' })} />
        {team && !eng && <Ranked title="Engineer" rows={s.eng} onPick={k => onList({ ...base, eng: k })} onOpen={k => onList({ ...base, eng: k, status: 'Open' })} />}
      </div>
    </div>
  )
}

/* The closing ring as slices (the user, 9 Dec: "on hover 3d beautifully"): the slice under the pointer, or its legend
   line, lifts out with a shadow and the middle says what it is. */
const SLICE: Record<string, string> = { c1: 'var(--s1)', c2: 'var(--s2)', c3: 'var(--s3)', c0: 'var(--ink-300)' }
function Donut({ by, total, hot, onHot, onPick }: { by: Array<{ key: string; label: string; cls: string; n: number }>; total: number; hot: string | null; onHot: (l: string | null) => void; onPick: (k: string) => void }) {
  const R = 70, r = 47, C = 80
  const pt = (a: number, rad: number) => [C + rad * Math.sin(a), C - rad * Math.cos(a)]
  let at = 0
  const parts = by.filter(b => b.n).map(b => {
    const from = at, sweep = (b.n / Math.max(1, total)) * Math.PI * 2; at += sweep
    const to = from + Math.min(sweep, Math.PI * 2 - 0.0001), big = to - from > Math.PI ? 1 : 0
    const [x1, y1] = pt(from, R), [x2, y2] = pt(to, R), [x3, y3] = pt(to, r), [x4, y4] = pt(from, r)
    const mid = (from + to) / 2
    return { ...b, d: `M${x1} ${y1}A${R} ${R} 0 ${big} 1 ${x2} ${y2}L${x3} ${y3}A${r} ${r} 0 ${big} 0 ${x4} ${y4}Z`, dx: Math.sin(mid) * 7, dy: -Math.cos(mid) * 7 }
  })
  const h = parts.find(p => p.label === hot)
  return (
    <div className="el-donut">
      <svg viewBox="-10 -10 180 180" role="img" aria-label={parts.map(p => `${p.label} ${p.n}`).join(', ')}>
        {parts.map(p => (
          <path key={p.label} d={p.d} fill={SLICE[p.cls]} className={hot === p.label ? 'hot' : hot ? 'dim' : ''}
            style={{ transform: hot === p.label ? `translate(${p.dx}px, ${p.dy}px) scale(1.04)` : undefined, transformOrigin: '80px 80px' }}
            onMouseEnter={() => onHot(p.label)} onMouseLeave={() => onHot(null)} onClick={() => p.key && onPick(p.key)} />
        ))}
      </svg>
      <div className="el-donut-mid">
        {h ? <><b>{pct(h.n, total) || '<1'}%</b><span>{h.label}</span><em>{h.n.toLocaleString('en-IN')}</em></>
          : <><b>{total.toLocaleString('en-IN')}</b><span>closed</span></>}
      </div>
    </div>
  )
}

function Kpi({ icon, tone, label, value, unit, sub, more, onClick }: { icon: ReactNode; tone: string; label: string; value: string; unit?: string; sub?: string; more?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className={`el-kpi-icon ${tone}`}>{icon}</span>
      <span className="el-kpi-text">
        <span className="el-kpi-label">{label}</span>
        <b className="el-kpi-value">{value}{unit && <small> {unit}</small>}</b>
        {sub && <span className={`el-kpi-sub ${tone === 'red' ? 'red' : ''}`}>{sub}</span>}
      </span>
      {more && <ChevronRight className="el-kpi-more" size={18} />}
    </>
  )
  return onClick ? <button className={`el-kpi ${tone}`} onClick={onClick}>{body}</button> : <div className={`el-kpi ${tone}`}>{body}</div>
}

/*
 * FTFR and Time to close, opened from their cards: the same figure by project, equipment, engineer and month
 * (the user, 9 Dec: "if i click ftfr i need to see project wise, equipment wise ftfr"). FTFR = closed by Expert Link
 * itself of every complaint logged. The thin mark on each bar is the overall figure.
 */
type Drill = 'ftfr' | 'tat'
type By = 'project' | 'equipment' | 'name' | 'month'
function Breakdown({ kind, rows, team, onKind, onClose, onList }: { kind: Drill; rows: Row[]; team: boolean; onKind: (k: Drill) => void; onClose: () => void; onList: (f: Partial<Filter>) => void }) {
  const [by, setBy] = useState<By>('project')
  const keyOf = (r: Row) => (by === 'month' ? monthKey(r) : (r[by] ?? '') as string)
  const isEl = (r: Row) => r.status === 'Closed' && r.closed_by === 'Closed by CEL'
  const closedTat = (xs: Row[]) => { const c = xs.filter(r => r.status === 'Closed'); return c.length ? Math.round(c.reduce((t, r) => t + tatOf(r), 0) / c.length * 10) / 10 : null }
  const all = kind === 'ftfr' ? pct(rows.filter(isEl).length, rows.length) : closedTat(rows) ?? 0

  const list = useMemo(() => {
    const m = new Map<string, Row[]>()
    for (const r of rows) { const k = keyOf(r); m.set(k, [...(m.get(k) ?? []), r]) }
    const out = [...m.entries()].map(([k, xs]) => {
      const el = xs.filter(isEl).length, closed = xs.filter(r => r.status === 'Closed').length
      return kind === 'ftfr'
        ? { k, v: pct(el, xs.length), sub: `${el} of ${xs.length}`, n: xs.length }
        : { k, v: closedTat(xs), sub: `${closed} closed`, n: closed }
    }).filter(x => x.v !== null) as Array<{ k: string; v: number; sub: string; n: number }>
    return by === 'month' ? out.sort((a, b) => b.k.localeCompare(a.k)) : out.sort((a, b) => b.n - a.n)
  }, [rows, by, kind])
  const max = kind === 'ftfr' ? 100 : Math.max(1, ...list.map(x => x.v))
  const tabs: Array<[By, string]> = [['project', 'Project'], ['equipment', 'Equipment'], ...(team ? [['name', 'Engineer'] as [By, string]] : []), ['month', 'Month']]
  const filterOf = (k: string): Partial<Filter> => ({ [by === 'name' ? 'eng' : by]: k, ...(kind === 'ftfr' ? { closedBy: 'Closed by CEL' } : { status: 'Closed' }) })

  return (
    <div className="el-sheet-back" onClick={onClose}>
      <div className="el-sheet el-drill" role="dialog" aria-modal="true" aria-label={kind === 'ftfr' ? 'FTFR' : 'Resolution TAT'} onClick={e => e.stopPropagation()}>
        <header className="el-sheet-head">
          <div className="el-seg" role="group">
            <button className={kind === 'ftfr' ? 'on' : ''} onClick={() => onKind('ftfr')}>FTFR</button>
            <button className={kind === 'tat' ? 'on' : ''} onClick={() => onKind('tat')}>Resolution TAT</button>
          </div>
          <span className="el-spacer" />
          <button className="el-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className={`el-drill-hero ${kind}`}>
          <b>{all}{kind === 'ftfr' ? '%' : <small> days</small>}</b>
          <span>{kind === 'ftfr' ? `${rows.filter(isEl).length.toLocaleString('en-IN')} of ${rows.length.toLocaleString('en-IN')} solved by Expert Link` : 'average, closed complaints'}</span>
        </div>
        <div className="el-tabs-u" role="tablist">
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={by === k} className={by === k ? 'on' : ''} onClick={() => setBy(k)}>{l}</button>)}
        </div>
        <ul className="el-drill-list">
          {list.map(x => (
            <li key={x.k || '-'}>
              <button onClick={() => onList(filterOf(x.k))}>
                <span className="el-d-name">{by === 'month' ? monthName(x.k) : x.k || 'Not set'}</span>
                <span className={`el-d-bar ${kind}`}>
                  <span style={{ width: `${Math.max(1, (x.v / max) * 100)}%` }} />
                  <i style={{ left: `${(all / max) * 100}%` }} />
                </span>
                <b>{x.v}{kind === 'ftfr' ? '%' : ' d'}</b>
                <em>{x.sub}</em>
              </button>
            </li>
          ))}
        </ul>
        <p className="el-legend"><i className="k-mark" /> {kind === 'ftfr' ? `Overall ${all}%` : `Overall ${all} days`}</p>
      </div>
    </div>
  )
}

/** Biggest first; the top 6, the rest behind "Show all". Total as the bar, open as its red part and a red count. */
function Ranked({ title, rows, onPick, onOpen }: { title: string; rows: Array<[string, { total: number; open: number }]>; onPick: (k: string) => void; onOpen: (k: string) => void }) {
  const [all, setAll] = useState(false)
  const max = Math.max(1, ...rows.map(r => r[1].total))
  const shown = all ? rows : rows.slice(0, 6)
  return (
    <section className="el-panel">
      <h3>{title}</h3>
      <ul className="el-rank">
        {shown.map(([k, v]) => (
          <li key={k || '-'}>
            <button className="el-rank-row" onClick={() => onPick(k)} data-tip={`${v.total} complaints · ${v.open} open`}>
              <span className="el-rank-name">{k || 'Not set'}</span>
              <span className="el-rank-bar"><span style={{ width: `${(v.total / max) * 100}%` }}><span style={{ width: `${(v.open / v.total) * 100}%` }} /></span></span>
              <b>{v.total.toLocaleString('en-IN')}</b>
            </button>
            {v.open > 0 ? <button className="el-rank-open" onClick={() => onOpen(k)} data-tip={`${v.open} open`}>{v.open}</button> : <span className="el-rank-open none" />}
          </li>
        ))}
      </ul>
      {rows.length > 6 && <button className="el-link" onClick={() => setAll(v => !v)}>{all ? 'Show top 6' : `Show all ${rows.length}`}</button>}
    </section>
  )
}

/* ------------------------------------------------------------------ the form */
type Form = Record<'mode' | 'call_mode' | 'project' | 'barcode' | 'ticket_no' | 'customer' | 'equipment' | 'manufacturer' | 'model'
  | 'contact_name' | 'contact_no' | 'follow_up' | 'cel_remark' | 'closed_by' | 'complaint' | 'remarks' | 'completed_on', string>
const EMPTY: Form = { mode: '', call_mode: '', project: '', barcode: '', ticket_no: '', customer: '', equipment: '', manufacturer: '', model: '',
  contact_name: '', contact_no: '', follow_up: '', cel_remark: '', closed_by: '', complaint: '', remarks: '', completed_on: '' }
const formOf = (r: Row): Form => ({
  mode: r.mode ?? '', call_mode: r.call_mode ?? '', project: r.project ?? '', barcode: r.barcode ?? '', ticket_no: r.ticket_no ?? '',
  customer: r.customer ?? '', equipment: r.equipment ?? '', manufacturer: r.manufacturer ?? '', model: r.model ?? '',
  contact_name: r.contact_name ?? '', contact_no: r.contact_no ?? '', follow_up: r.follow_up ?? '', cel_remark: r.cel_remark ?? '',
  closed_by: r.closed_by ?? '', complaint: r.complaint ?? '', remarks: r.remarks ?? '', completed_on: r.completed_on ?? '',
})

/** Equipment as the old form's list names it, when the ticket's own name says the same thing. */
function equipmentOf(name: string | null): string {
  const n = (name ?? '').toUpperCase()
  if (!n) return ''
  const hit = EQUIPMENT.find(e => e !== 'OTHERS' && e.toUpperCase() === n)
  if (hit) return hit
  if (/ULTRA ?SOUND|USG|SONO/.test(n)) return 'USG'
  if (/VENTILAT/.test(n)) return 'Ventilator'
  if (/AN(A)?ESTHES/.test(n)) return 'Anesthesia WC'
  if (/C[- ]?ARM/.test(n)) return 'C-Arm'
  if (/\bCR\b|COMPUTED RADIOGRAPHY|DIGITIZER/.test(n)) return 'CR System'
  if (/\bDR\b|DIGITAL RADIOGRAPHY/.test(n)) return 'DR'
  if (/X[- ]?RAY/.test(n)) return 'X-Ray'
  return ''
}

/** Type the ticket, leave the box: the rest fills from the live site (AP) or the latest tracker upload (the user, 9 Dec). */
function TicketBox({ f, set, fill }: { f: Form; set: (k: keyof Form, v: string) => void; fill: (x: Found) => void }) {
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'none'; text?: string }>({ kind: 'idle' })
  const asked = useRef('')
  const look = async () => {
    const t = ticketFor(f.ticket_no, f.project)
    if (!t || !f.project) { setState({ kind: 'idle' }); return }
    if (t !== f.ticket_no) set('ticket_no', t)
    const key = `${f.project}|${t}`
    if (asked.current === key) return
    asked.current = key
    setState({ kind: 'busy', text: `Finding ${t}…` })
    try {
      let x: Found | null = null
      const live = liveId(t, f.project)
      if (f.project === 'Andhra Pradesh') {
        if (!live) { setState({ kind: 'none', text: `Ticket ${t} is not an AP ticket` }); return }
        x = (await askLive(live)).found
      } else {
        const { data, error } = await supabase.rpc('cel_ticket', { p_ticket: t, p_project: f.project })
        if (error) throw new Error(error.message)
        x = ((data ?? []) as Found[])[0] ?? null
      }
      if (!x) { setState({ kind: 'none', text: `Ticket ${t} not found` }); return }
      fill(x)
      setState({ kind: 'ok', text: [x.hospital, x.equipment, x.closed ? `Closed in field${x.closed_on ? ` ${showDay(x.closed_on)}` : ''}` : said(x.status)].filter(Boolean).join(' · ') })
    } catch (e) {
      asked.current = ''
      setState({ kind: 'none', text: e instanceof Error ? e.message : 'Ticket look-up did not answer, try again' })
    }
  }
  return (
    <label className="el-field"><span>Ticket no</span>
      <input value={f.ticket_no} placeholder={f.project === 'Andhra Pradesh' ? 'AP324231' : 'Ticket number'} disabled={!f.project}
        onChange={e => { asked.current = ''; setState({ kind: 'idle' }); set('ticket_no', e.target.value) }}
        onBlur={() => void look()} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void look() } }} />
      {state.kind !== 'idle' && (
        <small className={`el-found ${state.kind}`}>{state.kind === 'busy' && <Loader2 className="spin" size={12} />} {state.text}</small>
      )}
    </label>
  )
}

function Fields({ f, set, edit, minDay, fill }: { f: Form; set: (k: keyof Form, v: string) => void; edit?: boolean; minDay?: string; fill?: (x: Found) => void }) {
  const closed = f.cel_remark === CLOSED
  const sel = (k: keyof Form, label: string, opts: string[], req = true) => (
    <label className="el-field"><span>{label}{req && ' *'}</span>
      <select value={f[k]} onChange={e => set(k, e.target.value)}>
        <option value="">— Select —</option>
        {opts.map(o => <option key={o}>{o}</option>)}
        {f[k] && !opts.includes(f[k]) && <option>{f[k]}</option>}
      </select>
    </label>
  )
  const txt = (k: keyof Form, label: string, ph: string, req = false, type = 'text') => (
    <label className="el-field"><span>{label}{req && ' *'}</span>
      <input type={type} value={f[k]} placeholder={ph} onChange={e => set(k, e.target.value)} />
    </label>
  )
  return (
    <div className="el-form">
      {sel('project', 'Project', PROJECTS)}
      {fill ? <TicketBox f={f} set={set} fill={fill} /> : txt('ticket_no', 'Ticket no', 'Ticket number')}
      {txt('barcode', 'Barcode', 'Type barcode', true)}
      {txt('customer', 'Customer', 'Customer name', true)}
      {sel('equipment', 'Equipment name', EQUIPMENT, !edit)}
      {txt('manufacturer', 'Manufacturer', 'Manufacturer')}
      {txt('model', 'Model', 'Device model')}
      {sel('mode', 'Mode', MODES)}
      {sel('call_mode', 'Call receiving mode', CALL_MODES)}
      {txt('contact_name', 'Contact name', 'Contact person')}
      {txt('contact_no', 'Contact number', 'Phone number', false, 'tel')}
      {txt('follow_up', 'Follow up dept', 'Department')}
      {sel('cel_remark', 'CEL remark', REMARKS)}
      {closed && edit && (
        <label className="el-field amber"><span>Completed date *</span>
          <input type="date" value={f.completed_on} min={minDay} max={todayIso()} onChange={e => set('completed_on', e.target.value)} />
        </label>
      )}
      {closed && sel('closed_by', 'Closed by', CLOSED_BY)}
      <label className="el-field full"><span>Complaint *</span>
        <textarea value={f.complaint} placeholder="Describe the complaint in detail..." onChange={e => set('complaint', e.target.value)} />
      </label>
      <label className="el-field full"><span>Remarks</span>
        <textarea value={f.remarks} placeholder="Additional remarks..." onChange={e => set('remarks', e.target.value)} />
      </label>
    </div>
  )
}

/** The old submit's checks, in its order, so the same message shows for the same gap. */
function checkNew(f: Form): string | null {
  if (!f.mode || !f.call_mode || !f.project || !f.barcode.trim() || !f.customer.trim() || !f.equipment || !f.complaint.trim()) return 'Please fill all required (*) fields.'
  if (!f.cel_remark) return 'CEL Remark is required.'
  if (f.cel_remark === CLOSED && !f.closed_by) return 'Closed By is required when CEL Remark is "Trouble shooting done & Closed".'
  return null
}

function NewComplaint({ onSent }: { onSent: (no: string) => void }) {
  const [f, setF] = useState<Form>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const errRef = useRef<HTMLParagraphElement>(null)
  const set = (k: keyof Form, v: string) => {
    setErr(null)
    setF(x => ({ ...x, [k]: v, ...(k === 'cel_remark' && v !== CLOSED ? { closed_by: '' } : {}), ...(k === 'project' && v !== x.project ? { ticket_no: '' } : {}) }))
  }
  const fill = (t: Found) => setF(x => ({
    ...x, barcode: t.barcode ?? x.barcode, customer: t.hospital ?? x.customer, equipment: equipmentOf(t.equipment) || t.equipment || x.equipment,
    manufacturer: t.make ?? x.manufacturer, model: t.model ?? x.model,
  }))
  const fail = (m: string) => { setErr(m); window.setTimeout(() => errRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0) }
  const send = async () => {
    const bad = checkNew(f)
    if (bad) { fail(bad); return }
    setBusy(true)
    const { data, error } = await supabase.rpc('cel_save', { p_id: null, p: f })
    setBusy(false)
    if (error) { fail(error.message); return }
    setF(EMPTY)
    onSent(String(data))
  }
  return (
    <section className="el-panel">
      <Fields f={f} set={set} fill={fill} />
      <div className="el-actions">
        <button className="el-btn primary" disabled={busy} onClick={() => void send()}>{busy ? <Loader2 className="spin" size={16} /> : null} Submit complaint</button>
        <button className="el-btn" disabled={busy} onClick={() => { setF(EMPTY); setErr(null) }}>Clear</button>
      </div>
      {err && <p className="el-err" ref={errRef}>{err}</p>}
    </section>
  )
}

/* ------------------------------------------------------------------ the list */
const COLUMNS: Array<{ key: string; header: string; get: (r: Row) => string | number }> = [
  { key: 'cel_no', header: 'CEL ID', get: r => r.cel_no },
  { key: 'mode', header: 'Mode', get: r => r.mode ?? '' },
  { key: 'logged', header: 'Complaint Date & Time', get: r => showWhen(r.logged_at) },
  { key: 'call_mode', header: 'Call Receiving Mode', get: r => r.call_mode ?? '' },
  { key: 'name', header: 'Tech Support Engineer', get: r => r.name ?? '' },
  { key: 'project', header: 'Project', get: r => r.project ?? '' },
  { key: 'barcode', header: 'Barcode', get: r => r.barcode ?? '' },
  { key: 'ticket_no', header: 'Ticket No', get: r => r.ticket_no ?? '' },
  { key: 'customer', header: 'Customer', get: r => r.customer ?? '' },
  { key: 'equipment', header: 'Equipment Name', get: r => r.equipment ?? '' },
  { key: 'manufacturer', header: 'Manufacturer', get: r => r.manufacturer ?? '' },
  { key: 'model', header: 'Model', get: r => r.model ?? '' },
  { key: 'complaint', header: 'Complaint', get: r => r.complaint ?? '' },
  { key: 'contact_name', header: 'Contact Name', get: r => r.contact_name ?? '' },
  { key: 'contact_no', header: 'Contact Number', get: r => r.contact_no ?? '' },
  { key: 'status', header: 'Call Status', get: r => r.status },
  { key: 'follow_up', header: 'Follow Up Dept', get: r => r.follow_up ?? '' },
  { key: 'remarks', header: 'Remarks', get: r => r.remarks ?? '' },
  { key: 'completed_on', header: 'Completed Date', get: r => showDay(r.completed_on) },
  { key: 'repeated', header: 'Repeated', get: r => r.repeated },
  { key: 'cel_remark', header: 'CEL Remark', get: r => r.cel_remark ?? '' },
  { key: 'tat', header: 'TAT', get: r => tatOf(r) },
  { key: 'closed_by', header: 'Closed By', get: r => r.closed_by ?? '' },
  { key: 'field', header: 'In Field', get: r => fieldText(r.field) },
  { key: 'field_closed_on', header: 'Closed In Field', get: r => showDay(r.field?.closed ? r.field.closed_on : null) },
  { key: 'rl', header: 'Revive Lab', get: r => (r.rl ?? []).map(x => `${x.code} ${said(x.status)}`).join(', ') },
  { key: 'pi', header: 'PI', get: r => (r.pi ?? []).map(x => `${x.no}${x.status ? ` ${x.status}` : ''}`).join(', ') },
]
/**
 * Every column can be shown; each person picks (the user, 9 Dec, "like quotation tracker"). The form's required
 * fields and what the ticket look-up brings can never be hidden.
 */
const LOCKED = new Set(['cel_no', 'logged', 'name', 'mode', 'call_mode', 'project', 'ticket_no', 'barcode', 'customer', 'equipment',
  'manufacturer', 'model', 'complaint', 'status', 'closed_by', 'cel_remark', 'field', 'field_closed_on', 'rl', 'pi'])
const FIRST = ['cel_no', 'status', 'closed_by', 'field', 'logged']
const HIDDEN_KEY = 'cyrix.expert.hidden'
const readHidden = (): Set<string> => {
  try { return new Set((JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]).filter(k => !LOCKED.has(k))) } catch { return new Set() }
}
const SORT_VALUE: Record<string, (r: Row) => string | number> = { logged: r => r.logged_at, completed_on: r => r.completed_on ?? '', cel_no: r => Number(r.cel_no.replace(/\D/g, '')) || 0 }

function Complaints({ rows, me, engineers, filter, onFilter, onChanged }: {
  rows: Row[]; me: Me; engineers: string[]; filter: Filter; onFilter: (f: Filter) => void; onChanged: (msg: string) => void
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'logged', dir: -1 })
  const [open, setOpen] = useState<Row | null>(null)
  const [busyXl, setBusyXl] = useState(false)
  const [hidden, setHidden] = useState<Set<string>>(readHidden)
  const [picking, setPicking] = useState(false)
  // Whether and how it was closed sits next to the CEL ID (the user, 9 Dec); the Excel keeps the old sheet's order.
  const TABLE = [...FIRST, ...COLUMNS.map(c => c.key).filter(k => !FIRST.includes(k))].filter(k => !hidden.has(k))
  const hide = (next: Set<string>) => { setHidden(next); try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])) } catch { /* kept for this visit */ } }
  const shown = useMemo(() => {
    const col = COLUMNS.find(c => c.key === sort.key)
    const val = SORT_VALUE[sort.key] ?? col?.get ?? (() => '')
    return applyFilter(rows, filter).sort((a, b) => {
      const x = val(a), y = val(b)
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir
    })
  }, [rows, filter, sort])
  const set = (k: keyof Filter, v: string) => onFilter({ ...filter, [k]: v })
  const extra = ([['project', 'Project'], ['remark', 'CEL remark'], ['closedBy', 'Closed by'], ['month', 'Month']] as Array<[keyof Filter, string]>)
    .filter(([k]) => filter[k])
  const any = Object.values(filter).some(Boolean)

  const excel = async () => {
    setBusyXl(true)
    try {
      const data = shown.map(r => Object.fromEntries(COLUMNS.map(c => [c.key, c.get(r)])))
      const blob = await writeBook([{ name: 'Complaints', columns: COLUMNS.map(c => ({ header: c.header, key: c.key, numeric: c.key === 'tat' || c.key === 'repeated' })), rows: data }])
      saveBlob(blob, `Expert Link complaints ${todayIso()}.xlsx`)
    } finally { setBusyXl(false) }
  }

  return (
    <>
      <div className="el-tools">
        <div className="el-search">
          <Search size={16} aria-hidden />
          <input value={filter.q} placeholder="Search" onChange={e => set('q', e.target.value)} />
        </div>
        {me.team && (
          <select value={filter.eng} onChange={e => set('eng', e.target.value)} aria-label="Engineer">
            <option value="">All engineers</option>
            {engineers.map(n => <option key={n}>{n}</option>)}
          </select>
        )}
        <select value={filter.equipment} onChange={e => set('equipment', e.target.value)} aria-label="Equipment">
          <option value="">All equipment</option>
          {EQUIPMENT.map(n => <option key={n}>{n}</option>)}
        </select>
        <select value={filter.status} onChange={e => set('status', e.target.value)} aria-label="Status">
          <option value="">All status</option><option>Open</option><option>Closed</option>
        </select>
        <select value={filter.aging} onChange={e => set('aging', e.target.value)} aria-label="TAT">
          <option value="">Any TAT</option>
          <option value="le7">≤ 7 days</option>
          <option value="gt7">Open &gt; 7 days</option>
          <option value="le3">Open ≤ 3 days</option>
          <option value="4to7">Open 4–7 days</option>
        </select>
        {extra.map(([k, l]) => (
          <button key={k} className="el-chip" onClick={() => set(k, '')}>{l}: {k === 'month' ? monthName(filter.month) : filter[k]} <X size={13} /></button>
        ))}
        {any && <button className="el-link" onClick={() => onFilter(NO_FILTER)}>Clear</button>}
        <span className="el-spacer" />
        <div className="el-pick-wrap">
          <button className="el-btn el-desk" onClick={() => setPicking(v => !v)} aria-expanded={picking}><Columns3 size={15} /> Columns</button>
          {picking && <ColumnPicker hidden={hidden} onChange={hide} onClose={() => setPicking(false)} />}
        </div>
        {me.team && (
          <button className="el-btn excel" disabled={busyXl || !shown.length} onClick={() => void excel()}>
            {busyXl ? <Loader2 className="spin" size={15} /> : <Download size={15} />} Excel
          </button>
        )}
      </div>

      {shown.length === 0 && <p className="el-note">No complaints</p>}
      {shown.length > 0 && (
        <div className="el-table-wrap">
          <table className="el-table">
            <thead><tr>
              {TABLE.map(k => {
                const c = COLUMNS.find(x => x.key === k)!
                const on = sort.key === k
                return (
                  <th key={k} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button onClick={() => setSort(on ? { key: k, dir: (sort.dir * -1) as 1 | -1 } : { key: k, dir: 1 })}>
                      {k === 'logged' ? 'Date' : k === 'name' ? 'Engineer' : c.header}{on ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                )
              })}
            </tr></thead>
            <tbody>
              {shown.slice(0, 500).map(r => (
                <tr key={r.id} onClick={() => setOpen(r)}>
                  {TABLE.map(k => {
                    const c = COLUMNS.find(x => x.key === k)!
                    return <td key={k} title={k !== 'rl' && k !== 'pi' && typeof c.get(r) === 'string' ? String(c.get(r)) : undefined}>{k === 'status' ? <Badge r={r} /> : k === 'closed_by' ? <ClosedBy r={r} /> : k === 'logged' ? showDay(dayOf(r.logged_at)) : k === 'field' ? <FieldBadge f={r.field} />
                      : k === 'rl' ? <Chips kind="rl" project={r.project} list={(r.rl ?? []).map(x => [x.code, said(x.status)])} /> : k === 'pi' ? <Chips kind="pi" project={r.project} list={(r.pi ?? []).map(x => [x.no, x.status ?? ''])} /> : k === 'tat' && r.status !== 'Closed' && tatOf(r) > 7 ? <span className="el-late">{tatOf(r)}</span> : c.get(r)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > 500 && <p className="el-note">First 500 of {shown.length.toLocaleString('en-IN')}; search or filter to narrow, or take the Excel.</p>}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="el-list">
          {shown.slice(0, 300).map(r => (
            <li key={r.id}>
              <button className="el-item" onClick={() => setOpen(r)}>
                <span className="el-item-top"><b>{r.cel_no}</b><Badge r={r} /><span className={`el-tat ${r.status !== 'Closed' && tatOf(r) > 7 ? 'el-late' : ''}`}>{tatOf(r)} d</span></span>
                <span className="el-item-main">{r.customer}</span>
                {(r.field || r.rl || r.pi) && (
                  <span className="el-item-sub el-item-more">
                    {r.field && <span><FieldBadge f={r.field} />{r.field.closed && r.field.closed_on && ` ${showDay(r.field.closed_on)}`}</span>}
                    {r.rl && <span>{r.rl[0].code} · {said(r.rl[0].status)}</span>}
                    {r.pi && <span>{r.pi[0].no}{r.pi[0].status ? ` · ${r.pi[0].status}` : ''}</span>}
                  </span>
                )}
                <span className="el-item-sub">{[r.equipment, r.project, showDay(dayOf(r.logged_at))].filter(Boolean).join(' · ')}</span>
                {me.team && <span className="el-item-sub">{r.name}</span>}
              </button>
            </li>
          ))}
          {shown.length > 300 && <li className="el-note">First 300 of {shown.length.toLocaleString('en-IN')}; search or filter to narrow.</li>}
        </ul>
      )}
      {open && <Detail r={open} me={me} onClose={() => setOpen(null)} onChanged={msg => { setOpen(null); onChanged(msg) }} />}
    </>
  )
}

function ColumnPicker({ hidden, onChange, onClose }: { hidden: Set<string>; onChange: (h: Set<string>) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [onClose])
  const free = COLUMNS.filter(c => !LOCKED.has(c.key))
  const toggle = (k: string) => { const n = new Set(hidden); if (n.has(k)) n.delete(k); else n.add(k); onChange(n) }
  return (
    <div className="el-picker" ref={ref} role="dialog" aria-label="Columns to show">
      <div className="el-picker-head">
        <b>Columns</b>
        <span>{COLUMNS.length - hidden.size} of {COLUMNS.length}</span>
        {hidden.size > 0 && <button className="el-link" onClick={() => onChange(new Set())}>Show all</button>}
      </div>
      <fieldset>
        <legend>Always shown</legend>
        {COLUMNS.filter(c => LOCKED.has(c.key)).map(c => <label key={c.key} className="locked"><input type="checkbox" checked disabled />{c.header}</label>)}
      </fieldset>
      <fieldset>
        <legend>Your choice</legend>
        {free.map(c => <label key={c.key}><input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggle(c.key)} />{c.header}</label>)}
      </fieldset>
    </div>
  )
}

const Badge = ({ r }: { r: Row }) => <span className={`el-badge ${r.status === 'Closed' ? 'ok' : 'open'}`}>{r.status}</span>
/** Who closed it, at a glance: Expert Link itself, the engineer, or Revive Lab. */
const ClosedBy = ({ r }: { r: Row }) => {
  if (r.status !== 'Closed') return null
  const who = (r.closed_by ?? '').replace(/^Closed by\s*/i, '')
  return <span className={`el-by ${who === 'CEL' ? 'cel' : who ? 'other' : 'none'}`}>{who === 'CEL' ? 'Expert Link' : who || 'Not recorded'}</span>
}
const FieldBadge = ({ f }: { f: Row['field'] }) => (!f ? null
  : <span className={`el-badge ${f.closed ? 'ok' : 'open'}`}>{f.closed ? 'Closed' : said(f.status) || 'Open'}</span>)
/** The latest one, and how many more (the rest are in the pop-up). */
const Chips = ({ list, kind, project }: { list: Array<[string, string]>; kind: 'rl' | 'pi'; project?: string | null }) => (list.length === 0 ? null
  : <span className="el-chips"><PopLink kind={kind} no={list[0][0]} project={project}><span className="el-mini"><b>{list[0][0]}</b>{list[0][1] && ` ${list[0][1]}`}</span></PopLink>{list.length > 1 && <span className="el-more">+{list.length - 1}</span>}</span>)

/** The ticket on the live site (Andhra Pradesh, Care 360): its field status, kept on the complaint, and the service report. */
function LiveTicket({ r }: { r: Row }) {
  const id = liveId(r.ticket_no, r.project)
  const [s, setS] = useState<{ busy: boolean; live?: Live; err?: string }>({ busy: !!id })
  useEffect(() => {
    if (!id) return
    let gone = false
    askLive(id).then(live => {
      if (gone) return
      setS({ busy: false, live })
      void supabase.rpc('cel_field_seen', { p_id: r.id, p_status: live.status ?? '', p_closed: live.closed, p_closed_on: live.closed_on })
    }).catch(e => { if (!gone) setS({ busy: false, err: e instanceof Error ? e.message : 'Ticket look-up did not answer, try again' }) })
    return () => { gone = true }
  }, [id, r.id])
  if (!id) return null
  if (s.busy) return <p className="el-note"><Loader2 className="spin" size={13} /> Checking {id} on the live site…</p>
  if (s.err) return <p className="el-note">{s.err}</p>
  const l = s.live!
  return (
    <>
      <div className="el-dl"><dt>In field (live)</dt><dd><FieldBadge f={{ status: l.status, closed: l.closed, closed_on: l.closed_on, live: true }} />{[l.closed ? showDay(l.closed_on) : '', l.engineer].filter(Boolean).map(t => ` ${t}`).join(' ·')}</dd></div>
      {l.image && (
        <div className="el-dl"><dt>Service report</dt><dd>
          <a href={`data:${l.image_type};base64,${l.image}`} target="_blank" rel="noreferrer" download={`${id} service report`}>
            <img className="el-report" src={`data:${l.image_type};base64,${l.image}`} alt={`${id} service report`} />
          </a>
        </dd></div>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ one complaint */
function Detail({ r, me, onClose, onChanged }: { r: Row; me: Me; onClose: () => void; onChanged: (msg: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState<Form>(() => formOf(r))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [ask, setAsk] = useState(false)
  const errRef = useRef<HTMLParagraphElement>(null)
  const canEdit = r.mine && r.status === 'Open'
  // Only an Expert Link admin deletes (SW Admin → Expert Link; the user, 9 Dec).
  const canDelete = !!me.delete
  const minDay = dayOf(r.logged_at)
  const set = (k: keyof Form, v: string) => {
    setErr(null)
    setF(x => ({ ...x, [k]: v, ...(k === 'cel_remark' && v !== CLOSED ? { closed_by: '', completed_on: '' } : {}) }))
  }
  const fail = (m: string) => { setErr(m); window.setTimeout(() => errRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0) }

  const save = async () => {
    if (f.cel_remark === CLOSED) {
      if (!f.completed_on) { fail('Completion Date is required when marking as Trouble shooting done & Closed.'); return }
      if (!f.closed_by) { fail('Closed By is required when marking as Trouble shooting done & Closed.'); return }
      if (f.completed_on < minDay) { fail(`Completed Date cannot be before the complaint date (${showDay(minDay)}).`); return }
    }
    setBusy(true)
    const { error } = await supabase.rpc('cel_save', { p_id: r.id, p: f })
    setBusy(false)
    if (error) { fail(error.message); return }
    onChanged(`${r.cel_no} saved.`)
  }
  const del = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('cel_delete', { p_id: r.id })
    setBusy(false); setAsk(false)
    if (error) { fail(error.message); return }
    onChanged(`${r.cel_no} deleted.`)
  }

  const line = (label: string, v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? null : <div className="el-dl"><dt>{label}</dt><dd>{v}</dd></div>)
  return (
    <div className="el-sheet-back" onClick={onClose}>
      <div className="el-sheet" role="dialog" aria-modal="true" aria-label={r.cel_no} onClick={e => e.stopPropagation()}>
        <header className="el-sheet-head">
          <b>{r.cel_no}</b><Badge r={r} />
          <span className="el-spacer" />
          <button className="el-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        {!editing && (
          <dl className="el-dls">
            {line('Engineer', r.name ? `${r.name}${r.ecode ? ` (${r.ecode})` : ''}` : null)}
            {line('Complaint date', showWhen(r.logged_at))}
            {line('Mode', [r.mode, r.call_mode].filter(Boolean).join(' · '))}
            {line('Project', r.project)}
            {line('Customer', r.customer)}
            {line('Equipment', [r.equipment, r.manufacturer, r.model].filter(Boolean).join(' · '))}
            {line('Barcode', r.barcode ? `${r.barcode}${r.repeated > 1 ? ` · repeated ${r.repeated}` : ''}` : null)}
            {line('Ticket no', r.ticket_no)}
            {line('Contact', [r.contact_name, r.contact_no].filter(Boolean).join(' · '))}
            {line('Complaint', r.complaint)}
            {line('CEL remark', r.cel_remark)}
            {line('Follow up dept', r.follow_up)}
            {line('Remarks', r.remarks)}
            {line('Completed', showDay(r.completed_on))}
            {line('Closed by', r.closed_by)}
            {line('TAT', `${tatOf(r)} days`)}
            {!liveId(r.ticket_no, r.project) && r.field && <div className="el-dl"><dt>In field</dt><dd><FieldBadge f={r.field} />{r.field.closed && r.field.closed_on && ` ${showDay(r.field.closed_on)}`}</dd></div>}
            <LiveTicket r={r} />
            {r.rl && <div className="el-dl"><dt>Revive Lab</dt><dd className="el-stack">{r.rl.map(x => <PopLink key={x.code} kind="rl" no={x.code}><b>{x.code}</b> · {said(x.status)}{x.spare && ` · ${x.spare}`}</PopLink>)}</dd></div>}
            {r.pi && <div className="el-dl"><dt>PI</dt><dd className="el-stack">{r.pi.map(x => <PopLink key={x.no} kind="pi" no={x.no} project={r.project}><b>{x.no}</b>{x.status && ` · ${x.status}`}</PopLink>)}</dd></div>}
          </dl>
        )}
        {editing && <Fields f={f} set={set} edit minDay={minDay} />}
        <div className="el-actions">
          {canEdit && !editing && <button className="el-btn primary" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</button>}
          {editing && <button className="el-btn primary" disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="spin" size={15} />} Save changes</button>}
          {editing && <button className="el-btn" disabled={busy} onClick={() => { setEditing(false); setF(formOf(r)); setErr(null) }}>Cancel</button>}
          {canDelete && !editing && <button className="el-btn danger" disabled={busy} onClick={() => setAsk(true)}><Trash2 size={15} /> Delete</button>}
        </div>
        {err && <p className="el-err" ref={errRef}>{err}</p>}
      </div>
      {ask && (
        <div className="el-ask-back" onClick={e => e.stopPropagation()}>
          <div className="el-ask" role="alertdialog" aria-modal="true">
            <b>Delete {r.cel_no}?</b>
            <p>{[r.name, r.customer, r.equipment].filter(Boolean).join(' · ')}</p>
            <p>This cannot be undone.</p>
            <div className="el-actions">
              <button className="el-btn danger" disabled={busy} onClick={() => void del()}>{busy && <Loader2 className="spin" size={15} />} Delete</button>
              <button className="el-btn" disabled={busy} onClick={() => setAsk(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Message({ text, onOk }: { text: string; onOk: () => void }) {
  return (
    <div className="el-ask-back">
      <div className="el-ask" role="alertdialog" aria-modal="true">
        <b>{text}</b>
        <div className="el-actions"><button className="el-btn primary" onClick={onOk} autoFocus>OK</button></div>
      </div>
    </div>
  )
}
