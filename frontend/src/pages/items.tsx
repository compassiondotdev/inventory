import { Boxes, CheckCheck, ChevronDown, ChevronRight, LayoutGrid, List, MapPin, Package, Plus, QrCode, Rows3, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useD } from '@/App'
import {
  Code, ConditionBadge, Empty, PageHeader, Pick, StatusBadge, Thumb, TierBadge, locationChoices, optChoices, type Choice,
} from '@/components/bits'
import { ItemPreview } from '@/components/item-preview'
import { GroupDialog } from '@/components/sets'
import { itemHref, itemsContext } from '@/lib/browse'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { api } from '@/lib/api'
import { filterItems, useAction, type Data, type ItemX } from '@/lib/data'
import { day, when } from '@/lib/format'
import { cn } from '@/lib/utils'

const ONLY: Choice[] = [
  { value: 'photo', label: 'Without photo' },
  { value: 'serial', label: 'Assets without serial' },
  { value: 'loan', label: 'On loan' },
]
const SORTS: Choice[] = [
  { value: 'location', label: 'Sort: location' }, { value: 'code', label: 'Sort: code' }, { value: 'name', label: 'Sort: name' },
  { value: 'category', label: 'Sort: category' }, { value: 'checked', label: 'Sort: least recently counted' }, { value: 'updated', label: 'Sort: recently changed' },
]

