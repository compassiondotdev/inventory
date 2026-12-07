import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { api, type Audit, type Bootstrap, type Event, type Item, type Loan, type Location, type Photo } from './api'

export type Check = 'never' | 'stale' | 'ok'
export type ItemX = Item & { photos: Photo[]; path: string; check: Check }
export type TreeNode = Location & { depth: number; path: string; photos: Photo[] }

export type Data = {
  items: ItemX[]
  locations: Location[]
  loans: Loan[]
  audits: Audit[]
  events: Event[]
  lastBackup: string
  today: string
  staleDays: number
  staleBefore: string
  tiers: Bootstrap['tiers']
  statuses: Bootstrap['statuses']
  conditions: string[]
  categories: string[]
  itemBy: Record<string, ItemX>
  locBy: Record<string, TreeNode>
  tree: TreeNode[]
  kids: Record<string, TreeNode[]>
  statusLabel: Record<string, string>
  tierLabel: Record<string, string>
  /** the items in each set, by set code */
  members: Record<string, ItemX[]>
  subtree: (code: string) => Set<string>
}

export const TIER_ORDER: Record<string, number> = { set: 0, asset: 1, bulk: 2, consumable: 3 }
export const codeNum = (code: string) => parseInt((code || '').slice(2), 10) || 0
export const isActive = (i: Item) => i.status !== 'retired'
/** A real thing to count or value: a set is only a group of other items, so it is left out of totals. */
export const isCountable = (i: Item) => isActive(i) && i.tier !== 'set'
export const NO_LOCATION = '— no location —'

export function buildTree(locs: Location[]): TreeNode[] {
  const known = new Set(locs.map((l) => l.code))
  const kids: Record<string, Location[]> = {}
  for (const l of locs) (kids[known.has(l.parent) ? l.parent : ''] ||= []).push(l)
  for (const k in kids) kids[k].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
  const out: TreeNode[] = []
  const seen = new Set<string>()
  const walk = (p: string, depth: number, prefix: string) => {
    for (const l of kids[p] || []) {
      if (seen.has(l.code)) continue
      seen.add(l.code)
      const path = prefix ? `${prefix} › ${l.name}` : l.name
      out.push({ ...l, photos: l.photos || [], depth, path })
      walk(l.code, depth + 1, path)
    }
  }
  walk('', 0, '')
  return out
}

function index(b: Bootstrap): Data {
  const locations = b.locations || []
  const tree = buildTree(locations)
  const locBy = Object.fromEntries(tree.map((t) => [t.code, t]))
  const kids: Record<string, TreeNode[]> = {}
  for (const t of tree) (kids[locBy[t.parent] ? t.parent : ''] ||= []).push(t)
  const cut = new Date(b.today)
  cut.setDate(cut.getDate() - b.staleDays)
  const staleBefore = cut.toISOString().slice(0, 10)
  const items: ItemX[] = (b.items || []).map((i) => ({
    ...i,
    photos: i.photos || [],
    path: locBy[i.location]?.path || NO_LOCATION,
    check: !i.lastChecked ? 'never' : i.lastChecked < staleBefore ? 'stale' : 'ok',
  }))
  const members: Record<string, ItemX[]> = {}
  for (const i of items) if (i.set) (members[i.set] ||= []).push(i)
  for (const list of Object.values(members)) list.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || codeNum(a.code) - codeNum(b.code))
  for (const i of items) if (i.tier === 'set') i.onLoan = (members[i.code] || []).filter((m) => m.onLoan > 0).length // members lent out
  const subCache: Record<string, Set<string>> = {}
  const subtree = (code: string) => {
    if (subCache[code]) return subCache[code]
    const out = new Set([code])
    const add = (c: string) => (kids[c] || []).forEach((k) => { out.add(k.code); add(k.code) })
    add(code)
    return (subCache[code] = out)
  }
  return {
    items, locations, tree, locBy, kids, subtree, staleBefore, members,
    loans: b.loans || [], audits: b.audits || [], events: b.events || [],
    lastBackup: b.lastBackup, today: b.today, staleDays: b.staleDays,
    tiers: b.tiers, statuses: b.statuses, conditions: b.conditions, categories: b.categories,
    itemBy: Object.fromEntries(items.map((i) => [i.code, i])),
    statusLabel: Object.fromEntries(b.statuses.map((s) => [s.key, s.label])),
    tierLabel: Object.fromEntries(b.tiers.map((s) => [s.key, s.label])),
  }
}

