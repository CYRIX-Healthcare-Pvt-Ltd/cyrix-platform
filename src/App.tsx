import { session as sessionStore } from './lib/storage'
import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import Logo from './Logo'
import CyraMark from './CyraMark'
import ProfileCard from './ProfileCard'
import Switcher, { GoToButton, useSwitcherKey } from './Switcher'
import PhotoNudge from './PhotoNudge'
import ThemeToggle from './ThemeToggle'
import InstallButton from './InstallButton'
import NotifyCard from './NotifyCard'
import PortalBell from './PortalBell'
import Digest, { DigestTeaser } from './Digest'
import { RankOneChip, RankOneDust, useRankOne } from './RankOne'
import Leaders, { useRankOnes } from './Leaders'
import Birthdays, { BirthdayChip, BirthdaySky, useBirthdays } from './Birthdays'
import { useMilestones } from './BirthdayAddons'
import { dropPush } from './lib/push'
import ForgotPassword from './ForgotPassword'
import DeviceGate from './DeviceGate'
import Ops from './Ops'
import { deviceCheck, sessionIdOf, sessionState, type DeviceCheck } from './lib/session'
import type { Session } from '@supabase/supabase-js'
import {
  ClipboardList, QrCode, Activity, Wrench, Navigation, ListChecks, Stethoscope, Gauge, Briefcase, Newspaper, LayoutGrid, LogOut, ArrowRight, Loader2, Video,
  Eye, EyeOff, ShoppingCart, BarChart3, FolderKanban, Headset,
} from 'lucide-react'
import { supabase, ecodeToEmail, type Module } from './lib/supabase'
import { MEET_TEST } from './meetTest'
import { arrange, useArrange, useTileOrder } from './lib/tileOrder'
import { useTileLayout, type SavedLayout } from './lib/tileLayout'
import { warmModule, warmWhenIdle } from './lib/warm'
import { speakUpEnabled, speakUpIconVisible } from './lib/speakup/gate'
import SpeakUpButton from './SpeakUpButton'
import OfflinePortal from './Offline'
import { offlineWhy, offlineWorker, rememberMe, savedMe, useOnline } from './lib/offline'
// Its own small chunk, fetched only by somebody opening /org, so the portal's first load does not grow.
const OrgChart = lazy(() => import('./OrgChart'))
const ExpertLink = lazy(() => import('./ExpertLink'))
const Meet = lazy(() => import('./Meet'))
const MeetPresence = lazy(() => import('./Meet').then(m => ({ default: m.MeetPresence })))
// The Credits easter egg (the user, 5 Dec): its own chunk, fetched only on /credits.
const Credits = lazy(() => import('./credits/Credits'))
// Speak Up (KPI 0343): preview-only until the core group approves (lib/speakup/gate).
const SpeakUp = lazy(() => import('./SpeakUp'))
const Ombuds = lazy(() => import('./Ombuds'))

/**
 * app.cyrix.in — sign in once, then pick a module.
 *
 * Everything this page knows comes from two calls: who is signed in, and
 * what my_modules() says they are offered. It holds no data of its own
 * and enforces nothing, which is the point. A tile is an offer; each
 * module still decides for itself who may do what once you are inside
 * it, so hiding a tile is never mistaken for a lock.
 */

/** The icon names the registry uses, resolved to real components. */
// Every icon name app_modules uses must be here: a missing one falls back to LayoutGrid, which is how Pulse
// (BarChart3) and Projects (FolderKanban) came to show the same grid (the user, 4 Dec: "repetitive icons").
const ICONS: Record<string, typeof ClipboardList> = {
  ClipboardList, QrCode, Activity, Wrench, Navigation, ListChecks, Stethoscope, Gauge, Briefcase, Newspaper, ShoppingCart, Video,
  BarChart3, FolderKanban, Headset,
}

/**
 * CYRA has its own accounts (another Supabase project) and is served at /cyra/ like the
 * other modules (vercel.json; the user, 12 Oct: "this should be app.cyrix.in/cyra"), but is
 * signed in to from here only ("login also only our portal"). It is handed this sign-in's access
 * token after the # — never sent to a server, never in a log — and its engine asks
 * cyra_whoami() (KPI 0171) who this is: ecode, work email, and whether they hold CYRA.
 * CYRA refuses a token issued more than 10 minutes ago, and a session's token lives an
 * hour, so one older than 5 minutes is renewed first.
 */
