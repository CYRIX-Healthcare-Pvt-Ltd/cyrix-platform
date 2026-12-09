// The few react-router pieces KitFrame uses, on plain history: the portal serves its pages by pathname and has no router.
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'

const MOVED = 'kit:moved'
export function go(to: string, replace = false) {
  if (to === window.location.pathname) return
  if (replace) window.history.replaceState(null, '', to)
  else window.history.pushState(null, '', to)
  window.dispatchEvent(new Event(MOVED))
  window.scrollTo(0, 0)
}
export function useLocation() {
  const [pathname, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const seen = () => setPath(window.location.pathname)
    window.addEventListener('popstate', seen); window.addEventListener(MOVED, seen)
    return () => { window.removeEventListener('popstate', seen); window.removeEventListener(MOVED, seen) }
  }, [])
  return { pathname }
}
export function useNavigate() {
  return (to: string | number) => (typeof to === 'number' ? window.history.go(to) : go(to))
}
type LinkProps = { to: string; end?: boolean; className?: string; title?: string; 'aria-label'?: string; onClick?: () => void; children?: ReactNode }
export function Link({ to, end: _end, onClick, children, ...rest }: LinkProps) {
  return (
    <a href={to} {...rest} onClick={(e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault(); onClick?.(); go(to)
    }}>{children}</a>
  )
}
export const NavLink = Link
