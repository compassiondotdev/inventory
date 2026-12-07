import { useQuery } from '@tanstack/react-query'
import { Copy, CopyPlus, MapPin, MoreHorizontal, Pencil, QrCode, Trash2, Undo2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useD } from '@/App'
import {
  ConditionBadge, CountedBadge, Crumbs, Empty, Facts, Panel, Pill, StatusBadge, Thumb, TierBadge,
} from '@/components/bits'
import { ActionButtons, ActionDialog, useItemAction } from '@/components/item-actions'
import { ItemPager } from '@/components/item-pager'
import { Photos } from '@/components/photos'
import { Timeline } from '@/components/timeline'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api, type Event } from '@/lib/api'
import { useBrowse } from '@/lib/browse'
import { isActive, isOverdue } from '@/lib/data'
import { day, euro } from '@/lib/format'

export default function ItemPage() {
  const d = useD()
  const { code = '' } = useParams()
  const [q] = useSearchParams()
  const it = d.itemBy[code]
  const browse = useBrowse(d, code, q)
  const keep = browse?.ctx ? `?${browse.ctx}` : ''
  const [del, setDel] = useState(false)
  const hist = useQuery({
    queryKey: ['item', code],
    queryFn: () => api<{ events: Event[] }>('GET', `/api/items/${encodeURIComponent(code)}`),
    enabled: !!it,
  })
  const ret = useItemAction(code)

  if (!it) {
    return (
      <Empty title={`No item ${code}`}>
        <Link className="underline" to={`/items?q=${encodeURIComponent(code)}`}>Search for it</Link>
      </Empty>
    )
  }
  const loans = d.loans.filter((l) => l.item === code)
  const open = loans.filter((l) => !l.returned)
  const past = loans.filter((l) => l.returned)
  const sibs = d.items.filter((i) => i.location === it.location && i.code !== code && isActive(i)).sort((a, b) => a.name.localeCompare(b.name))
  const crumbs = [{ to: '/items', label: 'Items' }, ...(it.location ? [{ to: `/l/${it.location}`, label: it.path }] : [{ label: it.path }])]

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <Crumbs items={crumbs} className="min-w-0" />
        {browse && <ItemPager b={browse} className="shrink-0" />}
      </div>

      {/* header card */}
      <section className="mb-5 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs">
        <div className="flex flex-col gap-5 p-4 sm:flex-row sm:p-5">
          <Thumb photo={it.photos[0]} className="aspect-[4/3] h-auto w-full rounded-lg sm:size-40 sm:aspect-auto" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs"><TierBadge d={d} tier={it.tier} />{it.category && <span className="text-muted-foreground">· {it.category}</span>}</div>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem]">{it.name}</h1>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  <button className="inline-flex items-center gap-1 font-mono text-foreground hover:underline" title="Copy code"
                    onClick={() => { navigator.clipboard?.writeText(it.code); toast.success('Code copied.') }}>
                    {it.code}<Copy className="size-3 text-muted-foreground" />
                  </button>
                  {(it.brand || it.model) && <span>{[it.brand, it.model].filter(Boolean).join(' ')}</span>}
                  {it.serial && <span className="font-mono">SN {it.serial}</span>}
                </div>
              </div>
              <div className="flex shrink-0 gap-2 noprint">
                <Button variant="outline" className="hidden sm:inline-flex" asChild><Link to={`/i/${code}/edit${keep}`}><Pencil /> Edit</Link></Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem asChild className="sm:hidden"><Link to={`/i/${code}/edit${keep}`}><Pencil /> Edit</Link></DropdownMenuItem>
                    <DropdownMenuItem asChild><Link to={`/new?like=${code}`}><CopyPlus /> Add another like this</Link></DropdownMenuItem>
                    <DropdownMenuItem asChild><Link to={`/labels?codes=${code}`}><QrCode /> Print label</Link></DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDel(true)}><Trash2 /> Delete item</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              <StatusBadge d={d} status={it.status} pill />
              {it.condition && <ConditionBadge condition={it.condition} />}
              <CountedBadge item={it} />
              {it.onLoan > 0 && <Pill tone="info">{it.onLoan} on loan</Pill>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-3">
              <Metric label="Quantity" value={it.quantity ?? '?'} />
              <Metric label="Location" value={
                it.location ? <Link to={`/l/${it.location}`} className="inline-flex items-center gap-1 hover:underline"><MapPin className="size-3.5 shrink-0" /><span className="truncate">{d.locBy[it.location]?.name}</span></Link> : '—'
              } />
              <Metric label="Last counted" value={it.lastChecked ? day(it.lastChecked) : 'Never'} hint={it.checkedBy} />
            </div>
          </div>
        </div>
      </section>

      <ActionButtons item={it} className="mb-6 noprint" />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Tabs defaultValue="overview">
            <TabsList variant="line" className="mb-3">
              <TabsTrigger value="overview">Details</TabsTrigger>
              <TabsTrigger value="photos">Photos <span className="text-muted-foreground tabular">{it.photos.length}</span></TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
              <TabsTrigger value="loans">Loans <span className="text-muted-foreground tabular">{loans.length}</span></TabsTrigger>
            </TabsList>
            <TabsContent value="overview">
              <Panel>
                <Facts rows={[
                  ['Category', it.category], ['Brand', it.brand], ['Model', it.model],
                  ['Serial no.', it.serial && <span className="font-mono">{it.serial}</span>],
                  ['Quantity', it.quantity ?? 'unknown'], ['Location', it.path],
                  ['Last counted', it.lastChecked ? `${day(it.lastChecked)} by ${it.checkedBy || '?'}` : 'never'],
                  ['Purchased', [day(it.purchaseDate), euro(it.purchasePrice), it.supplier].filter(Boolean).join(' · ')],
                  ['Est. value', euro(it.estValue)], ['Old ID', it.legacyId], ['Source', it.source],
                  ['Notes', it.notes && <span className="whitespace-pre-line">{it.notes}</span>],
                ]} />
              </Panel>
            </TabsContent>
            <TabsContent value="photos"><Panel><Photos owner={code} photos={it.photos} /></Panel></TabsContent>
            <TabsContent value="history">
              <Panel>{hist.isLoading ? <div className="py-6 text-center text-sm text-muted-foreground">Loading…</div> : <Timeline events={hist.data?.events || []} today={d.today} />}</Panel>
            </TabsContent>
            <TabsContent value="loans">
              <Panel bodyClass="p-0">
                {loans.length ? (
                  <ul className="divide-y text-sm">
                    {[...open, ...past].map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div>
                          <div className="font-medium">{l.qty} × to {l.borrower}{l.purpose && <span className="font-normal text-muted-foreground"> · {l.purpose}</span>}</div>
                          <div className="text-xs text-muted-foreground">{day(l.out)} → {l.returned ? day(l.returned) : l.due ? `due ${day(l.due)}` : 'no due date'}</div>
                        </div>
                        {l.returned ? <Pill>Returned</Pill> : <Pill tone={isOverdue(l, d.today) ? 'bad' : 'info'}>{isOverdue(l, d.today) ? 'Overdue' : 'Out'}</Pill>}
                      </li>
                    ))}
                  </ul>
                ) : <div className="px-4 py-8 text-center text-sm text-muted-foreground">Never lent out.</div>}
              </Panel>
            </TabsContent>
          </Tabs>
        </div>

        <aside className="space-y-5 lg:pt-12">
          {open.length > 0 && (
            <Panel title="Lent out now">
              <ul className="space-y-3">
                {open.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <div className="font-medium">{l.qty} with {l.borrower}</div>
                      <div className={isOverdue(l, d.today) ? 'text-xs font-medium text-red-600 dark:text-red-400' : 'text-xs text-muted-foreground'}>
                        since {day(l.out)}{l.due && `, due ${day(l.due)}`}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" disabled={ret.isPending} onClick={() => ret.mutate({ kind: 'return', loanId: l.id })}><Undo2 /> Returned</Button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title={<>Also in {d.locBy[it.location]?.name || 'no location'}</>} bodyClass="p-0">
            {sibs.length ? (
              <ul className="divide-y">
                {sibs.slice(0, 12).map((i) => (
                  <li key={i.code}>
                    <Link to={`/i/${i.code}`} className="flex items-center gap-3 px-4 py-2 hover:bg-accent/50">
                      <Thumb photo={i.photos[0]} className="size-8 rounded-md" />
                      <span className="min-w-0 flex-1 truncate text-sm">{i.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{i.code}</span>
                    </Link>
                  </li>
                ))}
                {sibs.length > 12 && <li className="px-4 py-2 text-sm"><Link to={`/items?loc=${it.location}`} className="text-muted-foreground hover:text-foreground">{sibs.length - 12} more…</Link></li>}
              </ul>
            ) : <div className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing else here.</div>}
          </Panel>
        </aside>
      </div>
      <ActionDialog item={it} kind={del ? 'delete' : null} onClose={() => setDel(false)} />
    </>
  )
}

function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-sm font-medium">{value}</div>
      {hint && <div className="truncate text-xs text-muted-foreground">by {hint}</div>}
    </div>
  )
}
