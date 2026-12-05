/**
 * /api/ops — the half of the Ops page a browser cannot do by itself (KPI 0227; the user, 30 Oct).
 *
 *   GET /api/ops?part=health          ping every app, both databases and the two servers we run ourselves
 *   GET /api/ops?part=deploys&days=N  Vercel production deployments across the team
 *   GET /api/ops?part=changes&days=N  commits across the repos, newest first
 *   GET /api/ops?part=errors&days=N   CYRA's app_error, grouped by message
 *   GET /api/ops?part=ai&days=N       CYRA's metered AI usage and cost
 *   GET /api/ops?part=upstream        Supabase's own status feed (status.supabase.com/feed.atom): incidents of the
 *                                     last 14 days, with the ones that touch our region (ap-south-1) marked
 *   GET /api/ops?part=infra&days=N    where things run, this function's round trip to the database, and, when
 *                                     their keys are set, Supabase's request counts and Vercel Web Analytics, and
 *                                     the compute each host is on (Vercel plan and function size, Supabase compute, Render plan)
 *
 * Usage figures from the shared database do not come through here: the page asks ops_overview() with its own
 * session, and the database refuses anyone who is not an Ops admin.
 *
 * Who may call: whoever is_ops_admin() says yes to, asked with the caller's own token and the public anon key.
 * So the database decides, as it does for the page, and this function holds no key to the shared database at all.
 *
 * The keys it does hold are read from the environment, used, and never returned, logged or echoed in an error:
 *   VERCEL_TOKEN (+ VERCEL_TEAM_ID)  a read-only token for team cyrix4
 *   GITHUB_TOKEN                     a fine-grained, read-only (contents + metadata) token for the repos
 *   CYRA_SUPABASE_URL, CYRA_SERVICE_KEY  CYRA's own project, read with Accept-Profile: cyra_v2
 *   SUPABASE_REGION                  optional: the shared database's region for the status feed (default ap-south-1, Mumbai)
 *   SUPABASE_ACCESS_TOKEN            optional: a Supabase account token, for the project's region, request counts and
 *                                    both projects' compute size
 *   RENDER_API_KEY                   optional: a Render API key, for the Cyra engine's plan and region
 * A part whose key is missing answers { configured: false } rather than failing, so the page can say so.
 *
 * Every answer is counts, names of apps and commit messages. No ticket, score, prompt or stack trace leaves here.
 */

const SHARED_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
const SHARED_ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
const CYRA_URL = process.env.CYRA_SUPABASE_URL || ''
const CYRA_KEY = process.env.CYRA_SERVICE_KEY || ''
const VERCEL_TOKEN = process.env.VERCEL_TOKEN || ''
const VERCEL_TEAM = process.env.VERCEL_TEAM_ID || 'team_yvvPM8g0ikIafJ2RCnZGMga3'
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || ''
const SUPABASE_TOKEN = process.env.SUPABASE_ACCESS_TOKEN || ''
const RENDER_KEY = process.env.RENDER_API_KEY || ''
const SHARED_REF = (SHARED_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/) ?? [])[1] ?? ''
// Vercel project per app, for Web Analytics. Workplace was cyrix-inventory until it was renamed.
const VERCEL_PROJECTS = { portal: 'cyrix-platform', kpi: 'cyrix-kpi', spare: 'cyrix-spare-mapping', bemmp: 'cyrix-bemmp-dashboard',
  revive: 'cyrix-revive-lab', travel: 'cyrix-travel', tasks: 'cyrix-task', workplace: 'cyrix-workplace', projects: 'cyrix-projects', cyra: 'cyrix-cyra' }
const ORG = 'CYRIX-Healthcare-Pvt-Ltd'
const REPOS = (process.env.OPS_REPOS ||
  'cyrix-platform,Cyrix-KPI,Cyrix-Spare-Mapping,Cyrix-Bemmp-Dashboard,Cyrix-Revive-Lab,cyrix-travel,cyrix-task,Cyrix-Workplace,Cyrix-Projects,Cyrix-Cyra,Cyrix-Pulse')
  .split(',').map(s => s.trim()).filter(Boolean)

