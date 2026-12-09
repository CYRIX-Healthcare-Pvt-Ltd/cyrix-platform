// cyrix-nav-kit v3.2, plain-CSS edition (copied from Cyra; react-router-dom swapped for ./router, the portal has none) — keep identical across the apps that use it (Spare, BEMMP, Cyra).
// Needs only react, react-dom and react-router-dom; styles in kit-frame.css; colours from --kf-* variables the app sets.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "./router";
import CyraMark from "../CyraMark";

/*
  The frame every Cyrix module sits in (Adrian, 4 Dec 2026), for the apps
  that are not on Tailwind 3: the same top bar, side menu, profile card,
  Ctrl+K switcher, phone bar and tab titles as AppFrame.tsx in the others.

    Top bar     Cyra. by Cyrix at the left (back to the portal), Go to…,
                the module's own buttons, the profile card, sign out.
    Side menu   one row per page; Expanded (13 rem), Collapsed (4 rem) or
                Expand on hover, kept in localStorage "cyrix.nav", which
                every module on app.cyrix.in shares.
    Phone       a bottom bar of up to five; more pages open from More.
    Tab title   "Cyra · <app> · <page>".
*/

export type KitItem = {
  to: string;
  label: string;
  /** Phone tab label, when the full one is too long for a fifth of a screen. */
  short?: string;
  icon: ReactNode;
  /** Any CSS colour; the icon sits on a soft patch of it. */
  tone?: string;
  end?: boolean;
  /** Somebody is waiting on you: shown red. */
  badge?: number;
  /** Extra paths that light this item too. */
  also?: string[];
};
export type KitUser = { name?: string | null; code?: string | null; role?: string | null; email?: string | null; avatar?: string | null };
export type KitModule = { code: string; name: string; path: string; description?: string | null };
export type KitTheme = "light" | "dark" | "system";

const PORTAL = "/";
const NAV_KEY = "cyrix.nav";
const THEME_KEY = "cyrix.theme";
type NavMode = "open" | "folded" | "hover";
const MODES: { id: NavMode; label: string }[] = [
  { id: "open", label: "Expanded" },
  { id: "folded", label: "Collapsed" },
  { id: "hover", label: "Expand on hover" },
];
const isMode = (v: unknown): v is NavMode => v === "open" || v === "folded" || v === "hover";
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const shortcut = isMac ? "⌘ K" : "Ctrl K";

function readMode(): NavMode {
  try {
    const v = localStorage.getItem(NAV_KEY);
    if (isMode(v)) return v;
  } catch { /* storage blocked: fall through */ }
  return typeof window !== "undefined" && window.innerWidth < 1280 ? "folded" : "open";
}

function useNavMode(): [NavMode, (m: NavMode) => void] {
  const [mode, setMode] = useState<NavMode>(readMode);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === NAV_KEY && isMode(e.newValue)) setMode(e.newValue); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const choose = (m: NavMode) => {
    try { localStorage.setItem(NAV_KEY, m); } catch { /* still applies for this tab */ }
    setMode(m);
  };
  return [mode, choose];
}