// The whole inventory loads in one request; photo links expire after a few hours, so it is refetched every 20 minutes.
export function useData() {
  const q = useQuery({
    queryKey: ['bootstrap'],
    queryFn: () => api<Bootstrap>('GET', '/api/bootstrap'),
    staleTime: 20 * 60e3,
    refetchInterval: 20 * 60e3,
  })
  const data = useMemo(() => (q.data ? index(q.data) : undefined), [q.data])
  return { ...q, data }
}

export const isOverdue = (l: Loan, today: string) => !l.returned && !!l.due && l.due < today

// useAction runs a change against the API, shows a toast, then reloads the inventory.
export function useAction<A = void, R = unknown>(fn: (a: A) => Promise<R>, opts: { success?: string | ((r: R, a: A) => string); onDone?: (r: R, a: A) => void } = {}) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r, a) => {
      await qc.invalidateQueries()
      const msg = typeof opts.success === 'function' ? opts.success(r, a) : opts.success
      if (msg) toast.success(msg)
      opts.onDone?.(r, a)
    },
    onError: (e) => toast.error((e as Error).message),
  })
}

export type ItemFilters = Record<string, string>

export function filterItems(d: Data, q: URLSearchParams | ItemFilters): ItemX[] {
  const get = (k: string) => (q instanceof URLSearchParams ? q.get(k) : q[k]) || ''
  let rows = d.items.slice()
  const text = get('q').trim().toLowerCase()
  if (text) rows = rows.filter((i) => [i.code, i.name, i.brand, i.model, i.serial, i.notes, i.legacyId, i.category]
    .some((v) => (v || '').toLowerCase().includes(text)))
  for (const f of ['tier', 'category'] as const) if (get(f)) rows = rows.filter((i) => i[f] === get(f))
  const cond = get('condition')
  if (cond === 'Poor') rows = rows.filter((i) => i.condition === 'Poor' || i.condition === 'Broken')
  else if (cond) rows = rows.filter((i) => i.condition === cond)
  const status = get('status')
  if (status === '') rows = rows.filter(isActive)
  else if (status !== 'all') rows = rows.filter((i) => i.status === status)
  const loc = get('loc')
  if (loc === 'none') rows = rows.filter((i) => !d.locBy[i.location])
  else if (loc) { const sub = d.subtree(loc); rows = rows.filter((i) => sub.has(i.location)) }
  const chk = get('checked')
  if (chk === 'never') rows = rows.filter((i) => i.check === 'never')
  if (chk === 'stale') rows = rows.filter((i) => i.check !== 'ok')
  if (chk === 'ok') rows = rows.filter((i) => i.check === 'ok')
  if (get('photo') === 'none') rows = rows.filter((i) => !i.photos.length)
  if (get('serial') === 'missing') rows = rows.filter((i) => i.tier === 'asset' && !i.serial)
  if (get('loan') === 'out') rows = rows.filter((i) => i.onLoan > 0)
  const sorts: Record<string, (a: ItemX, b: ItemX) => number> = {
    code: (a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || codeNum(a.code) - codeNum(b.code),
    name: (a, b) => a.name.localeCompare(b.name),
    category: (a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name),
    checked: (a, b) => (a.lastChecked || '').localeCompare(b.lastChecked || ''),
    updated: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
    location: (a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name),
  }
  return rows.sort(sorts[get('sort')] || sorts.location)
}

export type Fold = { item: ItemX; members?: { item: ItemX; away: boolean }[] }

/**
 * Folds set members under their set, keeping the list's order (a set takes the place of its first member).
 * `here` says which items are in the place being looked at; members that are not are marked `away`
 * (by default: away from the set's own location). Retired members only show when they are here.
 */
export function foldSets(d: Data, list: ItemX[], here?: (i: ItemX) => boolean): Fold[] {
  const out: Fold[] = []
  const seen = new Set<string>()
  for (const i of list) {
    const set = i.tier === 'set' ? i : i.set ? d.itemBy[i.set] : undefined
    if (!set) { out.push({ item: i }); continue }
    if (seen.has(set.code)) continue
    seen.add(set.code)
    const isHere = here || ((m: ItemX) => m.location === set.location)
    out.push({
      item: set,
      members: (d.members[set.code] || [])
        .map((m) => ({ item: m, away: !isHere(m) }))
        .filter((m) => !m.away || isActive(m.item)),
    })
  }
  return out
}