/**
 * What "up" means for each thing we run. A Vercel module is up when its own deployment answers its own path —
 * asked directly, not through app.cyrix.in, so a broken rewrite and a broken app read as different rows.
 * CYRA's engine is on Render's free plan and sleeps, so it gets longer before it counts as down.
 */
const TARGETS = [
  { id: 'portal', name: 'Portal', group: 'Vercel', url: 'https://app.cyrix.in/' },
  { id: 'kpi', name: 'KPI', group: 'Vercel', url: 'https://cyrix-kpi.vercel.app/kpi/' },
  { id: 'spare', name: 'Spare Mapping', group: 'Vercel', url: 'https://cyrix-spare-mapping.vercel.app/spare/' },
  { id: 'bemmp', name: 'BEMMP Dashboard', group: 'Vercel', url: 'https://cyrix-bemmp-dashboard.vercel.app/bemmp/' },
  { id: 'revive', name: 'Revive Lab', group: 'Vercel', url: 'https://cyrix-revive-lab.vercel.app/revive/' },
  { id: 'travel', name: 'Travel Expense', group: 'Vercel', url: 'https://cyrix-travel.vercel.app/travel/' },
  { id: 'tasks', name: 'My Task', group: 'Vercel', url: 'https://cyrix-task.vercel.app/tasks/' },
  { id: 'workplace', name: 'Workplace', group: 'Vercel', url: 'https://cyrix-workplace.vercel.app/workplace/' },
  { id: 'projects', name: 'Projects', group: 'Vercel', url: 'https://cyrix-projects.vercel.app/projects/' },
  { id: 'cyra', name: 'Cyra Assist', group: 'Vercel', url: 'https://cyrix-cyra.vercel.app/cyra/' },
  { id: 'cyra-engine', name: 'Cyra engine', group: 'Render', url: 'https://cyra-diagnostic-chat-1.onrender.com/api/health', timeout: 25_000 },
  { id: 'pulse', name: 'Pulse API', group: 'cyrix-svc01', url: 'https://pulse.cyrix.in/pulse/api/health' },
  { id: 'db-shared', name: 'Shared database', group: 'Supabase', url: `${SHARED_URL}/auth/v1/health`, key: SHARED_ANON },
  ...(CYRA_URL ? [{ id: 'db-cyra', name: 'Cyra database', group: 'Supabase', url: `${CYRA_URL}/auth/v1/health`, key: CYRA_KEY }] : []),
]

function send(res, status, body) {
  res.status(status)
  res.setHeader('Content-Type', 'application/json')
  // Per person and changing by the minute: nothing between here and the browser may keep a copy.
  res.setHeader('Cache-Control', 'private, no-store')
  res.send(JSON.stringify(body))
}

async function timed(url, init = {}, ms = 10_000) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctl.signal })
  } finally {
    clearTimeout(t)
  }
}

/** Yes only when the shared database says this token belongs to an Ops admin. Anything else is no. */
async function isOpsAdmin(req) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer ') || !SHARED_URL || !SHARED_ANON) return false
  try {
    const r = await timed(`${SHARED_URL}/rest/v1/rpc/is_ops_admin`, {
      method: 'POST',
      headers: { apikey: SHARED_ANON, Authorization: header, 'Content-Type': 'application/json' },
      body: '{}',
    }, 8_000)
    return r.ok && (await r.json()) === true
  } catch {
    return false
  }
}

const sinceDays = days => new Date(Date.now() - days * 86_400_000)

/* ---- parts --------------------------------------------------------------------------------------------- */

async function health() {
  const checked = await Promise.all(TARGETS.map(async t => {
    const started = Date.now()
    try {
      // A page answering 4xx is still up (a login wall, a missing index). A database health check is not: a 401
      // there means our key is wrong, which is exactly what this row exists to catch.
      const r = await timed(t.url, {
        headers: t.key ? { apikey: t.key } : {},
        redirect: 'follow',
      }, t.timeout ?? 10_000)
      return { id: t.id, name: t.name, group: t.group, ok: r.status < (t.key ? 400 : 500), status: r.status, ms: Date.now() - started }
    } catch (e) {
      const timeout = e?.name === 'AbortError'
      return { id: t.id, name: t.name, group: t.group, ok: false, status: null, ms: Date.now() - started,
               problem: timeout ? 'No answer in time' : 'Could not connect' }
    }
  }))
  return { configured: true, at: new Date().toISOString(), checks: checked }
}

