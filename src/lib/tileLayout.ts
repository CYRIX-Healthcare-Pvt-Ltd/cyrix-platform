import { useCallback, useEffect, useState } from 'react'

/* Per row and tile sizes on a computer (the user, 2 Dec: "choose grid size … min 3 max 5 in same row … small and
   large icons … extend kpi tile to 2 columns"). Kept in this browser for now; a phone keeps two to a row. */
// Wide or not, nothing else (the user, 2 Dec: "small large not needed, wide only").
export type TileSize = 'l' | 'w'
type Layout = { cols: 3 | 4 | 5; sizes: Record<string, TileSize> }
const DEFAULT: Layout = { cols: 3, sizes: {} }
const keyOf = (uid: string | undefined) => `cyrix.tileLayout.${uid ?? 'anon'}`

function load(uid: string | undefined): Layout {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(uid)) ?? 'null') as Partial<Layout> | null
    if (!v) return DEFAULT
    return { cols: v.cols === 4 || v.cols === 5 ? v.cols : 3, sizes: v.sizes && typeof v.sizes === 'object' ? v.sizes : {} }
  } catch { return DEFAULT }
}

export function useTileLayout(uid: string | undefined) {
  const [layout, setLayout] = useState<Layout>(() => load(uid))
  useEffect(() => { setLayout(load(uid)) }, [uid])
  const keep = useCallback((next: Layout) => {
    setLayout(next)
    try { localStorage.setItem(keyOf(uid), JSON.stringify(next)) } catch { /* this visit only */ }
  }, [uid])
  return {
    cols: layout.cols,
    sizeOf: (code: string): TileSize => layout.sizes[code] === 'w' ? 'w' : 'l',
    setCols: (cols: 3 | 4 | 5) => keep({ ...layout, cols }),
    setSize: (code: string, size: TileSize) => keep({ ...layout, sizes: { ...layout.sizes, [code]: size } }),
    changed: layout.cols !== 3 || Object.values(layout.sizes).some(v => v === 'w'),
    resetLayout: () => keep(DEFAULT),
  }
}
