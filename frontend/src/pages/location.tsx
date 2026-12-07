import { useQuery } from '@tanstack/react-query'
import { Box, ChevronRight, ClipboardCheck, DoorOpen, List, MoreHorizontal, Pencil, Plus, QrCode, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useD } from '@/App'
import { Bar, CountedBadge, Empty, PageHeader, Panel, Stat, StatusBadge, Thumb } from '@/components/bits'
import { Confirm } from '@/components/dialogs'
import { Photos } from '@/components/photos'
import { Timeline } from '@/components/timeline'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, type Event } from '@/lib/api'
import { itemHref, locationContext } from '@/lib/browse'
import { TIER_ORDER, foldSets, isActive, isCountable, useAction, type TreeNode } from '@/lib/data'
import { FoldedList, ItemThumb } from '@/components/sets'
import { when } from '@/lib/format'

export default function LocationPage() {
  const d = useD()
  const { code = '' } = useParams()
  const nav = useNavigate()
  const l = d.locBy[code]
  const [del, setDel] = useState(false)
  const hist = useQuery({
    queryKey: ['location', code],
    queryFn: () => api<{ events: Event[] }>('GET', `/api/locations/${encodeURIComponent(code)}`),
    enabled: !!l,
  })
  const remove = useAction(() => api('DELETE', `/api/locations/${encodeURIComponent(code)}`), { success: 'Location deleted.', onDone: () => nav('/locations') })
  if (!l) return <Empty title={`No location ${code}`}><Link to="/locations" className="underline">All locations</Link></Empty>

  const kids = d.kids[code] || []
  const here = d.items.filter((i) => i.location === code && isActive(i))
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.name.localeCompare(b.name))
  const sub = d.subtree(code)
  const inside = d.items.filter((i) => sub.has(i.location) && isCountable(i))
  const ok = inside.filter((i) => i.check === 'ok').length
  const pct = inside.length ? Math.round((100 * ok) / inside.length) : 0
  const audits = d.audits.filter((a) => a.location === code).slice(0, 6)
  const ancestors: TreeNode[] = []
  for (let p = d.locBy[l.parent]; p && ancestors.length < 20; p = d.locBy[p.parent]) ancestors.unshift(p)
  const crumbs = [{ to: '/locations', label: 'Locations' }, ...ancestors.map((a) => ({ to: `/l/${a.code}`, label: a.name }))]
  const Icon = l.kind === 'room' ? DoorOpen : Box

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={<span className="flex items-center gap-3"><Icon className="size-6 text-muted-foreground" />{l.name}</span>}
        subtitle={<><span className="font-mono">{code}</span> · {l.kind === 'room' ? 'Room / area' : 'Container'}</>}
        actions={
          <>
            <Button variant="outline" asChild><Link to={`/new?location=${code}`}><Plus /> Add item here</Link></Button>
            <Button asChild><Link to={`/l/${code}/count`}><ClipboardCheck /> Count this location</Link></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem asChild><Link to={`/l/${code}/edit`}><Pencil /> Edit location</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to={`/locations/new?parent=${code}`}><Plus /> New location inside</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to={`/items?loc=${code}`}><List /> All items inside</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to={`/labels?codes=-&loc=${code}&locations=1`}><QrCode /> Location labels</Link></DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setDel(true)}><Trash2 /> Delete location</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {l.description && <p className="-mt-2 mb-5 max-w-3xl text-sm whitespace-pre-line text-muted-foreground">{l.description}</p>}

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Directly here" value={here.filter((i) => i.tier !== 'set').length} />
        <Stat label="Including inside" value={inside.length} to={`/items?loc=${code}`} />
        <Stat label="Counted recently" value={`${pct}%`} tone={pct >= 90 ? 'ok' : 'warn'} hint={`${ok} of ${inside.length}`}><Bar pct={pct} className="mt-3" /></Stat>
        <Stat label="Last count" value={audits[0] ? when(audits[0].at, d.today) : 'Never'} hint={audits[0]?.actor && `by ${audits[0].actor}`} to={audits[0] ? `/counts/${audits[0].id}` : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {kids.length > 0 && (
            <Panel title="Inside" bodyClass="grid gap-2 sm:grid-cols-2">
              {kids.map((k) => {
                const n = d.items.filter((i) => d.subtree(k.code).has(i.location) && isCountable(i)).length
                return (
                  <Link key={k.code} to={`/l/${k.code}`} className="flex items-center gap-3 rounded-lg p-2 ring-1 ring-foreground/10 hover:bg-accent/50">
                    {k.photos[0] ? <Thumb photo={k.photos[0]} className="size-9" /> : <div className="flex size-9 items-center justify-center rounded-lg bg-muted"><Box className="size-4 text-muted-foreground" /></div>}
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{k.name}</div><div className="text-xs text-muted-foreground">{n} item{n === 1 ? '' : 's'}</div></div>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                )
              })}
            </Panel>
          )}
          <Panel title={`Items here (${here.filter((i) => i.tier !== 'set').length})`} bodyClass="p-0">
            {here.length ? (
              <FoldedList folds={foldSets(d, here, (i) => i.location === code)} href={(c) => itemHref(c, locationContext(code))} row={(i) => (
                <Link to={itemHref(i.code, locationContext(code))} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50">
                  <ItemThumb item={i} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{i.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{i.code}</span>
                      {i.tier === 'set' ? ` · set of ${d.members[i.code]?.length || 0}${i.location !== code ? ` · kept in ${i.path}` : ''}`
                        : (i.brand || i.model) && ` · ${[i.brand, i.model].filter(Boolean).join(' ')}`}
                    </div>
                  </div>
                  {i.tier !== 'set' && <span className="hidden text-sm text-muted-foreground tabular sm:block">× {i.quantity ?? '?'}</span>}
                  <span className="hidden md:block"><CountedBadge item={i} short /></span>
                  <StatusBadge d={d} status={i.status} />
                </Link>
              )} />
            ) : <div className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing directly in here.</div>}
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Photos"><Photos owner={code} photos={l.photos} /></Panel>
          <Panel title="Counts" bodyClass="p-0">
            {audits.length ? (
              <ul className="divide-y text-sm">
                {audits.map((a) => {
                  const missing = a.lines.filter((x) => x.result === 'missing').length
                  return (
                    <li key={a.id}>
                      <Link to={`/counts/${a.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-accent/50">
                        <span>{when(a.at, d.today)}<span className="text-muted-foreground"> · {a.actor || '?'}</span></span>
                        <span className={missing ? 'text-xs font-medium text-red-600' : 'text-xs text-muted-foreground'}>{missing ? `${missing} missing` : `${a.lines.length} lines`}</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            ) : <div className="px-4 py-6 text-center text-sm text-muted-foreground">Not counted yet.</div>}
          </Panel>
          <Panel title="History"><Timeline events={hist.data?.events || []} today={d.today} /></Panel>
        </div>
      </div>

      <Confirm open={del} onOpenChange={setDel} title={`Delete ${l.name}?`} description="Only possible when nothing is in it (no items, no locations inside)." action="Delete" destructive onConfirm={() => remove.mutateAsync()} />
    </>
  )
}
