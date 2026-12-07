import { ArrowLeftRight, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useD } from '@/App'
import { Empty, PageHeader, Pill, Stat, Thumb } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { api } from '@/lib/api'
import { isOverdue, useAction } from '@/lib/data'
import { day } from '@/lib/format'

export default function Loans() {
  const d = useD()
  const [show, setShow] = useState<'open' | 'all'>('open')
  const ret = useAction((l: { item: string; id: string }) => api('POST', `/api/items/${encodeURIComponent(l.item)}/action`, { kind: 'return', loanId: l.id }), { success: 'Return recorded.' })
  const rows = d.loans.slice()
    .filter((l) => show === 'all' || !l.returned)
    .sort((a, b) => Number(!!a.returned) - Number(!!b.returned) || (a.due || '9').localeCompare(b.due || '9') || b.out.localeCompare(a.out))
  const open = d.loans.filter((l) => !l.returned)
  const overdue = open.filter((l) => isOverdue(l, d.today))
  return (
    <>
      <PageHeader
        title="Loans"
        subtitle="Lend something out from its item page; mark it returned here or there."
        actions={
          <ToggleGroup type="single" variant="outline" value={show} onValueChange={(v) => v && setShow(v as typeof show)} className="bg-card">
            <ToggleGroupItem value="open" className="px-3">Out now</ToggleGroupItem>
            <ToggleGroupItem value="all" className="px-3">All loans</ToggleGroupItem>
          </ToggleGroup>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Out now" tone={open.length ? 'info' : 'muted'} value={open.length} />
        <Stat label="Overdue" tone={overdue.length ? 'bad' : 'muted'} value={overdue.length} />
      </div>
      {!rows.length ? (
        <Empty icon={<ArrowLeftRight />} title={show === 'open' ? 'Nothing is lent out' : 'Nothing has been lent out yet'}>Open an item and choose “Lend out”.</Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs">
          {rows.map((l) => {
            const late = isOverdue(l, d.today)
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                <Link to={`/i/${l.item}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <Thumb photo={d.itemBy[l.item]?.photos[0]} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{l.itemName || l.item} {l.qty > 1 && <span className="text-muted-foreground">× {l.qty}</span>}</div>
                    <div className="truncate text-xs text-muted-foreground"><span className="font-mono">{l.item}</span>{l.purpose && ` · ${l.purpose}`}</div>
                  </div>
                </Link>
                <div className="min-w-32 text-sm">
                  <div className="font-medium">{l.borrower}</div>
                  <div className="text-xs text-muted-foreground">since {day(l.out)}</div>
                </div>
                <div className="w-32 text-sm">
                  {l.returned ? <Pill>Returned {day(l.returned)}</Pill> : l.due ? <Pill tone={late ? 'bad' : 'muted'}>{late ? 'Overdue · ' : 'Due '}{day(l.due)}</Pill> : <span className="text-xs text-muted-foreground">No due date</span>}
                </div>
                <div className="w-28 text-right">
                  {!l.returned && <Button size="sm" variant="outline" disabled={ret.isPending} onClick={() => ret.mutate({ item: l.item, id: l.id })}><Undo2 /> Returned</Button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