function readTheme(): KitTheme {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch { /* fall through */ }
  return "system";
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

const isHere = (item: KitItem, pathname: string) => {
  const at = (to: string) => (item.end || to === "/" ? pathname === to || pathname === `${to}/` : pathname.startsWith(to));
  return at(item.to) || (item.also ?? []).some((p) => pathname.startsWith(p));
};

function Chip({ item, plain, children }: { item?: KitItem; plain?: boolean; children?: ReactNode }) {
  const n = item?.badge ?? 0;
  return (
    <span className={`kf-chip${plain ? " kf-chip-plain" : ""}`} style={item?.tone ? ({ ["--kf-tone" as string]: item.tone }) : undefined} aria-hidden="true">
      {children ?? item?.icon}
      {n > 0 && <span className="kf-count">{n > 99 ? "99+" : n}</span>}
    </span>
  );
}

const Svg = ({ d, children }: { d?: string; children?: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d ? <path d={d} /> : children}</svg>
);
const GridIcon = () => <Svg><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></Svg>;
const PanelIcon = () => <Svg><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15" /></Svg>;
const MoreIcon = () => <Svg><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></Svg>;

function ModeMenu({ mode, onPick, onClose }: { mode: NavMode; onPick: (m: NavMode) => void; onClose: () => void }) {
  const ref = useOutside(true, onClose);
  return (
    <div ref={ref} className="kf-menu" role="menu" aria-label="Side menu">
      <div className="kf-menu-head">Side menu</div>
      {MODES.map((m) => (
        <button key={m.id} type="button" role="menuitemradio" aria-checked={mode === m.id} className="kf-menu-item" onClick={() => { onPick(m.id); onClose(); }}>
          <span className="kf-menu-tick" aria-hidden="true">{mode === m.id ? "✓" : ""}</span>
          {m.label}
        </button>
      ))}
    </div>
  );
}

function SidePanel({ app, items }: { app: string; items: KitItem[] }) {
  const [mode, setMode] = useNavMode();
  const [hovering, setHovering] = useState(false);
  const [menu, setMenu] = useState(false);
  const { pathname } = useLocation();
  const wide = mode === "open" || (mode === "hover" && (hovering || menu));
  return (
    <div className={`kf-rail${mode === "open" ? " is-open" : ""}`}>
      <nav
        className={`kf-panel${wide ? " is-wide" : ""}${mode === "hover" && wide ? " is-floating" : ""}`}
        aria-label={`${app} pages`}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") setHovering(true); }}
        onPointerLeave={() => setHovering(false)}
      >
        <div className="kf-panel-head">{wide ? <span className="kf-app-name">{app}</span> : <span className="kf-app-dot" aria-hidden="true" />}</div>
        <ul className="kf-list">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.end} className={isHere(item, pathname) ? "kf-link is-here" : "kf-link"} title={item.label} aria-label={item.label}>
                <Chip item={item} />
                <span className="kf-label">{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="kf-foot">
          <a href={PORTAL} className="kf-link" title="All apps" aria-label="All apps">
            <Chip plain><GridIcon /></Chip>
            <span className="kf-label">All apps</span>
          </a>
          <div className="kf-menu-wrap">
            <button type="button" className="kf-link" aria-haspopup="menu" aria-expanded={menu} title={`Side menu: ${MODES.find((m) => m.id === mode)?.label}`} aria-label="Side menu" onClick={() => setMenu((v) => !v)}>
              <Chip plain><PanelIcon /></Chip>
              <span className="kf-label">Side menu</span>
            </button>
            {menu && <ModeMenu mode={mode} onPick={(m) => { setMode(m); if (m !== "hover") setHovering(false); }} onClose={() => setMenu(false)} />}
          </div>
        </div>
      </nav>
    </div>
  );
}

function PhoneBar({ items, phoneBar }: { items: KitItem[]; phoneBar?: string[] }) {
  const [more, setMore] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setMore(false); }, [pathname]);
  const crowded = items.length > 5;
  const picked = (phoneBar ?? []).map((to) => items.find((i) => i.to === to)).filter((i): i is KitItem => Boolean(i));
  const bar = !crowded ? items : picked.length ? picked : items.slice(0, 4);
  const rest = items.filter((i) => !bar.includes(i));
  return (
    <>
      <nav className="kf-phonebar" aria-label="Pages" style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}>
        {bar.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={isHere(item, pathname) ? "kf-tab is-here" : "kf-tab"}>
            <Chip item={item} />
            <span>{item.short ?? item.label}</span>
          </NavLink>
        ))}
        {crowded ? (
          <button type="button" className={more || rest.some((i) => isHere(i, pathname)) ? "kf-tab is-here" : "kf-tab"} aria-expanded={more} onClick={() => setMore(true)}>
            <Chip plain><MoreIcon /></Chip>
            <span>More</span>
          </button>
        ) : (
          <a href={PORTAL} className="kf-tab"><Chip plain><GridIcon /></Chip><span>All apps</span></a>
        )}
      </nav>
      {more && (
        <>
          <div className="kf-scrim" onClick={() => setMore(false)} />
          <div className="kf-sheet" role="dialog" aria-label="All pages">
            <div className="kf-sheet-head">
              <span>All pages</span>
              <button type="button" className="kf-icon-btn" onClick={() => setMore(false)} aria-label="Close"><Svg d="M6 6l12 12M18 6 6 18" /></button>
            </div>
            <div className="kf-sheet-grid">
              {rest.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={isHere(item, pathname) ? "kf-sheet-link is-here" : "kf-sheet-link"}><Chip item={item} /><span>{item.label}</span></NavLink>
              ))}
              <a href={PORTAL} className="kf-sheet-link"><Chip plain><GridIcon /></Chip><span>All apps</span></a>
            </div>
          </div>
        </>
      )}
    </>
  );
}

const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : parts[0]?.[1] ?? "")).toUpperCase() || "?";
};

function Face({ user }: { user?: KitUser }) {
  return user?.avatar
    ? <img className="kf-avatar" src={user.avatar} alt="" />
    : <span className="kf-avatar" aria-hidden="true">{initialsOf(user?.name ?? "")}</span>;
}