async function deploys(days) {
  if (!VERCEL_TOKEN) return { configured: false }
  const q = new URLSearchParams({ teamId: VERCEL_TEAM, target: 'production', limit: '100',
                                  since: String(sinceDays(days).getTime()) })
  const r = await timed(`https://api.vercel.com/v6/deployments?${q}`, { headers: { Authorization: `Bearer ${VERCEL_TOKEN}` } })
  if (!r.ok) return { configured: true, failed: `Vercel answered ${r.status}` }
  const body = await r.json()
  return {
    configured: true,
    deploys: (body.deployments ?? []).map(d => ({
      project: d.name,
      state: d.state ?? d.readyState,
      at: new Date(d.created ?? d.createdAt).toISOString(),
      message: (d.meta?.githubCommitMessage ?? '').split('\n')[0].slice(0, 200),
      sha: (d.meta?.githubCommitSha ?? '').slice(0, 7),
      author: d.meta?.githubCommitAuthorLogin ?? d.creator?.username ?? null,
    })),
  }
}

async function changes(days) {
  if (!GITHUB_TOKEN) return { configured: false }
  const since = sinceDays(days).toISOString()
  const perRepo = await Promise.all(REPOS.map(async repo => {
    try {
      const r = await timed(`https://api.github.com/repos/${ORG}/${repo}/commits?since=${since}&per_page=50`, {
        headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json',
                   'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'cyrix-ops' },
      })
      if (!r.ok) return { repo, failed: r.status, commits: [] }
      const list = await r.json()
      return {
        repo,
        commits: list.map(c => ({
          repo,
          sha: c.sha.slice(0, 7),
          at: c.commit?.committer?.date ?? c.commit?.author?.date,
          message: (c.commit?.message ?? '').split('\n')[0].slice(0, 200),
          author: c.author?.login ?? c.commit?.author?.name ?? null,
          url: c.html_url,
        })),
      }
    } catch {
      return { repo, failed: 'unreachable', commits: [] }
    }
  }))
  return {
    configured: true,
    repos: perRepo.map(p => ({ repo: p.repo, commits: p.commits.length, failed: p.failed ?? null })),
    commits: perRepo.flatMap(p => p.commits).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')).slice(0, 200),
  }
}

async function cyra(table, query) {
  const r = await timed(`${CYRA_URL}/rest/v1/${table}?${query}`, {
    headers: { apikey: CYRA_KEY, Authorization: `Bearer ${CYRA_KEY}`, 'Accept-Profile': 'cyra_v2' },
  })
  if (!r.ok) throw new Error(`Cyra database answered ${r.status}`)
  return r.json()
}

/**
 * Every row, not just the first page. PostgREST hands back at most 1,000 rows a request whatever `limit` says, so a
 * 30-day llm_usage read (1,696 rows on 20 Nov 2026) silently lost its newest days and the AI cost chart went blank
 * where the 7-day view showed spend. Pages with Range until a short page comes back. `order` must be unique.
 */