const CYRA_SSO = '/cyra/sso'
async function openCyra() {
  let { data: { session } } = await supabase.auth.getSession()
  const issued = (() => {
    try { return JSON.parse(atob(session!.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).iat as number }
    catch { return 0 }
  })()
  if (session && Date.now() / 1000 - issued > 300) {
    session = (await supabase.auth.refreshSession()).data.session
  }
  if (session) window.location.assign(`${CYRA_SSO}#pt=${encodeURIComponent(session.access_token)}`)
}

/** Set once the tiles have arrived in this browser session, so they do not arrive again on every return. */
const ARRIVED = 'cyrix.portal.arrived'

export default function App() {
  const online = useOnline()
  const [offlineView, setOfflineView] = useState(() => (navigator.onLine === false ? savedMe() : null))
  useEffect(() => { if (!online) setOfflineView(v => v ?? savedMe()) }, [online])
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // Signed out — from here, from inside a module, or after 3 idle hours — the next sign-in is
    // a fresh one, so an administrator is forwarded to their page again (the user, 10 Oct).
    const forget = (s: Session | null) => {
      if (!s) { try { sessionStore.removeItem('cyrix.portal.forwarded') } catch { /* not available */ } }
    }
    supabase.auth.getSession().then(({ data }) => {
      forget(data.session)
      setSession(data.session)
      setReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { forget(s); setSession(s) })
    return () => sub.subscription.unsubscribe()
  }, [])

  /*
    Already signed in on another device (0149; the user, 8 Oct): this one
    waits for the code mailed to the person. Asked once per sign-in, and
    again whenever the minute's look below says so.
  */
  const sid = sessionIdOf(session)
  const [device, setDevice] = useState<DeviceCheck | null>(null)
  const [round, setRound] = useState(0)
  // The code screen already showing: a look must not remount it (each mount once mailed a code).
  const pendingRef = useRef(false)
  pendingRef.current = device?.state === 'pending'
  useEffect(() => {
    if (!sid) { setDevice(null); return }
    let alive = true
    setDevice(null)
    deviceCheck()
      .then(d => {
        if (!alive) return
        if (d.state === 'revoked') void supabase.auth.signOut({ scope: 'local' })
        else setDevice(d)
      })
      // A check that cannot be made does not lock anybody out of every tool.
      .catch(() => { if (alive) setDevice({ state: 'ok' }) })
    return () => { alive = false }
  }, [sid, round])

  // Each minute and on coming back: "sign out from all devices" elsewhere ends this one within a minute.
  useEffect(() => {
    if (!sid) return
    const look = () => {
      sessionState()
        .then(s => {
          if (s === 'revoked') void supabase.auth.signOut({ scope: 'local' })
          else if (s === 'pending' && pendingRef.current === false) setRound(r => r + 1)
        })
        .catch(() => { /* offline: look again next minute */ })
    }
    const timer = window.setInterval(look, 60_000)
    const back = () => { if (document.visibilityState === 'visible') look() }
    document.addEventListener('visibilitychange', back)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', back) }
  }, [sid])

  // /cyra itself — the tile's link, a bookmark, or a page loaded before the tile could
  // handle the click (the user, 12 Oct: "clicking on this is reloading this page") —
  // goes on to CYRA once this device's sign-in is settled.
  const toCyra = window.location.pathname.replace(/\/+$/, '') === '/cyra'
  useEffect(() => {
    if (toCyra && session && device?.state === 'ok') void openCyra()
  }, [toCyra, session, device])

  // The opening splash in index.html stays up until the first real screen can draw: the
  // sign-in page, the device code, or the portal itself (never the spinner below).
  // /ombuds: the ombudsperson's inbox. Its own sign-in and session, never an employee's, never the device check.
  const ombudsPage = speakUpEnabled() && /^\/ombuds(\/|$)/.test(window.location.pathname)
  const booting = !ombudsPage && (!ready || (!!session && !device) || (toCyra && device?.state === 'ok'))
  useEffect(() => { if (!booting) window.cyraSplash?.done() }, [booting])
  // Signal bars but no internet: an expired sign-in being renewed or the device check can hang
  // here for a minute or more. 10 s on the splash falls back to the offline screen (test logins).
  useEffect(() => {
    if (!booting) return
    const t = window.setTimeout(() => setOfflineView(v => v ?? savedMe()), 10000)
    return () => window.clearTimeout(t)
  }, [booting])

  // No data or Wi-Fi: the portal as the last online visit left it, only Travel open (the user, 19 Dec; test logins).
  // Once shown it stays until Refresh is pressed: the sign-in read offline is not one to go back to.
  const offlineMe = !ombudsPage ? offlineView : null
  if (offlineMe) return <OfflinePortal me={offlineMe} icons={ICONS} />
  if (ombudsPage) return <Suspense fallback={<Splash />}><Ombuds /></Suspense>
  if (!ready) return <Splash />
  if (!session) return <SignIn />
  if (!device) return <Splash />
  if (toCyra && device.state === 'ok') return <Splash />
  if (device.state === 'pending') {
    return <DeviceGate others={device.others} emailHint={device.email_hint} onDone={() => setDevice({ state: 'ok' })} />
  }
  // /ops is the portal's own page, not a module behind a rewrite (KPI 0227): it answers only to Ops admins.
  if (window.location.pathname.replace(/\/+$/, '') === '/ops') return <Ops />
  // /org: the whole organisation for anyone signed in, reached by its address or five taps on the Cyra mark (KPI 0321).
  if (window.location.pathname.replace(/\/+$/, '') === '/org') return <Suspense fallback={<Splash />}><OrgChart /></Suspense>
  // /expert: Expert Link, the CEL complaint log (KPI 0332); cel_me() decides who it opens for.
  // /meet: Cyrix Meet, one-to-one calls, a demo for the test logins only (the user, 15 Dec).
  if (window.location.pathname.replace(/\/+$/, '') === '/meet') return <Suspense fallback={<Splash />}><Meet /></Suspense>
  if (/^\/expert(\/|$)/.test(window.location.pathname)) return <Suspense fallback={<Splash />}><ExpertLink /></Suspense>
  // /credits: the people behind Cyra, for anyone signed in; held Cyra mark or the address.
  if (window.location.pathname.replace(/\/+$/, '') === '/credits') return <Suspense fallback={<Splash />}><Credits /></Suspense>
  // /speak-up: a concern to the ombudsperson, named or anonymous, sealed in the browser.
  if (speakUpEnabled() && window.location.pathname.replace(/\/+$/, '') === '/speak-up') return <Suspense fallback={<Splash />}><SpeakUp /></Suspense>
  return <Portal />
}