function ProfileCard({ user, onSignOut, onSwitcher, onTheme, profileTo }: {
  user?: KitUser; onSignOut: () => void; onSwitcher: () => void; onTheme?: (t: KitTheme) => void; profileTo?: string;
}) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<KitTheme>(readTheme);
  const ref = useOutside(open, () => setOpen(false));
  useEffect(() => { if (open) setTheme(readTheme()); }, [open]);
  const pick = (t: KitTheme) => {
    try { localStorage.setItem(THEME_KEY, t); } catch { /* still applies for this tab */ }
    setTheme(t);
    if (onTheme) onTheme(t);
    // Theme switches elsewhere on the page follow storage events; a same-tab write sends none, so send one.
    try { window.dispatchEvent(new StorageEvent("storage", { key: THEME_KEY, newValue: t })); } catch { /* old browser */ }
  };
  return (
    <div ref={ref} className="kf-profile">
      <button type="button" className="kf-me" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog" title="Your profile">
        <span className="kf-me-text">
          <span className="kf-me-name">{user?.name}</span>
          <span className="kf-me-role">{user?.code ?? user?.role}</span>
        </span>
        <Face user={user} />
      </button>
      {open && (
        <div className="kf-card" role="dialog" aria-label="Your profile">
          <div className="kf-card-who">
            <Face user={user} />
            <span className="kf-card-text">
              <span className="kf-card-name">{user?.name ?? "Signed in"}</span>
              <span className="kf-card-sub">{[user?.code, user?.role].filter(Boolean).join(" · ")}</span>
              {user?.email && <span className="kf-card-mail">{user.email}</span>}
            </span>
          </div>
          <div className="kf-card-sec">
            <div className="kf-card-label">Theme</div>
            <div className="kf-seg">
              {(["light", "dark", "system"] as KitTheme[]).map((t) => (
                <button key={t} type="button" aria-pressed={theme === t} className={theme === t ? "is-on" : ""} onClick={() => pick(t)}>
                  {t === "light" ? "Light" : t === "dark" ? "Dark" : "System"}
                </button>
              ))}
            </div>
          </div>
          <div className="kf-card-sec kf-card-links">
            {profileTo && <Link to={profileTo} onClick={() => setOpen(false)}>My profile</Link>}
            <button type="button" onClick={() => { setOpen(false); onSwitcher(); }}><span>Go to a page or app</span><kbd>{shortcut}</kbd></button>
            <a href={PORTAL}>All apps</a>
            <button type="button" className="kf-danger" onClick={onSignOut}>Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}

const CACHE = "cyrix.switcher.modules";
let pending: Promise<KitModule[]> | null = null;

/** The portal's tiles this person holds, asked once per tab (my_modules), shared with every module through sessionStorage. */
function modulesOnce(load?: () => Promise<KitModule[]>): Promise<KitModule[]> {
  try {
    const hit = sessionStorage.getItem(CACHE);
    if (hit) return Promise.resolve(JSON.parse(hit) as KitModule[]);
  } catch { /* fall through */ }
  if (!load) return Promise.resolve([]);
  pending ??= load().then((list) => {
    const clean = (list ?? []).filter((m) => m && m.path).map((m) => ({ code: m.code, name: m.name, path: m.path, description: m.description ?? null }));
    if (clean.length) { try { sessionStorage.setItem(CACHE, JSON.stringify(clean)); } catch { /* not kept */ } } else pending = null;
    return clean;
  }).catch(() => { pending = null; return []; });
  return pending;
}

type Hit = { id: string; label: string; group: string; go: () => void };

function Switcher({ app, appCode, pages, loadModules, onClose }: {
  app: string; appCode?: string; pages: KitItem[]; loadModules?: () => Promise<KitModule[]>; onClose: () => void;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [modules, setModules] = useState<KitModule[] | null>(null);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    let alive = true;
    void modulesOnce(loadModules).then((m) => { if (alive) setModules(m); });
    return () => { alive = false; };
  }, [loadModules]);
  const hits = useMemo<Hit[]>(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (s: string) => words.every((w) => s.toLowerCase().includes(w));
    const here = pages.filter((p) => match(`${p.label} ${app}`)).map((p) => ({ id: `p:${p.to}`, label: p.label, group: app, go: () => { onClose(); navigate(p.to); } }));
    const apps = [{ code: "home", name: "All apps", path: PORTAL } as KitModule, ...(modules ?? []).filter((m) => m.code !== appCode)]
      .filter((m) => match(`${m.name} ${m.description ?? ""}`))
      .map((m) => ({
        id: `m:${m.code}`, label: m.name, group: "Apps",
        // CYRA has its own accounts; the portal's tile does the hand-over, so go through the portal.
        go: () => { onClose(); window.location.assign(m.code === "cyra" ? "/" : new URL(m.path, window.location.origin).toString()); },
      }));
    return [...here, ...apps];
  }, [q, pages, modules, navigate, onClose, app, appCode]);
  useEffect(() => { setAt(0); }, [q]);
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); hits[at]?.go(); }
  };
  return createPortal(
    <div className="kf-switch" role="dialog" aria-modal="true" aria-label="Go to a page or app" onKeyDown={onKey}>
      <div className="kf-scrim" onClick={onClose} />
      <div className="kf-switch-box">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Go to a page or app…" aria-label="Search pages and apps" />
        <ul>
          {hits.map((h, i) => (
            <li key={h.id}>
              {(i === 0 || hits[i - 1].group !== h.group) && <div className="kf-switch-group">{h.group}</div>}
              <button type="button" className={i === at ? "is-on" : ""} onMouseMove={() => setAt(i)} onClick={h.go}>{h.label}</button>
            </li>
          ))}
          {!hits.length && <li className="kf-switch-none">Nothing matches.</li>}
          {modules === null && <li className="kf-switch-none">Loading your apps…</li>}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

export default function KitFrame({
  app, appCode, items, user, onSignOut, onTheme, loadModules, phoneBar, actions, profileTo, wide = false, lead, hidePhoneBar = false, children,
}: {
  /** The module's name: panel head, switcher group, tab title. */
  app: string;
  /** Its code in the portal's module list, left out of the switcher's Apps. */
  appCode?: string;
  items: KitItem[];
  user?: KitUser;
  onSignOut: () => void;
  /** Called when the profile card changes the theme, for apps that hold it in state. */
  onTheme?: (t: KitTheme) => void;
  /** The portal's my_modules(), for the switcher's Apps. */
  loadModules?: () => Promise<KitModule[]>;
  /** Which pages sit on the phone bar when there are more than five. */
  phoneBar?: string[];
  /** The module's own top-bar buttons (bell, theme switch), before the profile card. */
  actions?: ReactNode;
  profileTo?: string;
  /** Let the page use the whole width instead of an 80 rem column. */
  wide?: boolean;
  /** Before the mark, e.g. a Back button on a sub-page. */
  lead?: ReactNode;
  /** A full-screen flow that brings its own footer (Cyra's capture) hides the phone bar. */
  hidePhoneBar?: boolean;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const [switcher, setSwitcher] = useState(false);
  useEffect(() => { setSwitcher(false); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); setSwitcher(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Tab title: "Cyra · Spare · Requests". The longest matching path wins, so "/" never shadows a deeper page.
  const here = [...items].sort((a, b) => b.to.length - a.to.length).find((i) => isHere(i, pathname));
  useEffect(() => {
    document.title = ["Cyra", app, here && here.to !== "/" && here.label !== app ? here.label : null].filter(Boolean).join(" · ");
  }, [app, here]);

  return (
    <div className="kf-shell">
      <header className="kf-top">
        {lead}
        <a href={PORTAL} className="kf-home" aria-label="All Cyrix apps" title="All Cyrix apps"><CyraMark /></a>
        <button type="button" className="kf-search" onClick={() => setSwitcher(true)} aria-label="Go to a page or app" title={`Go to a page or app (${shortcut})`}>
          <Svg><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>
          <span className="kf-search-text">Go to…</span>
          <kbd>{shortcut}</kbd>
        </button>
        <div className="kf-top-right">
          {actions}
          <ProfileCard user={user} onSignOut={onSignOut} onSwitcher={() => setSwitcher(true)} onTheme={onTheme} profileTo={profileTo} />
          <button type="button" className="kf-icon-btn kf-signout" onClick={onSignOut} title="Sign out" aria-label="Sign out">
            <Svg d="M15 17l5-5-5-5M20 12H9M12 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6" />
          </button>
        </div>
      </header>
      <div className="kf-body">
        <SidePanel app={app} items={items} />
        <main className={`kf-main${wide ? " is-wide" : ""}${hidePhoneBar ? " no-bar" : ""}`}>{children}</main>
      </div>
      {!hidePhoneBar && <PhoneBar items={items} phoneBar={phoneBar} />}
      {switcher && <Switcher app={app} appCode={appCode} pages={items} loadModules={loadModules} onClose={() => setSwitcher(false)} />}
    </div>
  );
}