async function cyraAll(table, query, max = 20_000) {
  const PAGE = 1000
  const out = []
  for (let from = 0; from < max; from += PAGE) {
    const r = await timed(`${CYRA_URL}/rest/v1/${table}?${query}`, {
      headers: { apikey: CYRA_KEY, Authorization: `Bearer ${CYRA_KEY}`, 'Accept-Profile': 'cyra_v2',
                 'Range-Unit': 'items', Range: `${from}-${from + PAGE - 1}` },
    })
    if (!r.ok && r.status !== 206) throw new Error(`Cyra database answered ${r.status}`)
    const rows = await r.json()
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

async function errors(days) {
  if (!CYRA_URL || !CYRA_KEY) return { configured: false }
  const rows = await cyraAll('app_error',
    `select=source,route,status,kind,message,created_at&created_at=gte.${sinceDays(days).toISOString()}&order=created_at.desc,id.desc`, 5000)
  const groups = new Map()
  const byDay = new Map()
  for (const e of rows) {
    const message = (e.message ?? '').replace(/\s+/g, ' ').slice(0, 160)
    const key = `${e.source}|${e.kind}|${message}`
    const g = groups.get(key) ?? { app: 'cyra', source: e.source, kind: e.kind, message, routes: new Set(), count: 0,
                                   last: e.created_at, statuses: new Set() }
    g.count++
    if (e.route) g.routes.add(e.route)
    if (e.status) g.statuses.add(e.status)
    groups.set(key, g)
    // India days, as the page and ops_overview() count them.
    const day = new Date(e.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    byDay.set(day, (byDay.get(day) ?? 0) + 1)
  }
  return {
    configured: true,
    total: rows.length,
    truncated: rows.length === 5000,
    by_day: [...byDay].map(([day, n]) => ({ day, errors: n })).sort((a, b) => a.day.localeCompare(b.day)),
    groups: [...groups.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 50)
      .map(g => ({ ...g, routes: [...g.routes].slice(0, 5), statuses: [...g.statuses] })),
  }
}

/**
 * Sarvam AI (Cyra's voice: bulbul TTS, saaras/saarika STT) is metered in cyra_v2.llm_usage by characters, and
 * CYRA's price table prices tokens only, so those rows arrive with est_cost null. They are priced here instead,
 * from sarvam.ai's pay-as-you-go list (docs.sarvam.ai/api/getting-started/pricing, read 19 Nov 2026, GST extra):
 *   text to speech  ₹3.00 per 1,000 characters (exact: the engine counts the characters it sends)
 *   speech to text  ₹0.49 per minute of audio. The engine does not know the clip's length, only the transcript's
 *                   characters, so minutes are estimated at ~840 transcript characters per minute of speech.
 *                   That is an estimate, and the page says so.
 */
const USD_INR = Number(process.env.OPS_USD_INR) || 94.5
const SARVAM = [
  { re: /^bulbul/i, kind: 'tts', inrPerChar: 3.0 / 1000 },
  { re: /^(saaras|saarika)/i, kind: 'stt', inrPerChar: 0.49 / 840 },
]
const sarvamOf = model => SARVAM.find(p => p.re.test(model ?? ''))

async function ai(days) {
  if (!CYRA_URL || !CYRA_KEY) return { configured: false }
  const since = sinceDays(days).toISOString().slice(0, 10)
  const rows = await cyraAll('llm_usage',
    `select=day,route,model,unit_kind,prompt_tokens,completion_tokens,cached_tokens,units,calls,est_cost&day=gte.${since}&order=day.desc,user_key,route,model`)
  const add = (map, key, r) => {
    const a = map.get(key) ?? { key, calls: 0, cost: 0, tokens: 0 }
    a.calls += r.calls ?? 0
    a.cost += Number(r.est_cost ?? 0)
    a.tokens += Number(r.prompt_tokens ?? 0) + Number(r.completion_tokens ?? 0)
    map.set(key, a)
  }
  const sarvam = { tts: { calls: 0, chars: 0, inr: 0 }, stt: { calls: 0, chars: 0, inr: 0 } }
  for (const r of rows) {
    const p = r.est_cost == null && r.unit_kind === 'chars' ? sarvamOf(r.model) : null
    if (!p) continue
    const inr = Number(r.units ?? 0) * p.inrPerChar
    sarvam[p.kind].calls += r.calls ?? 0
    sarvam[p.kind].chars += Number(r.units ?? 0)
    sarvam[p.kind].inr += inr
    r.est_cost = inr / USD_INR
  }
  const byDay = new Map(), byModel = new Map(), byRoute = new Map()
  for (const r of rows) {
    add(byDay, r.day, r)
    add(byModel, r.model, r)
    add(byRoute, r.route, r)
  }
  const sorted = m => [...m.values()].sort((a, b) => b.cost - a.cost)
  return {
    configured: true,
    // Only CYRA meters its calls today. Pulse's AI chat and BEMMP's assistant are Phase 2.
    metered: ['cyra'],
    unmetered: ['pulse', 'bemmp'],
    cost: sorted(byDay).reduce((s, d) => s + d.cost, 0),
    calls: rows.reduce((s, r) => s + (r.calls ?? 0), 0),
    by_day: [...byDay.values()].sort((a, b) => a.key.localeCompare(b.key)),
    by_model: sorted(byModel),
    by_route: sorted(byRoute).slice(0, 15),
    sarvam,
  }
}

/**
 * Where everything runs and how far apart it is. The database round trip is measured from this function, which runs
 * in Vercel's region and not in India, so the page measures its own from the viewer's browser as well.
 */
/**
 * Supabase's public status feed, so an outage on their side shows up next to ours and the two can be told apart
 * (20 Nov 2026: every app went down for 26 minutes and the feed was quiet, which is how we knew it was our own
 * database). Atom from incident.io; each entry's summary starts "<b>Status: Resolved</b>" and lists the affected
 * components as <li>region (state)</li>. Kept for 10 minutes per warm function, so however many tabs are open the
 * feed is fetched a handful of times an hour.
 */
const UPSTREAM_TTL = 10 * 60_000
// The shared database's region. Mumbai since 21 Nov 2026 (Tokyo before); SUPABASE_REGION overrides, so the
// feed marks the right incidents as ours. The Infrastructure panel reads the region from Supabase's API instead.
const OUR_REGION = process.env.SUPABASE_REGION || 'ap-south-1'
let upstreamCache = null

const unhtml = s => String(s ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim()
const tag = (xml, name) => (xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) ?? [])[1] ?? ''

async function upstream() {
  if (upstreamCache && Date.now() - upstreamCache.at < UPSTREAM_TTL) return upstreamCache.body
  const r = await timed('https://status.supabase.com/feed.atom', { headers: { Accept: 'application/atom+xml' } }, 8_000)
  if (!r.ok) return { failed: `status.supabase.com answered ${r.status}` }
  const xml = await r.text()
  const cutoff = Date.now() - 14 * 86_400_000
  const incidents = []
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1]
    const updated = tag(e, 'updated').trim()
    if (!updated || Date.parse(updated) < cutoff) continue
    const raw = tag(e, 'summary').replace(/<!\[CDATA\[|\]\]>/g, '')
    const status = (raw.match(/<b>\s*Status:\s*([^<(]+)/i) ?? [])[1]?.trim() ?? 'Unknown'
    const components = [...raw.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(x => unhtml(x[1]))
    const title = unhtml(tag(e, 'title'))
    const body = unhtml(raw.replace(/<b>\s*Status:[\s\S]*?<\/b>/i, '').split(/<b>\s*Affected components/i)[0])
    const ours = components.some(c => c.startsWith(OUR_REGION)) || title.includes(OUR_REGION) || /all (supabase )?(projects|regions)/i.test(title)
    incidents.push({
      title, status, updated, ours, components,
      open: !/^(resolved|complete|completed|postmortem)$/i.test(status) && !/^scheduled/i.test(status),
      scheduled: /^scheduled/i.test(status),
      detail: body.length > 220 ? body.slice(0, 220) + '…' : body,
      url: (e.match(/<link[^>]*href="([^"]+)"/) ?? [])[1]?.replace(/([^:])\/\//, '$1/') ?? 'https://status.supabase.com/',
    })
  }
  incidents.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  const body = { checked: new Date().toISOString(), region: OUR_REGION, incidents }
  upstreamCache = { at: Date.now(), body }
  return body
}

async function infra(days) {
  const pings = []
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now()
    try {
      const r = await timed(`${SHARED_URL}/auth/v1/health`, { headers: { apikey: SHARED_ANON } }, 5_000)
      if (r.ok) pings.push(Date.now() - t0)
    } catch { /* counted as missing */ }
  }
  pings.sort((a, b) => a - b)
  const out = {
    configured: true,
    function_region: process.env.VERCEL_REGION || null,
    db_ms: pings.length ? pings[Math.floor(pings.length / 2)] : null,
    supabase: { configured: Boolean(SUPABASE_TOKEN && SHARED_REF) },
    analytics: { configured: Boolean(VERCEL_TOKEN) },
  }

  if (out.supabase.configured) {
    const h = { headers: { Authorization: `Bearer ${SUPABASE_TOKEN}` } }
    try {
      const [p, u] = await Promise.all([
        timed(`https://api.supabase.com/v1/projects/${SHARED_REF}`, h),
        timed(`https://api.supabase.com/v1/projects/${SHARED_REF}/analytics/endpoints/usage.api-counts?interval=7day`, h),
      ])
      if (p.ok) {
        const b = await p.json()
        Object.assign(out.supabase, { region: b.region ?? null, status: b.status ?? null, version: b.database?.version ?? null })
      } else out.supabase.failed = `Supabase answered ${p.status}`
      if (u.ok) {
        const rows = (await u.json())?.result ?? []
        const sum = k => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0)
        out.supabase.requests_7d = { rest: sum('total_rest_requests'), auth: sum('total_auth_requests'),
                                     storage: sum('total_storage_requests'), realtime: sum('total_realtime_requests') }
      }
    } catch {
      out.supabase.failed = 'Could not reach the Supabase API'
    }
  }

  out.compute = await compute()
  if (out.supabase.configured) out.functions = await edgeFunctions()

  if (out.analytics.configured) {
    const since = sinceDays(days).toISOString(), until = new Date().toISOString()
    out.analytics.apps = await Promise.all(Object.entries(VERCEL_PROJECTS).map(async ([app, project]) => {
      const q = new URLSearchParams({ projectId: project, teamId: VERCEL_TEAM, since, until })
      try {
        const r = await timed(`https://api.vercel.com/v1/query/web-analytics/visits/count?${q}`,
                              { headers: { Authorization: `Bearer ${VERCEL_TOKEN}` } }, 8_000)
        const b = await r.json().catch(() => null)
        if (!r.ok) return { app, enabled: false, reason: b?.error?.code === 'web_analytics_not_enabled' ? 'Not enabled' : `Vercel answered ${r.status}` }
        const d = b?.data ?? b ?? {}
        return { app, enabled: true, views: Number(d.total ?? d.pageViews ?? d.count ?? 0), visitors: Number(d.devices ?? d.visitors ?? 0) || null }
      } catch {
        return { app, enabled: false, reason: 'No answer' }
      }
    }))
  }
  return out
}

/**
 * Edge functions in the shared project over the last 24 hours: calls, server errors (5xx), refusals (4xx) and average
 * time, per function, from Supabase's own function logs (the user, 4 Dec: mail, push and webhooks failed silently).
 * One logs query per load. Needs SUPABASE_ACCESS_TOKEN; null on any failure, so the panel just leaves the table out.
 */
async function edgeFunctions() {
  const sql = `select replaceOne(log_attributes['request.pathname'], '/functions/v1/', '') fn, count(*) calls,
    countIf(toInt32OrZero(log_attributes['response.status_code']) >= 500) e5,
    countIf(toInt32OrZero(log_attributes['response.status_code']) between 400 and 499) e4,
    round(avg(toFloat64OrZero(log_attributes['execution_time_ms']))) avg_ms
    from logs where source = 'function_edge_logs' and log_attributes['request.method'] != 'OPTIONS'
    group by fn order by e5 desc, calls desc limit 40`
  const end = new Date(), start = new Date(end.getTime() - 24 * 3600_000)
  const q = new URLSearchParams({ sql, iso_timestamp_start: start.toISOString(), iso_timestamp_end: end.toISOString() })
  try {
    const r = await timed(`https://api.supabase.com/v1/projects/${SHARED_REF}/analytics/endpoints/logs.all?${q}`,
                          { headers: { Authorization: `Bearer ${SUPABASE_TOKEN}` } }, 8_000)
    if (!r.ok) return null
    const rows = (await r.json())?.result
    if (!Array.isArray(rows)) return null
    return rows.filter(x => x.fn).map(x => ({ name: String(x.fn), calls: Number(x.calls) || 0, e5: Number(x.e5) || 0,
                                              e4: Number(x.e4) || 0, avg_ms: Number(x.avg_ms) || 0 }))
  } catch {
    return null
  }
}

/**
 * What each host is running on, for the Infrastructure panel's Compute table (the user, 21 Nov). Only what each
 * provider's API says; the page fills in the rest (the shared database's size from max_connections, svc01 from
 * Pulse). Every source is optional and fails to null on its own, so one missing key never blanks the others.
 */
async function compute() {
  const out = { vercel: null, supabase: {}, render: null }
  const jobs = []

  if (VERCEL_TOKEN) {
    const h = { headers: { Authorization: `Bearer ${VERCEL_TOKEN}` } }
    jobs.push((async () => {
      try {
        const [t, p] = await Promise.all([
          timed(`https://api.vercel.com/v2/teams/${VERCEL_TEAM}`, h, 6_000),
          timed(`https://api.vercel.com/v9/projects/${VERCEL_PROJECTS.portal}?teamId=${VERCEL_TEAM}`, h, 6_000),
        ])
        const team = t.ok ? await t.json() : null
        const proj = p.ok ? await p.json() : null
        const rc = proj?.resourceConfig ?? {}
        out.vercel = {
          plan: team?.billing?.plan ?? null,
          projects: Object.keys(VERCEL_PROJECTS).length,
          memory: rc.functionDefaultMemoryType ?? proj?.defaultResourceConfig?.functionDefaultMemoryType ?? null,
          timeout_s: rc.functionDefaultTimeout ?? null,
          fluid: rc.fluid ?? null,
          regions: rc.functionDefaultRegions ?? (process.env.VERCEL_REGION ? [process.env.VERCEL_REGION] : null),
        }
      } catch { out.vercel = { failed: true } }
    })())
  }

  if (SUPABASE_TOKEN) {
    const h = { headers: { Authorization: `Bearer ${SUPABASE_TOKEN}` } }
    const CYRA_REF = (CYRA_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/) ?? [])[1] ?? ''
    for (const [key, ref] of [['shared', SHARED_REF], ['cyra', CYRA_REF]]) {
      if (!ref) continue
      jobs.push((async () => {
        try {
          const [p, a] = await Promise.all([
            timed(`https://api.supabase.com/v1/projects/${ref}`, h, 6_000),
            timed(`https://api.supabase.com/v1/projects/${ref}/billing/addons`, h, 6_000),
          ])
          const proj = p.ok ? await p.json() : null
          const addons = a.ok ? await a.json() : null
          const ci = (addons?.selected_addons ?? []).find(x => x.type === 'compute_instance')
          out.supabase[key] = { region: proj?.region ?? null, status: proj?.status ?? null,
                                size: ci?.variant?.name ?? ci?.variant?.identifier ?? null }
        } catch { out.supabase[key] = { failed: true } }
      })())
    }
  }

  if (RENDER_KEY) {
    jobs.push((async () => {
      try {
        const r = await timed('https://api.render.com/v1/services?limit=20', { headers: { Authorization: `Bearer ${RENDER_KEY}`, Accept: 'application/json' } }, 6_000)
        const rows = r.ok ? await r.json() : []
        out.render = rows.map(x => x.service ?? x).map(s => ({
          name: s.name, type: s.type, suspended: s.suspended === 'suspended',
          plan: s.serviceDetails?.plan ?? null, region: s.serviceDetails?.region ?? s.region ?? null,
          instances: s.serviceDetails?.numInstances ?? null,
        }))
      } catch { out.render = [] }
    })())
  }

  await Promise.all(jobs)
  return out
}

/* ---- handler ------------------------------------------------------------------------------------------- */

const PARTS = { health, deploys, changes, errors, ai, infra, upstream }

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'GET only' })
  if (!(await isOpsAdmin(req))) return send(res, 403, { error: 'Ops admins only.' })

  const part = String(req.query?.part ?? '')
  const run = PARTS[part]
  if (!run) return send(res, 400, { error: `part must be one of ${Object.keys(PARTS).join(', ')}` })
  const days = Math.min(180, Math.max(1, parseInt(String(req.query?.days ?? '30'), 10) || 30))

  try {
    send(res, 200, await run(days))
  } catch (e) {
    // The message is ours (a status code), never a provider's body, so it is safe to show.
    send(res, 502, { error: e instanceof Error ? e.message : 'Failed' })
  }
}
