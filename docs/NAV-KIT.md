# The shared Cyra frame (nav kit)

Since 5 Dec 2026 every Cyrix app wears one frame, so moving between them
feels like one app. This page says what the frame is, where each app keeps
it, and how to change it.

## What it is

- **The Cyra mark** ("Cyra. by Cyrix") top left. It goes home to
  `app.cyrix.in`. On the portal, five taps open `/org` and a two-second hold
  opens `/credits`.
- **The side menu**: Expanded, Collapsed, or Expand on hover. The choice is
  kept in `localStorage` as `cyrix.nav`, so it follows the person across apps.
  Open width is 13 rem (v3.2, 5 Dec 2026).
- **The theme** (light or dark), kept as `cyrix.theme` and shared the same way.
- **Ctrl+K switcher**: jump to any app or page the person has.
- **Tab titles** read `Cyra · App · Page`.

No database change is involved: it is front-end files only.

## Where each app keeps it

| Kit | Apps | Files |
|---|---|---|
| Tailwind kit | KPI, My Task, Travel, Workplace, Revive Lab, Projects | `src/components/AppFrame.tsx`, `CyraMark.tsx`, `components/kit/*`, the wordmark images and one CSS block |
| Plain-CSS kit | Spare Mapping, Cyra Assist | `components/KitFrame.tsx` and `kit-frame.css`; each app maps its colours onto the `--kf-*` variables |
| BEMMP | BEMMP Dashboard | `CyraMark.jsx`, `KitAccount.jsx`, `kit-frame.css`; its own `SideNav` publishes the tabs to the switcher |
| Own ports | Pulse, the portal's Ops page | Pulse: `Pulse/frontend` (`tokens.css`, `Layout.tsx`, `CyraMark.tsx`). Portal: `src/CyraMark.tsx`, `src/Switcher.tsx`, `src/OpsNav.tsx` |

## Changing it

1. Change the kit files in one app of a kit and copy them **unchanged** to the
   other apps of that kit. Then make the same change by hand in BEMMP, Pulse
   and the Ops page.
2. One draft PR per app; check each on its Vercel preview while signed in to
   the portal in the same browser.
3. Pulse is not on Vercel: after merging, rebuild `pulse-web` on cyrix-svc01
   (see the Pulse README's Deploy section).
4. Cyra Assist installed as an app shows the old frame on first load, then
   updates itself.

Watch for: an outer sticky wrapper in the Tailwind apps needs `z-20` so the open
menu stays above the page's own raised boxes.