export default function Items() {
  const d = useD()
  const [q, setQ] = useSearchParams()
  const nav = useNavigate()
  const view = q.get('view') || 'table'
  const all = useMemo(() => filterItems(d, q), [d, q])
  // a set shows as one row with its members folded under it: a member that matches brings up its set's row instead
  const rows = useMemo(() => {
    const seen = new Set<string>()
    return all.map((i) => (i.set && d.itemBy[i.set]) || i).filter((i) => !seen.has(i.code) && !!seen.add(i.code))
  }, [all, d])
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [preview, setPreview] = useState<string | null>(null)
  const [text, setText] = useState(q.get('q') || '')

  // keep the search box and the URL in step (debounced)
  useEffect(() => { setText(q.get('q') || '') }, [q])
  useEffect(() => {
    const t = setTimeout(() => { if ((q.get('q') || '') !== text) set({ q: text }) }, 250)
    return () => clearTimeout(t)
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Record<string, string>) => {
    const p = new URLSearchParams(q)
    for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k) }
    setQ(p, { replace: true })
  }
  const only = q.get('photo') ? 'photo' : q.get('serial') ? 'serial' : q.get('loan') ? 'loan' : ''
  const setOnly = (v: string) => set({ photo: v === 'photo' ? 'none' : '', serial: v === 'serial' ? 'missing' : '', loan: v === 'loan' ? 'out' : '' })
  const cats = [...new Set([...d.categories, ...d.items.map((i) => i.category).filter(Boolean)])]
  const filtered = [...q.keys()].some((k) => !['view', 'sort'].includes(k))

  const visible = new Set(rows.map((r) => r.code))
  const selected = [...sel].filter((c) => visible.has(c))
  const toggle = (code: string, on: boolean) => setSel((s) => { const n = new Set(s); if (on) n.add(code); else n.delete(code); return n })
  const toggleAll = (list: ItemX[], on: boolean) => setSel((s) => { const n = new Set(s); list.forEach((i) => (on ? n.add(i.code) : n.delete(i.code))); return n })

  const ctx = itemsContext(q) // item pages opened from here can step through this same list
  const loc = q.get('loc')
  const here = useMemo(() => {
    if (!loc) return undefined
    if (loc === 'none') return (i: ItemX) => !d.locBy[i.location]
    const sub = d.subtree(loc)
    return (i: ItemX) => sub.has(i.location)
  }, [d, loc])
  const order = (view === 'grouped' ? Object.values(groupBy(rows)).flat() : rows).map((i) => i.code) // as shown on screen
  const open = (i: ItemX) => {
    if (window.matchMedia('(min-width: 1024px)').matches) setPreview(i.code)
    else nav(itemHref(i.code, ctx))
  }

  const labelsHref = `/labels?${new URLSearchParams([...q.entries()].filter(([k]) => k !== 'view'))}`

  return (
    <>
      <PageHeader
        title={<>Items <span className="ml-1 text-lg font-normal text-muted-foreground tabular">{rows.length}</span></>}
        subtitle="Everything the team owns. Click a row for a quick look; filters stay in the link, so you can share a view."
        actions={
          <>
            <Button variant="outline" asChild><Link to={labelsHref}><QrCode /> Labels for these</Link></Button>
            <Button asChild><Link to={`/new${q.get('loc') && q.get('loc') !== 'none' ? `?location=${q.get('loc')}` : ''}`}><Plus /> Add item</Link></Button>
          </>
        }
      />

      {/* toolbar */}
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search name, brand, serial, notes…" className="h-9 bg-card pl-9" />
          </div>
          <div className="flex items-center gap-2">
            <Pick size="default" className="h-9 w-auto bg-card" value={q.get('sort') || 'location'} onChange={(v) => set({ sort: v === 'location' ? '' : v })} choices={SORTS} />
            <ToggleGroup type="single" variant="outline" value={view} onValueChange={(v) => v && set({ view: v === 'table' ? '' : v })} className="bg-card">
              <ToggleGroupItem value="table" aria-label="Table" title="Table"><List /></ToggleGroupItem>
              <ToggleGroupItem value="gallery" aria-label="Photos" title="Photos"><LayoutGrid /></ToggleGroupItem>
              <ToggleGroupItem value="grouped" aria-label="By location" title="By location"><Rows3 /></ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          <Filter value={q.get('tier') || ''} onChange={(v) => set({ tier: v })} blank="All tiers" choices={optChoices(d.tiers)} />
          <Filter value={q.get('category') || ''} onChange={(v) => set({ category: v })} blank="All categories" choices={optChoices(cats)} />
          <Filter value={q.get('loc') || ''} onChange={(v) => set({ loc: v })} blank="Everywhere" choices={[{ value: 'none', label: 'No location' }, ...locationChoices(d)]} />
          <Filter value={q.get('status') || ''} onChange={(v) => set({ status: v })} blank="In use (not retired)" choices={[{ value: 'all', label: 'Any status' }, ...optChoices(d.statuses)]} />
          <Filter value={q.get('condition') || ''} onChange={(v) => set({ condition: v })} blank="Any condition" choices={optChoices(d.conditions).map((c) => c.value === 'Poor' ? { ...c, label: 'Poor or broken' } : c)} />
          <Filter value={q.get('checked') || ''} onChange={(v) => set({ checked: v })} blank="Counted: any" choices={[{ value: 'never', label: 'Never counted' }, { value: 'stale', label: 'Not counted recently' }, { value: 'ok', label: 'Counted recently' }]} />
          <Filter value={only} onChange={setOnly} blank="More filters" choices={ONLY} />
          {filtered && (
            <Button variant="ghost" size="sm" className="h-8 shrink-0 text-muted-foreground" onClick={() => setQ(view !== 'table' ? { view } : {}, { replace: true })}>
              <X /> Clear
            </Button>
          )}
        </div>
      </div>

      {!rows.length ? (
        <Empty icon={<Package />} title="No items match these filters">
          <button className="underline" onClick={() => setQ({}, { replace: true })}>Clear the filters</button> or add a new item.
        </Empty>
      ) : view === 'gallery' ? (
        <Gallery d={d} rows={rows} ctx={ctx} />
      ) : view === 'grouped' ? (
        <div className="space-y-6">
          {Object.entries(groupBy(rows)).map(([path, list]) => (
            <section key={path}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <MapPin className="size-4 text-muted-foreground" /> {path} <span className="font-normal text-muted-foreground">{list.length}</span>
              </h2>
              <ItemTable d={d} rows={list} sel={sel} toggle={toggle} toggleAll={toggleAll} open={open} ctx={ctx} active={preview} hideLocation />
            </section>
          ))}
        </div>
      ) : (
        <ItemTable d={d} rows={rows} sel={sel} toggle={toggle} toggleAll={toggleAll} open={open} ctx={ctx} active={preview} here={here} />
      )}

      <BulkBar codes={selected} clear={() => setSel(new Set())} />
      <ItemPreview code={preview} list={order} onStep={setPreview} onClose={() => setPreview(null)} ctx={ctx} />
    </>
  )
}

