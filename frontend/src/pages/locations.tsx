import { Box, ChevronDown, ChevronRight, ClipboardCheck, DoorOpen, Plus, QrCode } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useD } from '@/App'
import { Bar, PageHeader, Thumb } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { isCountable, type TreeNode } from '@/lib/data'
import { when } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function Locations() {
  const d = useD()
  const act = d.items.filter(isCountable)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const stats = (code: string) => {
    const sub = d.subtree(code)
    const all = act.filter((i) => sub.has(i.location))
    const direct = act.filter((i) => i.location === code).length
    const ok = all.filter((i) => i.check === 'ok').length
    const last = d.audits.filter((a) => sub.has(a.location)).map((a) => a.at).sort().pop()
    return { direct, total: all.length, pct: all.length ? Math.round((100 * ok) / all.length) : 0, last }
  }
  const unplaced = act.filter((i) => !d.locBy[i.location]).length
  const hidden = (t: TreeNode) => {
    let p = d.locBy[t.parent]
    while (p) { if (closed.has(p.code)) return true; p = d.locBy[p.parent] }
    return false
  }
  const toggle = (code: string) => setClosed((s) => { const n = new Set(s); if (n.has(code)) n.delete(code); else n.add(code); return n })

  return (
    <>
      <PageHeader
        title="Locations"
        subtitle="Rooms hold containers (boxes, cases, cabinets); containers can hold containers."
        actions={
          <>
            <Button variant="outline" asChild><Link to="/labels?codes=-&locations=1"><QrCode /> Location labels</Link></Button>
            <Button asChild><Link to="/locations/new"><Plus /> New location</Link></Button>
          </>
        }
      />
      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs">
        <div className="hidden grid-cols-[1fr_6rem_10rem_7.5rem] gap-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid">
          <span>Location</span><span className="text-right">Items</span><span>Counted</span><span />
        </div>
        <ul className="divide-y">
          {d.tree.filter((t) => !hidden(t)).map((t) => {
            const s = stats(t.code)
            const hasKids = !!d.kids[t.code]?.length
            const Icon = t.kind === 'room' ? DoorOpen : Box
            return (
              <li key={t.code} className="grid grid-cols-[1fr_auto] items-center gap-4 px-4 py-2.5 hover:bg-accent/40 md:grid-cols-[1fr_6rem_10rem_7.5rem]">
                <div className="flex min-w-0 items-center gap-2" style={{ paddingLeft: `${t.depth * 1.5}rem` }}>
                  <button
                    onClick={() => hasKids && toggle(t.code)}
                    className={cn('flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground', hasKids ? 'hover:bg-accent' : 'invisible')}
                    aria-label={closed.has(t.code) ? 'Expand' : 'Collapse'}
                  >
                    {closed.has(t.code) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                  </button>
                  {t.photos[0] ? <Thumb photo={t.photos[0]} className="size-9" /> : (
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Icon className="size-4" /></div>
                  )}
                  <Link to={`/l/${t.code}`} className="min-w-0">
                    <div className={cn('truncate text-sm hover:underline', t.depth === 0 && 'font-semibold')}>{t.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{t.code}</span> · {t.kind === 'room' ? 'Room' : 'Container'}
                      {s.last && <span className="hidden sm:inline"> · counted {when(s.last, d.today)}</span>}
                    </div>
                  </Link>
                </div>
                <div className="text-right text-sm tabular md:block">
                  {s.total}
                  {s.total !== s.direct && <div className="text-[11px] text-muted-foreground">{s.direct} directly</div>}
                </div>
                <div className="hidden items-center gap-2 md:flex">
                  <Bar pct={s.pct} className="flex-1" />
                  <span className="w-9 text-right text-xs text-muted-foreground tabular">{s.total ? `${s.pct}%` : '–'}</span>
                </div>
                <div className="hidden justify-end md:flex">
                  <Button size="sm" variant="outline" asChild><Link to={`/l/${t.code}/count`}><ClipboardCheck /> Count</Link></Button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
      {unplaced > 0 && (
        <p className="mt-4 text-sm"><Link to="/items?loc=none" className="text-amber-700 underline-offset-2 hover:underline dark:text-amber-400">{unplaced} item{unplaced === 1 ? '' : 's'} without a location</Link></p>
      )}
    </>
  )
}
