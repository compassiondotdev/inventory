import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useD } from '@/App'
import { ConditionBadge, CountedBadge, Pill, StatusBadge, TierBadge } from '@/components/bits'
import { ItemFacts } from '@/components/inline-edit'
import { PartOfSet, SetMembers } from '@/components/sets'
import { ActionButtons } from '@/components/item-actions'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { day } from '@/lib/format'
import { arrowsBusy, itemHref, useNeighbours } from '@/lib/browse'

// Side panel for a quick look from the items table (desktop). ‹ › and the arrow keys step through the table's rows.
export function ItemPreview({ code, list, onStep, onClose, ctx }: {
  code: string | null; list: string[]; onStep: (code: string) => void; onClose: () => void; ctx?: string
}) {
  const d = useD()
  const it = code ? d.itemBy[code] : undefined
  const n = useNeighbours(list, code || '', ctx)
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!it) return
    const onKey = (e: KeyboardEvent) => {
      const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
      if (!back && e.key !== 'ArrowRight' && e.key !== 'ArrowDown') return
      if (arrowsBusy(e, 1)) return // the panel itself is a dialog; anything on top of it is not
      const to = back ? n.prev : n.next
      e.preventDefault()
      if (to) onStep(to)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  })
  useEffect(() => { body.current?.scrollTo({ top: 0 }) }, [code])

  return (
    <Sheet open={!!it} onOpenChange={(o) => !o && onClose()}>
      <SheetContent ref={body} className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {it && (
          <>
            <SheetHeader className="border-b pb-4">
              <div className="mb-2 flex items-center gap-2 pr-8 text-xs text-muted-foreground">
                <TierBadge d={d} tier={it.tier} /> · <span className="font-mono">{it.code}</span>
                {n.total > 1 && (
                  <div className="ml-auto flex items-center gap-1">
                    <Button variant="outline" size="icon-sm" disabled={!n.prev} onClick={() => n.prev && onStep(n.prev)} aria-label="Previous item" title="Previous item (← or ↑)"><ChevronLeft /></Button>
                    <span className="px-1 tabular">{n.pos ? <><span className="font-medium text-foreground">{n.pos}</span> of {n.total}</> : `${n.total} items`}</span>
                    <Button variant="outline" size="icon-sm" disabled={!n.next} onClick={() => n.next && onStep(n.next)} aria-label="Next item" title="Next item (→ or ↓)"><ChevronRight /></Button>
                  </div>
                )}
              </div>
              {it.photos[0] && (
                <div className="mb-3 aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                  <img src={it.photos[0].url || it.photos[0].thumbUrl} alt="" className="size-full object-cover" />
                </div>
              )}
              <SheetTitle className="text-xl">{it.name}</SheetTitle>
              <SheetDescription>{[it.brand, it.model].filter(Boolean).join(' ') || it.category || ' '}</SheetDescription>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <StatusBadge d={d} status={it.status} pill />
                {it.condition && <ConditionBadge condition={it.condition} />}
                <CountedBadge item={it} />
                {it.onLoan > 0 && <Pill tone="info">{it.onLoan} on loan</Pill>}
                <PartOfSet item={it} />
              </div>
            </SheetHeader>
            <div className="space-y-5 p-4">
              <ActionButtons item={it} compact />
              {it.tier === 'set' && (
                <div>
                  <div className="mb-1 text-sm font-medium">In this set <span className="font-normal text-muted-foreground tabular">{d.members[it.code]?.length || 0}</span></div>
                  <SetMembers set={it} compact />
                </div>
              )}
              <ItemFacts item={it} fields={it.tier === 'set' ? ['location', 'category', 'notes'] : ['location', 'quantity', 'serial', 'category', 'condition', 'estValue', 'notes']} extra={[
                ['Last counted', it.lastChecked ? `${day(it.lastChecked)} by ${it.checkedBy || '?'}` : 'never'],
              ]} />
              <Button asChild className="w-full" size="lg">
                <Link to={itemHref(it.code, ctx)}>Open item page <ArrowUpRight /></Link>
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
