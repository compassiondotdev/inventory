import { useRef } from 'react'
import { filterItems, isActive, TIER_ORDER, type Data, type ItemX } from './data'

// Stepping from one item to the next. The list you came from travels in the item's address:
//   /i/A-001?in=items&status=needs_repair&sort=name   → the Items list with those filters
//   /i/A-001?in=L-03                                  → the items in that location
//   /i/A-001                                          → (e.g. from a QR label) the items in the item's own location

const FILTER_KEYS = ['q', 'tier', 'category', 'condition', 'status', 'loc', 'checked', 'photo', 'serial', 'loan', 'sort']

/** The list context for the Items page with its current filters. */
export function itemsContext(q: URLSearchParams) {
  const p = new URLSearchParams([['in', 'items']])
  for (const k of FILTER_KEYS) { const v = q.get(k); if (v) p.set(k, v) }
  return p.toString()
}

export const locationContext = (code: string) => `in=${encodeURIComponent(code)}`

export const itemHref = (code: string, ctx?: string) => `/i/${encodeURIComponent(code)}${ctx ? `?${ctx}` : ''}`

/** Items directly in a location, in the order the location page shows them. */
export function itemsIn(d: Data, loc: string): ItemX[] {
  return d.items.filter((i) => i.location === loc && isActive(i))
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.name.localeCompare(b.name))
}

export type Browse = {
  ctx: string // to pass along on links that should keep the list (edit page and back)
  label: string
  back: string // the list itself
  pos: number // 1-based; 0 when the item has dropped out of the list
  total: number
  prev?: string
  next?: string
}

export function useBrowse(d: Data, code: string, q: URLSearchParams): Browse | null {
  const it = d.itemBy[code]
  const from = q.get('in') || ''
  let codes: string[]
  let label: string
  let back: string
  let ctx = ''
  if (from === 'items') {
    ctx = itemsContext(q)
    const filters = new URLSearchParams(ctx)
    filters.delete('in')
    codes = filterItems(d, filters).map((i) => i.code)
    const filtered = [...filters.keys()].some((k) => k !== 'sort')
    label = filtered ? 'Items (filtered)' : 'All items'
    back = `/items${filters.toString() ? `?${filters}` : ''}`
  } else {
    const loc = from && d.locBy[from] ? from : it?.location || ''
    if (from && d.locBy[from]) ctx = locationContext(from)
    codes = loc ? itemsIn(d, loc).map((i) => i.code) : []
    label = d.locBy[loc]?.name || ''
    back = loc ? `/l/${loc}` : '/items'
  }

  const n = useNeighbours(codes, code, ctx)
  if (!codes.length || (codes.length === 1 && n.pos === 1)) return null
  return { ctx, label, back, ...n }
}

/** Where `code` sits in `codes`, and its neighbours.
 *  When an action takes the item out of the list (counted it while browsing "never counted", moved it elsewhere),
 *  the place is kept: the next item is the one that slid into its position. */
export function useNeighbours(codes: string[], code: string, key = '') {
  const last = useRef<{ key: string; i: number } | null>(null)
  const i = codes.indexOf(code)
  if (i >= 0) {
    last.current = { key, i }
    return { pos: i + 1, total: codes.length, prev: codes[i - 1] as string | undefined, next: codes[i + 1] as string | undefined }
  }
  const at = last.current && last.current.key === key ? Math.min(last.current.i, codes.length) : -1
  return { pos: 0, total: codes.length, prev: at > 0 ? codes[at - 1] : undefined, next: at >= 0 ? codes[at] : undefined }
}

/** True when a key press should not be taken as "next/previous" (typing, or a menu/dialog on top). */
export function arrowsBusy(e: KeyboardEvent, dialogsAllowed = 0) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return true
  const t = e.target as HTMLElement | null
  if (t?.closest('input, textarea, select, [contenteditable="true"], [role="tablist"], [role="slider"]')) return true
  if (document.querySelector('[role="alertdialog"], [role="menu"], [role="listbox"]')) return true
  return document.querySelectorAll('[role="dialog"]').length > dialogsAllowed
}
