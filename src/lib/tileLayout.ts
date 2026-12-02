import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

/* Per row and Wide tiles on a computer (the user, 2 Dec: "choose grid size … min 3 max 5 in same row";
   "small large not needed, wide only"). They follow the account (employees.tile_layout, 0319), like the tile
   order; this browser's copy shows until the account's arrives. A phone keeps two to a row. */
export type TileSize = 'l' | 'w'
export type SavedLayout = { cols?: number; wide?: string[] } | null
type Layout = { cols: 3 | 4 | 5; wide: string[] }
const DEFAULT: Layout = { cols: 3, wide: [] }
const keyOf = (uid: string | undefined) => `cyrix.tileLayout.${uid ?? 'anon'}`

function clean(v: SavedLayout | { sizes?: Record<string, string> } | undefined): Layout | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { cols?: number; wide?: unknown; sizes?: Record<string, string> }
  const cols = o.cols === 4 || o.cols === 5 ? o.cols : 3
  const wide = Array.isArray(o.wide) ? o.wide.filter((x): x is string => typeof x === 'string')
    : o.sizes ? Object.keys(o.sizes).filter(k => o.sizes![k] === 'w') : []
  return { cols, wide }
}
function local(uid: string | undefined): Layout | null {
  try { return clean(JSON.parse(localStorage.getItem(keyOf(uid)) ?? 'null')) } catch { return null }
}

export function useTileLayout(uid: string | undefined, saved: SavedLayout) {
  const [layout, setLayout] = useState<Layout>(() => clean(saved) ?? local(uid) ?? DEFAULT)
  // The account's choice wins once it arrives; somebody who set one only in this browser has it carried up once.
  useEffect(() => {
    const acc = clean(saved)
    if (acc) { setLayout(acc); return }
    const mine = local(uid)
    if (mine) { setLayout(mine); if (uid) void supabase.rpc('set_tile_layout', { p_layout: mine }) }
    else setLayout(DEFAULT)
  }, [uid, saved])
  const keep = useCallback((next: Layout) => {
    setLayout(next)
    try { localStorage.setItem(keyOf(uid), JSON.stringify(next)) } catch { /* this visit only */ }
    if (uid) void supabase.rpc('set_tile_layout', { p_layout: next })
  }, [uid])
  return {
    cols: layout.cols,
    sizeOf: (code: string): TileSize => layout.wide.includes(code) ? 'w' : 'l',
    setCols: (cols: 3 | 4 | 5) => keep({ ...layout, cols }),
    setSize: (code: string, size: TileSize) => keep({ ...layout, wide: size === 'w' ? [...layout.wide.filter(c => c !== code), code] : layout.wide.filter(c => c !== code) }),
    changed: layout.cols !== 3 || layout.wide.length > 0,
    resetLayout: () => keep(DEFAULT),
  }
}