function Filter(props: { value: string; onChange: (v: string) => void; blank: string; choices: Choice[] }) {
  return (
    <Pick
      {...props}
      size="sm"
      className={cn('h-8 w-auto shrink-0 rounded-full bg-card px-3 text-[0.8rem]', props.value && 'border-foreground/30 bg-accent font-medium')}
    />
  )
}

function groupBy(rows: ItemX[]) {
  const g: Record<string, ItemX[]> = {}
  for (const i of rows) (g[i.path] ||= []).push(i)
  return Object.fromEntries(Object.entries(g).sort(([a], [b]) => a.localeCompare(b)))
}

function ItemTable({ d, rows, sel, toggle, toggleAll, open, ctx, active, hideLocation, here }: {
  d: Data; rows: ItemX[]; sel: Set<string>; toggle: (c: string, on: boolean) => void
  toggleAll: (l: ItemX[], on: boolean) => void; open: (i: ItemX) => void; ctx: string; active?: string | null; hideLocation?: boolean
  /** which members count as "here" when a set is unfolded (default: with the set) */
  here?: (i: ItemX) => boolean
}) {
  const all = rows.every((r) => sel.has(r.code))
  const some = rows.some((r) => sel.has(r.code))
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set())
  const fold = (code: string) => setUnfolded((s) => { const n = new Set(s); if (n.has(code)) n.delete(code); else n.add(code); return n })
  return (
    <>
      {/* desktop / tablet table */}
      <div className="hidden overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs md:block">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs whitespace-nowrap text-muted-foreground">
            <tr>
              <th className="w-10 py-2.5 pl-4"><Checkbox checked={all ? true : some ? 'indeterminate' : false} onCheckedChange={(v) => toggleAll(rows, !!v)} aria-label="Select all" /></th>
              <th className="py-2.5 pr-3 font-medium">Item</th>
              <th className="px-3 py-2.5 font-medium">Code</th>
              {!hideLocation && <th className="hidden px-3 py-2.5 font-medium 2xl:table-cell">Location</th>}
              <th className="px-3 py-2.5 text-right font-medium">Qty</th>
              <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Condition</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Last counted</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.flatMap((r) => [r, ...(r.tier === 'set' && unfolded.has(r.code)
              ? (d.members[r.code] || []).map((m) => ({ ...m, child: true, away: here ? !here(m) : m.location !== r.location })) : [])])
              .map((i: ItemX & { child?: boolean; away?: boolean }) => (
              <tr key={(i.child ? 'm-' : '') + i.code} onClick={() => open(i)} data-active={active === i.code || undefined}
                ref={active === i.code ? (el) => { el?.scrollIntoView({ block: 'nearest' }) } : undefined}
                className={cn('group cursor-pointer scroll-my-24 hover:bg-accent/50', i.child && 'bg-muted/30', i.away && 'text-muted-foreground [&_img]:opacity-40 [&_img]:grayscale', sel.has(i.code) && 'bg-brand/[0.06]', active === i.code && 'bg-accent shadow-[inset_3px_0_0_var(--color-brand)]')}>
                <td className="py-2 pl-4" onClick={(e) => e.stopPropagation()}>
                  {!i.child && <Checkbox checked={sel.has(i.code)} onCheckedChange={(v) => toggle(i.code, !!v)} aria-label={`Select ${i.code}`} />}
                </td>
                <td className={cn('py-2 pr-3', i.child && 'pl-9')}>
                  <div className={cn('flex items-center gap-3', i.child && 'border-l-2 border-brand/25 pl-3')}>
                    {i.tier === 'set' ? (
                      <button type="button" onClick={(e) => { e.stopPropagation(); fold(i.code) }} aria-expanded={unfolded.has(i.code)}
                        aria-label={`${unfolded.has(i.code) ? 'Hide' : 'Show'} the items in ${i.name}`}
                        className="relative grid size-10 shrink-0 place-items-center rounded-md bg-brand/10 text-brand hover:bg-brand/15">
                        {i.photos[0] ? <Thumb photo={i.photos[0]} /> : <Boxes className="size-5" />}
                        <ChevronDown className={cn('absolute -right-1.5 -bottom-1.5 size-4 rounded-full bg-card p-0.5 text-foreground shadow ring-1 ring-foreground/10 transition-transform', !unfolded.has(i.code) && '-rotate-90')} />
                      </button>
                    ) : <Thumb photo={i.photos[0]} className={i.child ? 'size-8' : undefined} />}
                    <div className="min-w-0">
                      <Link to={itemHref(i.code, ctx)} onClick={(e) => e.stopPropagation()} className="block truncate font-medium hover:underline">
                        {i.name}{i.tier === 'set' && <span className="ml-1.5 font-normal text-muted-foreground tabular">×{d.members[i.code]?.length || 0}</span>}
                      </Link>
                      <div className="truncate text-xs text-muted-foreground">
                        {i.set && !i.child && <span className="text-brand">In set {i.set} · </span>}
                        {i.away && <span className="font-medium text-amber-700 dark:text-amber-400">In another location: {i.path} · </span>}
                        {i.tier === 'set' ? (d.members[i.code] || []).map((m) => m.code).join(', ') || 'No items yet'
                          : [[i.brand, i.model].filter(Boolean).join(' '), i.serial && `SN ${i.serial}`].filter(Boolean).join(' · ') || i.category || ' '}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2"><Code className="text-foreground">{i.code}</Code><div><TierBadge d={d} tier={i.tier} /></div></td>
                {!hideLocation && <td className="hidden max-w-56 truncate px-3 py-2 text-muted-foreground 2xl:table-cell">{i.path}</td>}
                <td className="px-3 py-2 text-right tabular">
                  {i.tier === 'set' ? <span className="text-muted-foreground">×{d.members[i.code]?.length || 0}</span> : i.quantity ?? <span className="text-muted-foreground">?</span>}
                  {i.onLoan > 0 && <div className="text-[11px] text-sky-600 dark:text-sky-400">{i.onLoan} out</div>}
                </td>
                <td className="hidden px-3 py-2 lg:table-cell"><ConditionBadge condition={i.condition} /></td>
                <td className="px-3 py-2"><StatusBadge d={d} status={i.status} /></td>
                <td className="hidden px-3 py-2 whitespace-nowrap lg:table-cell">
                  {i.check === 'never' ? <span className="text-amber-600 dark:text-amber-400">Never</span>
                    : <span className={i.check === 'stale' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'} title={day(i.lastChecked)}>{when(i.lastChecked, d.today)}</span>}
                </td>
                <td className="pr-3 text-muted-foreground/50 group-hover:text-muted-foreground"><ChevronRight className="size-4" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* phone list */}
      <ul className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] md:hidden">
        {rows.map((i) => (
          <li key={i.code} className={cn('flex items-center gap-3 px-3 py-2.5', sel.has(i.code) && 'bg-brand/[0.06]')}>
            <Checkbox checked={sel.has(i.code)} onCheckedChange={(v) => toggle(i.code, !!v)} aria-label={`Select ${i.code}`} />
            <Link to={itemHref(i.code, ctx)} className="flex min-w-0 flex-1 items-center gap-3">
              <Thumb photo={i.photos[0]} className="size-12" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{i.name}</div>
                <div className="truncate text-xs text-muted-foreground"><span className="font-mono">{i.code}</span> · {i.path}</div>
                <div className="mt-1 flex items-center gap-2"><StatusBadge d={d} status={i.status} />{i.check !== 'ok' && <span className="text-xs text-amber-600">· not counted</span>}</div>
              </div>
              <div className="text-right text-sm tabular">
                {i.tier === 'set' ? `×${d.members[i.code]?.length || 0}` : i.quantity ?? '?'}
                <div className="text-[10px] text-muted-foreground">{i.tier === 'set' ? 'set' : 'qty'}</div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

function Gallery({ d, rows, ctx }: { d: Data; rows: ItemX[]; ctx: string }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {rows.map((i) => (
        <Link key={i.code} to={itemHref(i.code, ctx)} className="group overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs transition hover:ring-foreground/20">
          <div className="relative aspect-[4/3] bg-muted">
            {i.photos[0] ? <img src={i.photos[0].thumbUrl || i.photos[0].url} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-[1.03]" />
              : <div className="flex size-full items-center justify-center text-xs text-muted-foreground">No photo</div>}
            <span className="absolute top-2 left-2 rounded-md bg-background/85 px-1.5 py-0.5 font-mono text-[11px] font-medium backdrop-blur">{i.code}</span>
          </div>
          <div className="p-3">
            <div className="truncate text-sm font-medium">{i.name}</div>
            <div className="truncate text-xs text-muted-foreground">{i.path}</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <StatusBadge d={d} status={i.status} />
              <span className="text-xs text-muted-foreground tabular">{i.tier === 'set' ? `set of ${d.members[i.code]?.length || 0}` : `qty ${i.quantity ?? '?'}`}</span>
            </div>
          </div>
        </Link>
      ))}
    </div>
  )
}

function BulkBar({ codes, clear }: { codes: string[]; clear: () => void }) {
  const d = useD()
  const nav = useNavigate()
  const bulk = useAction(
    (b: { action: string; location?: string; status?: string }) => api<{ changed: number }>('POST', '/api/bulk', { codes, ...b }),
    { success: (r) => `Updated ${r.changed} item${r.changed === 1 ? '' : 's'}.`, onDone: clear },
  )
  const [grouping, setGrouping] = useState(false)
  const groupable = codes.filter((c) => d.itemBy[c]?.tier !== 'set')
  if (!codes.length) return null
  return (
    <div className="fixed inset-x-0 bottom-20 z-40 flex justify-center px-3 lg:bottom-6 lg:pl-60 noprint">
      <div className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl bg-night p-1.5 pl-4 text-white shadow-2xl ring-1 ring-white/10">
        <span className="shrink-0 text-sm font-medium tabular">{codes.length} selected</span>
        <span className="mx-1 h-5 w-px shrink-0 bg-white/15" />
        <Button size="sm" variant="ghost" className="shrink-0 text-white hover:bg-white/10 hover:text-white" disabled={bulk.isPending} onClick={() => bulk.mutate({ action: 'check' })}>
          <CheckCheck /> Counted today
        </Button>
        <div className="shrink-0 [&_button]:border-white/15 [&_button]:bg-white/5 [&_button]:text-white [&_svg]:text-white/70">
          <Pick size="sm" className="w-auto" value="" blank="Move to…" choices={locationChoices(d)} onChange={(v) => v && bulk.mutate({ action: 'move', location: v })} />
        </div>
        <div className="shrink-0 [&_button]:border-white/15 [&_button]:bg-white/5 [&_button]:text-white [&_svg]:text-white/70">
          <Pick size="sm" className="w-auto" value="" blank="Set status…" choices={optChoices(d.statuses)} onChange={(v) => v && bulk.mutate({ action: 'status', status: v })} />
        </div>
        {groupable.length >= 1 && (
          <Button size="sm" variant="ghost" className="shrink-0 text-white hover:bg-white/10 hover:text-white" onClick={() => setGrouping(true)}>
            <Boxes /> Group as set
          </Button>
        )}
        <Button size="sm" variant="ghost" className="shrink-0 text-white hover:bg-white/10 hover:text-white" onClick={() => nav(`/labels?codes=${codes.join(',')}`)}>
          <QrCode /> Labels
        </Button>
        <Button size="icon-sm" variant="ghost" className="shrink-0 text-white/70 hover:bg-white/10 hover:text-white" onClick={clear} aria-label="Clear selection"><X /></Button>
      </div>
      <GroupDialog codes={groupable} open={grouping} onOpenChange={setGrouping} onDone={clear} />
    </div>
  )
}
