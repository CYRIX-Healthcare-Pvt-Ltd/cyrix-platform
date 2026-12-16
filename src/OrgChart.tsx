import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, ChevronRight, ClipboardCheck, Loader2, LocateFixed, Network, Search, Users, X } from 'lucide-react'
import ThemeToggle from './ThemeToggle'
import { initialsOf } from './Avatar'
import { supabase } from './lib/supabase'
import { local } from './lib/storage'
import './org.css'

/**
 * app.cyrix.in/org — the whole organisation, drawn from the employee rows HR keeps (the user, 2 Dec: "build and
 * auto maintain an Org Chart ... it should also update as HR make changes"; "only the chart and search part";
 * "not as a new tile ... somewhere else like an easter egg").
 *
 * Nothing is stored here or copied anywhere: org_roster() (KPI 0328) reads employees live on every visit, so a
 * new joiner, a changed manager or a new designation shows the next time somebody opens the page.
 *
 * The layout follows the reference the user liked: one person in focus, the chain above them up to the top, and
 * their direct team below as a grid of cards, each with its own "View Team". Search jumps to anyone by name,
 * code, designation or location. The person in focus is in the address (/org?e=E1234), so a link can be shared
 * and the browser's Back walks back up the path.
 *
 * Reached by the address, or by tapping the red dot of the portal's "Cyra." mark five times quickly.
 */

interface Row {
  id: string; ecode: string; full_name: string; designation: string | null; department: string | null
  function_name: string | null; location: string | null; manager_id: string | null; has_photo: boolean
  photo_at?: number | null
  work_email?: string | null
}
interface Person extends Row { kids: Person[]; total: number; parent: Person | null }

const TOP = '__top__'

/*
 * Fast every time (the user, 2 Dec: "make sure this doesn't take a lot of time to load every time"). The last tree
 * and the photos already seen are kept on this device, so the chart draws at once from them and then quietly
 * swaps in the fresh copy from org_roster() (~14 ms in the database, ~70 KB). HR's edits still show on the same
 * visit, a moment after the page opens. Each kept photo carries the upload time it was fetched at (photo_at), and
 * is fetched again when the roster shows a newer one (the user, 8 Dec: a new profile photo did not reach the chart,
 * because v1 kept a photo forever once seen). A removed photo falls back to initials at once.
 */
const TREE_KEY = 'cyra.org.tree.v3'
const FACE_KEY = 'cyra.org.faces.v2'
type Kept = Record<string, { at: number; url: string }>
const FACE_BUDGET = 1_500_000 // characters of data URLs kept on the device, about 1.5 MB
function readJson<T>(key: string): T | null {
  try { const v = local.getItem(key); return v ? (JSON.parse(v) as T) : null } catch { return null }
}
function writeJson(key: string, v: unknown) {
  try { local.setItem(key, JSON.stringify(v)) } catch { /* full or blocked: the page still works, just not cached */ }
}
function keepFaces(all: Kept) {
  let used = 0
  const kept: Kept = {}
  // Newest last in insertion order, so keep from the end until the budget is spent.
  for (const [id, f] of Object.entries(all).reverse()) {
    if (used + f.url.length > FACE_BUDGET) break
    used += f.url.length; kept[id] = f
  }
  writeJson(FACE_KEY, kept)
}