function Splash() {
  return (
    <div className="splash">
      <Loader2 className="spin" size={22} aria-label="Loading" />
    </div>
  )
}

/* ------------------------------------------------------------------ */

function SignIn() {
  const [ecode, setEcode] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  /*
   * ?reset=1 opens straight into recovery.
   *
   * It is how the modules hand somebody over: KPI's sign-in no longer
   * carries the flow, and a link that lands on the front door and then
   * asks the person to find the recovery link themselves is a handover
   * that loses half the people making it. Read once, at mount — the
   * portal has no router, and this is the only address it answers to.
   */
  const [mode, setMode] = useState<'signin' | 'forgot'>(() => {
    try {
      return new URLSearchParams(window.location.search).has('reset') ? 'forgot' : 'signin'
    } catch {
      return 'signin'
    }
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({
      email: ecodeToEmail(ecode),
      password,
    })
    // The session listener in App swaps the screen; only failure lands here.
    if (error) {
      setError(
        error.message.includes('Invalid login credentials')
          ? 'Wrong employee code or password.'
          : error.message,
      )
      setBusy(false)
    }
  }

  return (
    <div className="split">
      <aside className="brand">
        {/* `--shade` is pinned dark in both themes, so this panel does not
            follow the toggle and neither may the lockup on it.

            Small on purpose. The panel's own headline is the thing meant
            to be read here; the mark is the corner it is said from, and a
            wordmark competing with "One account. Every Cyrix tool." makes
            the panel two statements instead of one. */}
        <Logo height={72} showTagline onDark />
        <div>
          <p className="kicker">Cyrix Platform</p>
          <h2 className="brand-line">
            One account.<br />Every Cyrix tool.
          </h2>
        </div>
      </aside>

      <main className="pane">
        {/* Here too: this is the first screen anybody sees, and somebody
            who prefers dark should not have to sign in through a white
            page to reach the control that fixes it. */}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ThemeToggle />
        </div>
        <div className="form-wrap">
          {mode === 'forgot' && <p className="eyebrow">Account Recovery</p>}
          <h1>{mode === 'signin' ? 'Sign in to Cyra.' : 'Reset your password.'}</h1>

          {mode === 'forgot' ? (
            <ForgotPassword
              onBack={code => {
                setMode('signin')
                // The employee code comes back filled in; the password
                // deliberately does not. It used to be pre-filled because
                // a reset made the password the employee code, and that
                // is exactly the behaviour this replaced.
                if (code) { setEcode(code); setPassword(''); setError(null) }
              }}
            />
          ) : (
          <>
          <form onSubmit={submit} className="stack">
            {error && <p className="error" role="alert">{error}</p>}

            <label className="field">
              <span>Employee Code</span>
              <input
                value={ecode}
                onChange={e => setEcode(e.target.value.toUpperCase())}
                placeholder="E1042"
                autoComplete="username"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                required
              />
            </label>

            <label className="field">
              <span>Password</span>
              {/* An eye, because a phone keyboard with no visible
                  feedback is how somebody types the right password three
                  times and is told three times that it is wrong. */}
              <span className="field-input">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="reveal"
                  onClick={() => setShowPassword(s => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </span>
            </label>

            <button type="submit" className="primary" disabled={busy}>
              {busy && <Loader2 className="spin" size={15} />}
              {busy ? 'Signing In' : 'Sign In'}
            </button>

            {/* Recovery lives here now, at the front door. It used to
                point into KPI, which owns the employee record — but
                somebody who cannot sign in cannot sign in to anything,
                so sending them into a module to fix an account-wide
                problem was sending them the wrong way. One flow, and it
                is on the screen that failed them. */}
            <button
              type="button"
              className="quiet-link"
              onClick={() => { setMode('forgot'); setError(null) }}
            >
              Forgot your password?
            </button>
          </form>
          </>
          )}
        </div>
        <footer className="pane-foot">
          <span>Cyrix Healthcare</span>
          <span>© {new Date().getFullYear()}</span>
        </footer>
      </main>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Portal() {
  const [modules, setModules] = useState<Module[] | null>(null)
  /** Ctrl+K / ⌘K, or the Go-to box: jump to any app by typing (shared kit, 4 Dec 2026). */
  const [switcher, setSwitcher] = useState(false)
  useSwitcherKey(setSwitcher)
  /** Name and photo together: the header shows both, the greeting one. */
  const [me, setMe] = useState<{ full_name: string; avatar: string | null; id: string; ecode: string; mgrId: string | null; tiles: string[] | null; layout: SavedLayout } | null>(null)
  /** HR, SW, IT and Marketing admin logins: no Cyrix Digest on their home page (the user, 10 Oct). */
  const [adminLogin, setAdminLogin] = useState<boolean | null>(null)
  // Team rank 1 this month: gold greeting, dust and a gold Digest ring (the user, 10 Nov).
  const rankOne = useRankOne(!!me && adminLogin === false)
  // Asked for the moment the portal opens, not after the name lookup, so the Rank 1s bar is not left behind the Digest bar (the user, 11 Nov).
  const rankOnes = useRankOnes(true)
  // Today's birthdays (KPI 0339; the user, 12 Dec): a third bar, and my own birthday in red with balloons.
  const [bdays, setBdays] = useBirthdays(!!me && adminLogin === false)
  const myBday = !!bdays?.some(b => b.me)
  // Work anniversaries and new joiners (KPI 0353; the user, 16 Dec), test builds only for now.
  const miles = useMilestones(!!me && adminLogin === false)
  const celebrate = !!bdays?.length || !!miles?.length
  /** HR, IT and Marketing post to Cyrix Digest, from a tile here rather than a KPI tab (the user, 2 Nov). */
  const [digestDesk, setDigestDesk] = useState(false)
  const [failed, setFailed] = useState(false)
  // Signal bars but no internet: the phone still says online, so a failed or
  // 10 s load falls back to the offline screen kept from the last visit.
  const [lost, setLost] = useState<ReturnType<typeof savedMe>>(null)
  /** A retry is in flight, so the button says so rather than doing nothing. */
  const [retrying, setRetrying] = useState(false)
  /**
   * The tiles rise in and each icon plays once — on the first visit of a
   * browser session only. A phone has no pointer, so this is where it sees
   * the motion at all; coming back from a module during the day, the tiles
   * are simply there (index.css, "Each tile's icon does the thing its
   * module does").
   */
  const [arriving, setArriving] = useState(() => {
    try { return sessionStore.getItem(ARRIVED) !== '1' } catch { return false }
  })
  useEffect(() => {
    if (!arriving || !modules?.length) return
    // The last tile's icon is done by about 1.6 s; then hover has the icons to itself.
    const t = window.setTimeout(() => {
      setArriving(false)
      try { sessionStore.setItem(ARRIVED, '1') } catch { /* not available: it plays again next time */ }
    }, 2200)
    return () => window.clearTimeout(t)
  }, [arriving, modules])

  /**
   * The module list, asked for more than once before it is given up on.
   *
   * This ran once on mount and never again, so any blip — a cold
   * function, a token being refreshed underneath it, a phone changing
   * cells mid-request — put "Could not load your modules" on the screen
   * and left it there until somebody reloaded by hand. That reload
   * almost always worked, which is the whole tell: the request was
   * fine, the page just never asked a second time.
   *
   * Three attempts inside about a second. Long enough to cover a blip,
   * short enough that a real outage still fails while somebody is
   * looking at the page rather than after they have given up on it.
   */
  const loadModules = async (): Promise<Module[] | null> => {
    for (let attempt = 0; ; attempt++) {
      const res = await supabase.rpc('my_modules')
      if (!res.error) return (res.data ?? []) as Module[]
      if (attempt >= 2) return null
      await new Promise(r => setTimeout(r, 300 * (attempt + 1)))
    }
  }

  /** The failure is a dead end without this — the only way out was a reload. */
  const retry = async () => {
    setRetrying(true)
    const mods = await loadModules()
    setRetrying(false)
    if (mods) { setModules(mods); setFailed(false) }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      // Filter to this person explicitly. Selecting from employees without
      // a filter and trusting RLS to leave one row does not work: the
      // policy also exposes your manager and your direct reports, so
      // maybeSingle() sees several rows and returns null. Everybody with a
      // manager — nearly everybody — was greeted as nobody.
      const { data: auth } = await supabase.auth.getUser()
      const uid = auth.user?.id
      const [me, mods] = await Promise.all([
        uid
          ? supabase.from('employees')
              // avatar comes along for the ride. It is a data URL on the
              // row itself rather than a file to go and fetch, so the
              // photo costs this query nothing extra to carry.
              .select('id, full_name, ecode, avatar, account_type, reporting_manager_id, tile_order, tile_layout')
              .eq('auth_user_id', uid).maybeSingle()
          : Promise.resolve({ data: null }),
        loadModules(),
      ])
      if (!alive) return
      if (me.data?.full_name) {
        setMe({ full_name: me.data.full_name.trim(), avatar: me.data.avatar ?? null, id: String(me.data.id), ecode: String(me.data.ecode ?? ''), mgrId: me.data.reporting_manager_id ?? null, tiles: me.data.tile_order ?? null, layout: me.data.tile_layout ?? null })
      }
      if (mods === null) { const kept = savedMe(); if (kept) setLost(kept); else setFailed(true) }
      else setModules(mods)
      // Kept for the offline screen, and the offline copy renewed (lib/offline: test logins only).
      if (uid && me.data?.full_name && mods) {
        rememberMe({ uid, id: String(me.data.id), ecode: String(me.data.ecode ?? ''), full_name: me.data.full_name.trim(),
          tiles: arrange(mods, me.data.tile_order ?? []).map(m => ({ code: m.code, name: m.name, path: m.path, icon: m.icon })) })
        void offlineWorker(me.data.ecode)
      }

      /*
       * Administrators go straight to the work.
       *
       * Neither admin role is appraised, so the tile page offers them one
       * tile they must click to reach the only screen they came for. KPI's
       * own routing already sends each of them to the right place from its
       * root, so this only has to get them into KPI.
       *
       * Once per session, and that is the important part: the Apps control
       * inside every module points back here, and forwarding on every visit
       * would make it a button that appears to do nothing. Coming back
       * deliberately shows the tiles; signing in fresh does not stop here.
       */
      if (!me.data?.id) { setAdminLogin(false); return }
      const roles = await supabase.from('user_roles')
        .select('role').eq('employee_id', me.data.id)
      if (!alive) return
      const roleNames = (roles.data ?? []).map(r => r.role as string)
      // Digest ticked for their desk by SW Admin, or a shared desk login (KPI 0246).
      const posts = await supabase.rpc('digest_can_post')
      if (!alive) return
      setDigestDesk(!!posts.data)
      // A shared desk login only: a person given a desk role is appraised too, and reads the Digest
      // like everyone else (the user, 2 Nov).
      const isAdmin = me.data.account_type === 'admin' && roleNames.some(
        r => r === 'hr_admin' || r === 'sw_admin' || r === 'it_admin' || r === 'mkt_admin')
      setAdminLogin(isAdmin)
      if (!isAdmin) return

      try {
        if (sessionStore.getItem('cyrix.portal.forwarded') === '1') return
        sessionStore.setItem('cyrix.portal.forwarded', '1')
      } catch {
        // Private windows and blocked site data throw rather than return
        // null. Showing the tiles is the safe outcome: one extra click
        // beats a redirect that cannot remember it already happened.
        return
      }
      // Marketing's whole desk is the Digest.
      window.location.assign(roleNames.some(r => r === 'hr_admin' || r === 'sw_admin' || r === 'it_admin') ? '/kpi' : '/kpi/digest')
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (modules !== null || failed) return
    const t = window.setTimeout(() => setLost(l => l ?? savedMe()), 10000)
    return () => window.clearTimeout(t)
  }, [modules, failed])

  if (lost) return <OfflinePortal me={lost} icons={ICONS} />

  return (
    <div className={['portal', rankOne && 'r1', myBday && 'bd'].filter(Boolean).join(' ')}>
      <header className="bar">
        <CyraMark />
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
        {/* Who is signed in, shown the same way every module shows it; a press
            opens their basic details (ProfileCard). The name is hidden on a
            phone where the mark and the controls already fill the bar. */}
        <GoToButton onOpen={() => setSwitcher(true)} />
        {speakUpIconVisible(me?.ecode) && <SpeakUpButton />}
        {me && <PortalBell />}
        {me && <ProfileCard name={me.full_name} avatar={me.avatar} onAvatar={avatar => setMe(m => (m ? { ...m, avatar } : m))} />}
        <ThemeToggle />
        <InstallButton />
        <button
          className="icon-btn"
          onClick={() => {
            // Clear the once-per-session forward, or the next person to sign
            // in on this browser inherits a flag set for somebody else.
            try { sessionStore.removeItem('cyrix.portal.forwarded'); sessionStore.removeItem(ARRIVED) } catch { /* not available */ }
            // This device stops receiving their notifications (KPI 0154).
            void dropPush(supabase).finally(() =>
              supabase.auth.signOut({ scope: 'local' }) /* this device only; Sign out from all devices is the code step's (0149) */)
          }}
          title="Sign out"
        >
          <LogOut size={17} />
          <span className="sr">Sign out</span>
        </button>
        </div>
      </header>
      {switcher && <Switcher here="Cyra" known={modules ?? undefined} onClose={() => setSwitcher(false)} />}

      <main className={['portal-main', rankOne && 'r1', myBday && 'bd'].filter(Boolean).join(' ')}>
        {rankOne && <RankOneDust />}
        {/* Rank 1 on my birthday: the gold stays and the balloons join it, gold ones among them (the user, 12 Dec: "should mix"). */}
        {myBday && <BirthdaySky gold={!!rankOne} />}
        {rankOne && me
          ? <h1><span className="r1-gold r1-hello">Hello, </span><span className="r1-name">{me.full_name.split(/\s+/)[0]}</span> <RankOneChip month={rankOne.month} team={rankOne.team} />{myBday && <BirthdayChip />}</h1>
          : myBday && me
          ? <h1><span className="r1-hello bd-hello">Hello, </span><span className="bd-name">{me.full_name.split(/\s+/)[0]}</span> <BirthdayChip /></h1>
          : <h1>{me ? <><span className="r1-hello">Hello, </span>{me.full_name.split(/\s+/)[0]}</> : 'Hello'}</h1>}
        {/* States what the set is rather than instructing somebody to click
            one of three large obvious cards. It also answers the question
            the page actually raises — why this person sees three tiles and
            the colleague beside them sees one. */}
        <p className="sub portal-sub">The modules assigned to you.</p>
        {/* The Digest bar and the Rank 1s bar on one row, ranking first (the user, 10 Nov: "2 rows in bad, but need both", "first ranking then digest"). */}
        {/* Both bars together, once the Rank 1s are known, so neither arrives first and pushes the other (the user, 11 Nov). */}
        {me && adminLogin === false && rankOnes !== null && (
          <div className={celebrate ? 'home-bars has-bday' : 'home-bars'}>
            {!!rankOnes?.length && <Leaders ones={rankOnes} me={me} />}
            {celebrate && <Birthdays list={bdays ?? []} miles={miles ?? []} onWished={id => setBdays(l => l?.map(b => (b.id === id ? { ...b, wished: true } : b)) ?? l)} />}
            <DigestTeaser />
          </div>
        )}

        {me && <NotifyCard />}
        {me && !me.avatar && adminLogin === false && <PhotoNudge onAvatar={avatar => setMe(m => (m ? { ...m, avatar } : m))} />}

        {modules === null && !failed && (
          <div className="tiles">
            <div className="tile skeleton" /><div className="tile skeleton" />
          </div>
        )}

        {failed && (
          <p className="empty">
            Could not load your modules just now.{' '}
            <button className="link-btn" onClick={retry} disabled={retrying}>
              {retrying ? 'Trying…' : 'Try again'}
            </button>
            {' '}— or tell HR if it keeps happening.
            <span style={{ display: 'block', fontSize: '11px', opacity: 0.6, marginTop: '4px' }}>{offlineWhy()}</span>
          </p>
        )}

        {modules?.length === 0 && (
          <p className="empty">
            No modules have been assigned to you yet. Ask HR to add them.
          </p>
        )}

        {me && MEET_TEST.includes(me.ecode) && <Suspense fallback={null}><MeetPresence ecode={me.ecode} name={me.full_name} /></Suspense>}
        {modules && modules.length > 0 && (
          <Tiles uid={me?.id} saved={me?.tiles ?? null} savedLayout={me?.layout ?? null} arriving={arriving} openCyra={openCyra} items={[...(digestDesk
            ? [...modules, { code: 'digest', name: 'Cyrix Digest', description: 'Post news, meetings and polls', path: '/kpi/digest', icon: 'Newspaper', sort_order: 999, is_active: true }]
            : modules), ...(MEET_TEST.includes(me?.ecode ?? '') ? [{ code: 'meet', name: 'Cyrix Meet', description: 'Voice and video calls', path: '/meet', icon: 'Video', sort_order: 1000, is_active: true }] : [])]} />
        )}

        {/* Company news and meetings, under the tiles (KPI 0163). */}
        {me && adminLogin === false && <Digest />}
      </main>
    </div>
  )
}

type TileStatus = { code: string; n: number | null; label: string | null; is_new: boolean; down: boolean }
/**
 * What each tile has to say (the user, 25 Nov; KPI 0310): how much waits there, whether HR just gave it,
 * whether it is down. Asked once when the page opens, never on a timer, so it costs one call a visit.
 * A failure shows plain tiles, the same as before this existed.
 */
function useTileStatus(uid: string | undefined) {
  const [st, setSt] = useState<Record<string, TileStatus>>({})
  useEffect(() => {
    if (!uid) return
    let gone = false
    void supabase.rpc('my_tile_status').then(({ data, error }) => {
      if (gone || error || !Array.isArray(data)) return
      setSt(Object.fromEntries((data as TileStatus[]).map(r => [r.code, r])))
    }, () => { /* plain tiles */ })
    return () => { gone = true }
  }, [uid])
  return st
}

/** The module tiles: KPI first, the rest in the person's order; long press or drag to arrange (the user, 25 Nov). */
function Tiles({ uid, saved, savedLayout, items, arriving, openCyra }: { uid: string | undefined; saved: string[] | null; savedLayout: SavedLayout; items: Module[]; arriving: boolean; openCyra: () => Promise<void> | void }) {
  const { order, save, reset, failed, retry } = useTileOrder(uid, saved)
  const sorted = arrange(items, order)
  const grid = useRef<HTMLDivElement>(null)
  const { editing, live, lifted, bind, begin, finish } = useArrange(sorted.map(m => m.code), save, grid)
  const status = useTileStatus(uid)
  // Per row and each tile's size, on a computer (the user, 2 Dec): chosen in Arrange.
  const { cols, sizeOf, setCols, setSize, changed, resetLayout } = useTileLayout(uid, savedLayout)
  const shown = live.map(c => sorted.find(m => m.code === c)).filter((m): m is Module => !!m)
  // Their first tile, loaded ahead while the page is idle (the user, 23 Nov: "faster opening").
  const first = shown[0]?.path
  useEffect(() => { if (first) warmWhenIdle(first) }, [first])
  // Arrange shows once two or more tiles can move (KPI stays put).
  const movable = shown.filter(m => m.code !== 'kpi').length
  // No tip or how-to lines (the user, 26 Nov: "WHY?"); only a failed save is said.
  const hint = failed ? 'Could not save your order to your account, so your other devices will not see it.' : null
  /** The Arrange button: the way in for a keyboard, and for anyone who never finds the gesture. Focus goes to the first tile that moves. */
  const startArranging = () => {
    begin()
    window.setTimeout(() => grid.current?.querySelector<HTMLElement>('[data-module]:not([data-module="kpi"])')?.focus(), 0)
  }
  return (
    <>
      <div ref={grid} className={`tiles cols-${cols}${arriving && !editing ? ' arrive' : ''}${editing ? ' editing' : ''}`}>
        {shown.map((m, i) => {
          const Icon = (m.icon && ICONS[m.icon]) || LayoutGrid
          // On a phone the tiles go two to a row; with an odd count KPI takes a row of its own
          // (the user, 24 Oct), or the first tile for somebody without KPI.
          const size = sizeOf(m.code)
          const wide = shown.length % 2 === 1 && m.code === (shown.find(x => x.code === 'kpi') ?? shown[0]).code
          const st = status[m.code]
          const b = bind(m.code, () => { if (m.code === 'cyra') void openCyra(); else window.location.href = m.path })
          return (
            <a key={m.code} className={`tile sz-${size}${wide ? ' wide' : ''}${lifted === m.code ? ' lifted' : ''}`} data-module={m.code} href={m.path}
              style={{ '--i': i } as CSSProperties} draggable={false} {...b}
              // A pointer resting on a tile, a finger landing on it, or focus reaching it: start loading that module.
              onPointerEnter={() => warmModule(m.path)} onFocus={() => warmModule(m.path)}
              onPointerDown={e => { warmModule(m.path); b.onPointerDown(e) }}
              >
              <span className="tile-icon"><Icon size={22} />
                {st?.down && <span className="tile-down" title="Having trouble right now" aria-label="Having trouble right now" />}
              </span>
              <span className="tile-body">
                <span className="tile-name">{m.name}
                  {st?.is_new && <span className="tile-new">New</span>}
                  {!!st?.n && <span className="tile-count" title={`${st.n} ${st.label}`} aria-label={`${st.n} ${st.label}`}>{st.n > 99 ? '99+' : st.n}</span>}
                </span>
                {m.description && <span className="tile-desc">{m.description}</span>}
              </span>
              <ArrowRight className="tile-go" size={17} />
              {editing && (
                <span role="switch" tabIndex={0} aria-checked={size === 'w'} className={`tile-size${size === 'w' ? ' on' : ''}`} aria-label="Wide"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => { e.preventDefault(); e.stopPropagation(); setSize(m.code, size === 'w' ? 'l' : 'w') }}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setSize(m.code, size === 'w' ? 'l' : 'w') } }}>
                  Wide
                </span>
              )}
            </a>
          )
        })}
      </div>
      {/* Under the tiles, not above them (the user, 25 Nov: "keep arrange at bottom"). */}
      {movable >= 2 && (
        <div className="tiles-bar" data-tiles-ctl>
          <p className="tiles-hint" role="status">{hint}</p>
          <span className="tiles-ctl">
            {editing && (
              <span className="tiles-cols" role="radiogroup" aria-label="Per row">
                <span className="tiles-cols-word">Per row</span>
                {([3, 4, 5] as const).map(n => (
                  <button key={n} type="button" role="radio" aria-checked={cols === n} className={cols === n ? 'on' : undefined} onClick={() => setCols(n)}>{n}</button>
                ))}
              </span>
            )}
            {failed && !editing && <button className="link-btn" onClick={retry}>Try again</button>}
            {/* Also puts Per row and Wide back (the user, 2 Dec: "reset to default not working"). */}
            {editing && (order.length > 0 || changed) && <button className="link-btn quiet" onClick={() => { finish(false); resetLayout(); if (order.length > 0) void reset() }}>Reset to default</button>}
            {editing
              ? <button className="pill-btn solid" onClick={() => finish(true)}>Done</button>
              : <button className="pill-btn" onClick={startArranging} title="Put your tiles in the order you use them">Arrange</button>}
          </span>
        </div>
      )}
    </>
  )
}
