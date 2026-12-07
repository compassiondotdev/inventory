import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { arrowsBusy, itemHref, type Browse } from '@/lib/browse'
import { cn } from '@/lib/utils'

// "‹  4 of 23 in Stage  ›" on the item page; the arrow keys do the same.
export function ItemPager({ b, className }: { b: Browse; className?: string }) {
  const nav = useNavigate()
  // replace: the browser's Back button then returns to the list, not through every item you stepped past
  const go = (code?: string) => { if (code) nav(itemHref(code, b.ctx), { replace: true }) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (arrowsBusy(e)) return
      e.preventDefault()
      go(e.key === 'ArrowLeft' ? b.prev : b.next)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }) // re-bound every render so it always sees the current neighbours

  return (
    <div className={cn('flex items-center gap-1 noprint', className)}>
      <Step dir="prev" code={b.prev} ctx={b.ctx} />
      <Link to={b.back} className="min-w-0 px-1.5 text-center text-sm leading-tight text-muted-foreground hover:text-foreground" title="Back to the list">
        {b.pos ? <><span className="font-medium text-foreground tabular">{b.pos}</span> of <span className="tabular">{b.total}</span></> : <span className="tabular">{b.total} items</span>}
        {b.label && <span className="hidden sm:inline"> · <span className="truncate">{b.label}</span></span>}
      </Link>
      <Step dir="next" code={b.next} ctx={b.ctx} />
    </div>
  )
}

function Step({ dir, code, ctx }: { dir: 'prev' | 'next'; code?: string; ctx: string }) {
  const Icon = dir === 'prev' ? ChevronLeft : ChevronRight
  const label = dir === 'prev' ? 'Previous item' : 'Next item'
  if (!code) {
    return <Button variant="outline" size="icon" disabled aria-label={label}><Icon /></Button>
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="icon" asChild aria-label={label}>
          <Link to={itemHref(code, ctx)} replace><Icon /></Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label} <span className="ml-1 font-mono opacity-70">{code}</span> <kbd className="ml-1 opacity-70">{dir === 'prev' ? '←' : '→'}</kbd></TooltipContent>
    </Tooltip>
  )
}