// A soft colour per department, so the initials circles group by team at a glance (as the reference's pastels).
const TINTS = ['#e0f2fe', '#fce7f3', '#ede9fe', '#dcfce7', '#fef3c7', '#ffe4e6', '#e0e7ff', '#ccfbf1', '#f3e8ff', '#fae8ff']
const INKS = ['#0369a1', '#be185d', '#6d28d9', '#15803d', '#b45309', '#be123c', '#4338ca', '#0f766e', '#7e22ce', '#a21caf']
function tintOf(key: string | null) {
  let h = 0
  for (const ch of key ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % TINTS.length
}

function build(rows: Row[]) {
  const byId = new Map<string, Person>()
  for (const r of rows) byId.set(r.id, { ...r, kids: [], total: 0, parent: null })
  const tops: Person[] = []
  for (const p of byId.values()) {
    const m = p.manager_id ? byId.get(p.manager_id) : undefined
    if (m) { p.parent = m; m.kids.push(p) } else tops.push(p)
  }
  const byName = (a: Person, b: Person) => b.kids.length - a.kids.length || a.full_name.localeCompare(b.full_name)
  // Totals bottom-up, without recursion (a chain can be deep) and safe against a loop in the data.
  const order: Person[] = []
  const seen = new Set<Person>()
  const stack = [...tops]
  while (stack.length) {
    const p = stack.pop()!
    if (seen.has(p)) continue
    seen.add(p); order.push(p)
    p.kids.sort(byName)
    stack.push(...p.kids)
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const p = order[i]
    p.total = p.kids.reduce((n, k) => n + 1 + k.total, 0)
  }
  tops.sort(byName)
  const byCode = new Map<string, Person>()
  for (const p of byId.values()) byCode.set(p.ecode.toUpperCase(), p)
  return { byId, byCode, tops, people: order }
}

function readFocus() {
  return new URLSearchParams(window.location.search).get('e')?.toUpperCase() ?? TOP
}

export default function OrgChart() {
  const [rows, setRows] = useState<Row[] | null>(() => readJson<Row[]>(TREE_KEY))
  const [err, setErr] = useState<string | null>(null)
  const [focus, setFocus] = useState<string>(readFocus)
  const [kept, setKept] = useState<Kept>(() => readJson<Kept>(FACE_KEY) ?? {})
  // id:photo_at pairs already asked for on this visit, so a version is fetched once.
  const asked = useRef(new Set<string>())

  // On opening, and again whenever the tab comes back into view, so a page left open all day still follows HR.
  useEffect(() => {
    let alive = true
    const load = () => supabase.rpc('org_roster').then(({ data, error }) => {
      if (!alive) return
      if (error) { setErr(error.message); return }
      const fresh = (data ?? []) as Row[]
      writeJson(TREE_KEY, fresh)
      // Same as what is on screen: keep the old object so nothing redraws.
      setRows(r => (r && JSON.stringify(r) === JSON.stringify(fresh) ? r : fresh))
    })
    void load()
    const back = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', back)
    return () => { alive = false; document.removeEventListener('visibilitychange', back) }
  }, [])

  useEffect(() => {
    const pop = () => setFocus(readFocus())
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])

  const org = useMemo(() => (rows ? build(rows) : null), [rows])
  // The photo shown for each person: a kept one, while they still have a photo at all. An older kept photo stays
  // on screen for the moment its replacement takes to arrive.
  const faces = useMemo(() => {
    const out: Record<string, string> = {}
    for (const [id, f] of Object.entries(kept)) if (org?.byId.get(id)?.has_photo) out[id] = f.url
    return out
  }, [kept, org])

  const go = useCallback((code: string) => {
    setFocus(code)
    const url = code === TOP ? '/org' : `/org?e=${encodeURIComponent(code)}`
    window.history.pushState(null, '', url)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const me = focus === TOP ? null : org?.byCode.get(focus) ?? null
  const chain = useMemo(() => {
    const up: Person[] = []
    for (let p = me?.parent ?? null; p && up.length < 40; p = p.parent) up.unshift(p)
    return up
  }, [me])
  const team = me ? me.kids : org?.tops ?? []

  const viewer = useViewer()
  // Department and place narrow the whole organisation to a list (the reference's two dropdowns).
  const [dept, setDept] = useState('')
  const [place, setPlace] = useState('')
  const [checking, setChecking] = useState(false)
  // The span-of-control limit the Data check flags against. Joy's rule is 10 direct reports (the user, 15 Dec);
  // the picker lets HR look at the worst cases first. Remembered on this device.
  const [limit, setLimit] = useState<number>(() => {
    try { const v = Number(local.getItem(LIMIT_KEY)); return SPANS.includes(v) ? v : SPAN_RULE } catch { return SPAN_RULE }
  })
  const pickLimit = (v: number) => { setLimit(v); try { local.setItem(LIMIT_KEY, String(v)) } catch { /* fine */ } }
  const choices = useMemo(() => {
    const d = new Set<string>(), l = new Set<string>()
    for (const p of org?.people ?? []) { if (p.department) d.add(p.department); if (p.location) l.add(p.location) }
    return { depts: [...d].sort(), places: [...l].sort() }
  }, [org])
  const filtered = useMemo(() => {
    if (!org || (!dept && !place)) return null
    return org.people.filter(p => (!dept || p.department === dept) && (!place || p.location === place))
      .sort((a, b) => b.total - a.total || a.full_name.localeCompare(b.full_name))
  }, [org, dept, place])
  const checks = useMemo(() => (org && viewer.canCheck ? dataChecks(org.people, limit) : null), [org, viewer.canCheck, limit])
  const listing = checking && checks ? null : filtered
  const jump = (p: Person) => { setDept(''); setPlace(''); setChecking(false); go(p.ecode.toUpperCase()) }
  const shown = useMemo(() => {
    if (checking && checks) return checks.flatMap(c => c.people).slice(0, 60)
    if (listing) return listing.slice(0, 60)
    return [...chain, ...(me ? [me] : []), ...team]
  }, [checking, checks, listing, chain, me, team])

  // Photos for the cards on screen only, so the tree itself stays a few KB.
  useEffect(() => {
    const stale = shown.filter(p => p.has_photo && kept[p.id]?.at !== (p.photo_at ?? 0) && !asked.current.has(`${p.id}:${p.photo_at ?? 0}`)).slice(0, 60)
    if (!stale.length) return
    const at = new Map(stale.map(p => [p.id, p.photo_at ?? 0]))
    stale.forEach(p => asked.current.add(`${p.id}:${p.photo_at ?? 0}`))
    supabase.rpc('org_faces', { p_ids: [...at.keys()] }).then(({ data }) => {
      if (!data?.length) return
      setKept(k => {
        const n = { ...k }
        // Re-inserted at the end, so the budget in keepFaces drops the oldest first.
        for (const r of data as { id: string; avatar: string }[]) { delete n[r.id]; n[r.id] = { at: at.get(r.id) ?? 0, url: r.avatar } }
        keepFaces(n)
        return n
      })
    })
  }, [shown, kept])

  useEffect(() => { document.title = me ? `${me.full_name} · Org chart` : 'Org chart · Cyra' }, [me])

  return (
    <div className="org">
      <header className="org-bar">
        <a className="icon-btn" href="/" aria-label="Back to the portal"><ArrowLeft size={18} /></a>
        <div className="org-title">
          <Network size={18} aria-hidden />
          <span>Organisation</span>
          {org && <span className="org-count">{org.people.length.toLocaleString('en-IN')} people</span>}
        </div>
        <ThemeToggle />
      </header>

      <main className="org-main">
        <div className="org-tools">
          {org && <Finder people={org.people} onPick={jump} />}
          {org && (
            <div className="org-filters">
              <select value={dept} onChange={e => setDept(e.target.value)} aria-label="Department">
                <option value="">All departments</option>
                {choices.depts.map(d => <option key={d}>{d}</option>)}
              </select>
              <select value={place} onChange={e => setPlace(e.target.value)} aria-label="Location">
                <option value="">All locations</option>
                {choices.places.map(d => <option key={d}>{d}</option>)}
              </select>
              {viewer.ecode && org.byCode.has(viewer.ecode) && (
                <button className="org-chip" onClick={() => jump(org.byCode.get(viewer.ecode!)!)} title="Show me on the chart">
                  <LocateFixed size={15} /> Me
                </button>
              )}
              {checks && (
                <button className={checking ? 'org-chip on' : 'org-chip'} onClick={() => setChecking(v => !v)} title="Gaps in the HR records (HR and admins only)">
                  <ClipboardCheck size={15} /> Data check <span>{checks.reduce((n, c) => n + c.people.length, 0)}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {org && checking && checks && (
          <div className="org-lists">
            <p className="org-list-lead">Records HR may want to fix. They change here as soon as the employee rows are corrected.</p>
            {checks.filter(c => c.people.length > 0 || c.key === 'big').map(c => (
              <section className="org-team" key={c.key}>
                <h2 className="org-team-head">
                  {c.key === 'big' ? (
                    <>More than
                      <select className="org-limit" value={limit} onChange={e => pickLimit(Number(e.target.value))} aria-label="Direct reports limit">
                        {SPANS.map(n => <option key={n} value={n}>{n}{n === SPAN_RULE ? ' (rule)' : ''}</option>)}
                      </select>
                      direct reports</>
                  ) : c.title}
                  <span>{c.people.length}</span>
                </h2>
                <p className="org-list-why">{c.why}</p>
                {c.people.length === 0
                  ? <p className="org-note org-note-small">No manager is over {limit}.</p>
                  : <div className="org-grid">{c.people.map(p => <Card key={p.id} p={p} src={faces[p.id]} jump onTeam={() => jump(p)} />)}</div>}
              </section>
            ))}
            {checks.some(c => c.people.length === 0 && c.key !== 'big') && (
              <p className="org-list-lead">All clear: {checks.filter(c => c.people.length === 0 && c.key !== 'big').map(c => c.title.toLowerCase()).join(', ')}.</p>
            )}
          </div>
        )}

        {org && listing && (
          <div className="org-lists">
            <section className="org-team">
              <h2 className="org-team-head">
                {[dept, place].filter(Boolean).join(' · ')}<span>{listing.length}</span>
                <button className="org-link org-clear" onClick={() => { setDept(''); setPlace('') }}><X size={13} /> Clear</button>
              </h2>
              {listing.length === 0
                ? <p className="org-note org-note-small">No one matches both.</p>
                : <div className="org-grid">{listing.map(p => <Card key={p.id} p={p} src={faces[p.id]} jump onTeam={() => jump(p)} />)}</div>}
            </section>
          </div>
        )}

        {err && !org && <p className="org-note">The chart could not load: {err}</p>}
        {!org && !err && <p className="org-note"><Loader2 className="spin" size={18} /> Loading the organisation…</p>}

        {org && !listing && !(checking && checks) && (
          <div className="org-canvas">
            {focus !== TOP && (
              <button className="org-top" onClick={() => go(TOP)}><ArrowUp size={14} /> Back to Top</button>
            )}
            {focus !== TOP && !me && <p className="org-note">Nobody on the chart has the code {focus}.</p>}

            {/* The chain above the person in focus, small, one under another. */}
            {chain.map(p => (
              <div className="org-step" key={p.id}>
                <button className="org-mini" onClick={() => go(p.ecode.toUpperCase())}>
                  <Face p={p} src={faces[p.id]} size="sm" />
                  <span className="org-mini-text">
                    <b>{p.full_name}</b>
                    <span>{p.designation ?? '—'}</span>
                  </span>
                </button>
              </div>
            ))}

            {me ? (
              <div className="org-step">
                <Card p={me} src={faces[me.id]} focus onTeam={() => {}} />
              </div>
            ) : (
              <div className="org-step">
                <div className="org-company">
                  <span className="org-company-mark">C</span>
                  <span><b>Cyrix Healthcare</b><span>{org.tops.length} at the top · {org.people.length.toLocaleString('en-IN')} people</span></span>
                </div>
              </div>
            )}

            {team.length > 0 && (
              /* The whole team hangs from one line, in one box (the user, 2 Dec: a line down every column read as
                 people reporting to the card above them). The grid takes as many cards a row as the screen fits. */
              <section className="org-team" aria-label={me ? `${me.full_name}'s team` : 'Top of the organisation'}>
                <h2 className="org-team-head">
                  {me ? <>Reports to {me.full_name.split(/\s+/)[0]}</> : <>Top of the organisation</>}
                  <span>{team.length}</span>
                </h2>
                <div className="org-grid">
                  {team.map(p => <Card key={p.id} p={p} src={faces[p.id]} onTeam={() => go(p.ecode.toUpperCase())} />)}
                </div>
              </section>
            )}
            {me && team.length === 0 && <p className="org-note org-note-small">No one reports to {me.full_name.split(/\s+/)[0]}.</p>}
          </div>
        )}
      </main>
    </div>
  )
}

function Face({ p, src, size }: { p: Person; src?: string; size?: 'sm' | 'lg' }) {
  const t = tintOf(p.department ?? p.function_name)
  const cls = `org-face ${size ? `org-face-${size}` : ''}`
  if (src) return <img className={cls} src={src} alt="" loading="lazy" draggable={false} />
  return <span className={cls} style={{ background: TINTS[t], color: INKS[t] }} aria-hidden>{initialsOf(p.full_name)}</span>
}

function Card({ p, src, focus, jump, onTeam }: { p: Person; src?: string; focus?: boolean; jump?: boolean; onTeam: () => void }) {
  const [info, setInfo] = useState(false)
  // The office number is asked for one person when their Details opens (KPI 0323), never in bulk.
  const [phone, setPhone] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!info || phone !== undefined) return
    let alive = true
    supabase.rpc('org_contact', { p_id: p.id }).then(({ data }) => {
      if (alive) setPhone((data as { official_phone: string | null }[] | null)?.[0]?.official_phone ?? null)
    })
    return () => { alive = false }
  }, [info, phone, p.id])
  return (
    <article className={focus ? 'org-card org-card-focus' : 'org-card'}>
      <div className="org-card-head">
        <Face p={p} src={src} size={focus ? 'lg' : undefined} />
        <div className="org-card-text">
          <b>{p.full_name}</b>
          <span>{p.designation ?? '—'}</span>
          <small>{p.location ?? ''}</small>
        </div>
        {/* Counts only for somebody with a team; a row of zeros on every engineer's card is noise. */}
        {p.kids.length > 0 && <div className="org-stats">
          <span className="org-stat org-stat-direct" title="Report directly">
            <b>{p.kids.length}</b><Users size={12} aria-label="direct reports" />
          </span>
          <span className="org-stat org-stat-all" title="Whole team, every level">
            <b>{p.total}</b><Network size={12} aria-label="whole team" />
          </span>
        </div>}
      </div>
      {info && (
        <dl className="org-info">
          <dt>Code</dt><dd>{p.ecode}</dd>
          <dt>Department</dt><dd>{p.department ?? '—'}</dd>
          <dt>Function</dt><dd>{p.function_name ?? '—'}</dd>
          <dt>Location</dt><dd>{p.location ?? '—'}</dd>
          <dt>Email</dt><dd>{p.work_email ? <a href={`mailto:${p.work_email}`}>{p.work_email}</a> : '—'}</dd>
          <dt>Office no.</dt><dd>{phone === undefined ? '…' : phone ? <a href={`tel:${phone.replace(/[^0-9+]/g, '')}`}>{phone}</a> : '—'}</dd>
          <dt>Reports to</dt><dd>{p.parent ? p.parent.full_name : '—'}</dd>
        </dl>
      )}
      <footer className="org-card-foot">
        {jump
          ? <button className="org-link" onClick={onTeam}><Network size={13} /> Show in chart</button>
          : !focus && p.kids.length > 0
          ? <button className="org-link" onClick={onTeam}><Users size={13} /> View Team ({p.kids.length})</button>
          : <span className="org-foot-note">{focus ? `${p.kids.length} direct · ${p.total} in the whole team` : ''}</span>}
        <button className="org-link org-link-quiet" onClick={() => setInfo(v => !v)}>{info ? 'Less' : 'Details'}</button>
      </footer>
    </article>
  )
}

function Finder({ people, onPick }: { people: Person[]; onPick: (p: Person) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const box = useRef<HTMLInputElement>(null)

  // "/" jumps to the search box, as on most sites.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); box.current?.focus() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const scored: { p: Person; s: number }[] = []
    for (const p of people) {
      const name = p.full_name.toLowerCase()
      const hay = `${name} ${p.ecode.toLowerCase()} ${(p.designation ?? '').toLowerCase()} ${(p.location ?? '').toLowerCase()} ${(p.department ?? '').toLowerCase()} ${p.work_email ?? ''}`
      if (!words.every(w => hay.includes(w))) continue
      const s = p.ecode.toLowerCase() === words[0] ? 0 : name.startsWith(words[0]) ? 1 : name.includes(` ${words[0]}`) ? 2 : 3
      scored.push({ p, s })
    }
    return scored.sort((a, b) => a.s - b.s || a.p.full_name.localeCompare(b.p.full_name)).slice(0, 8).map(x => x.p)
  }, [q, people])

  const pick = (p: Person) => { onPick(p); setQ(''); setOpen(false); box.current?.blur() }

  return (
    <div className="org-search">
      <input
        ref={box}
        value={q}
        placeholder="Search by name, code, role, place or email"
        aria-label="Search the organisation"
        onChange={e => { setQ(e.target.value); setOpen(true); setAt(0) }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(i + 1, hits.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, 0)) }
          else if (e.key === 'Enter' && hits[at]) pick(hits[at])
          else if (e.key === 'Escape') { setQ(''); box.current?.blur() }
        }}
      />
      {q ? <button className="org-search-icon" onClick={() => setQ('')} aria-label="Clear"><X size={16} /></button>
         : <Search className="org-search-icon" size={16} aria-hidden />}
      {open && q.trim() && (
        <ul className="org-hits" role="listbox">
          {hits.length === 0 && <li className="org-hit-none">No one matches “{q.trim()}”.</li>}
          {hits.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === at}>
              <button className={i === at ? 'org-hit on' : 'org-hit'} onMouseDown={e => e.preventDefault()} onClick={() => pick(p)} onMouseEnter={() => setAt(i)}>
                <span className="org-hit-text">
                  <b>{p.full_name}</b>
                  <span>{[p.designation, p.location].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="org-hit-code">{p.ecode}</span>
                <ChevronRight size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* Who is looking: their own code for the Me button, and whether they may see the HR data check
   (HR, SW and IT admins, and the Ops admins). The check only reads what the chart already holds. */
function useViewer() {
  const [v, setV] = useState<{ ecode: string | null; canCheck: boolean }>({ ecode: null, canCheck: false })
  useEffect(() => {
    let alive = true
    ;(async () => {
      const { data: auth } = await supabase.auth.getUser()
      const { data: row } = await supabase.from('employees').select('id, ecode').eq('auth_user_id', auth.user?.id ?? '').maybeSingle()
      if (!alive || !row) return
      const [{ data: roles }, { data: ops }] = await Promise.all([
        supabase.from('user_roles').select('role').eq('employee_id', row.id),
        supabase.rpc('is_ops_admin'),
      ])
      if (!alive) return
      const names = (roles ?? []).map(r => String(r.role))
      setV({ ecode: String(row.ecode).toUpperCase(), canCheck: !!ops || names.some(r => r === 'hr_admin' || r === 'sw_admin' || r === 'it_admin') })
    })()
    return () => { alive = false }
  }, [])
  return v
}

const SPAN_RULE = 10 // Joy: a manager should have at most 10 direct reports
const SPANS = [10, 15, 20, 25]
const LIMIT_KEY = 'cyra.org.spanLimit'
function dataChecks(people: Person[], limit: number) {
  const byName = (a: Person, b: Person) => a.full_name.localeCompare(b.full_name)
  const blank = (v: string | null) => !v || !v.trim()
  return [
    { key: 'nomgr', title: 'No reporting manager', why: 'At the top of the chart but not a director, so the manager is missing or is no longer active.',
      people: people.filter(p => !p.parent && !/director/i.test(p.designation ?? '')).sort(byName) },
    { key: 'big', title: `More than ${limit} direct reports`,
      why: limit === SPAN_RULE ? 'The rule is at most 10 direct reports. Over it, either the team needs another lead or a level of managers is missing in the records.'
        : `Showing only the managers over ${limit}; the rule is ${SPAN_RULE}.`,
      people: people.filter(p => p.kids.length > limit).sort((a, b) => b.kids.length - a.kids.length) },
    { key: 'desig', title: 'No designation', why: 'The card shows a dash where the role should be.', people: people.filter(p => blank(p.designation)).sort(byName) },
    { key: 'dept', title: 'No department', why: 'Left out of the department filter.', people: people.filter(p => blank(p.department)).sort(byName) },
    { key: 'loc', title: 'No location', why: 'Left out of the location filter.', people: people.filter(p => blank(p.location)).sort(byName) },
    { key: 'mail', title: 'No official email', why: 'No @cyrix.in address on the record.', people: people.filter(p => !p.work_email).sort(byName) },
  ]
}
