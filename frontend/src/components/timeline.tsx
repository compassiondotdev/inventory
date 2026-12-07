import { ArrowLeftRight, Camera, CheckCircle2, CircleAlert, CircleDot, FilePlus2, FileSpreadsheet, MapPin, Pencil, StickyNote, Trash2, Undo2, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import type { Event } from '@/lib/api'
import { when } from '@/lib/format'
import { cn } from '@/lib/utils'

const ICON: Record<string, LucideIcon> = {
  check: CheckCircle2, count: CheckCircle2, move: MapPin, create: FilePlus2, edit: Pencil, update: Pencil, note: StickyNote,
  loan: ArrowLeftRight, return: Undo2, photo: Camera, delete: Trash2, status: CircleAlert, location: MapPin,
  restore: FileSpreadsheet, import: FileSpreadsheet,
}
const TONE: Record<string, string> = {
  check: 'text-emerald-600 bg-emerald-500/10', count: 'text-emerald-600 bg-emerald-500/10', create: 'text-sky-600 bg-sky-500/10',
  loan: 'text-violet-600 bg-violet-500/10', return: 'text-violet-600 bg-violet-500/10', delete: 'text-red-600 bg-red-500/10',
  status: 'text-amber-600 bg-amber-500/10',
}

export function Timeline({ events, today, empty = 'Nothing yet.' }: { events: Event[]; today?: string; empty?: string }) {
  if (!events.length) return <div className="py-6 text-center text-sm text-muted-foreground">{empty}</div>
  return (
    <ol className="relative">
      {events.map((e, n) => {
        const Icon = ICON[e.kind] || CircleDot
        return (
          <li key={e.id || n} className="relative flex gap-3 pb-4 last:pb-0">
            {n < events.length - 1 && <span aria-hidden className="absolute top-8 bottom-0 left-[13px] w-px bg-border" />}
            <span className={cn('relative flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground', TONE[e.kind])}>
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="text-sm break-words">
                {e.item && <Link to={`/i/${e.item}`} className="mr-1.5 font-mono text-[0.8rem] font-medium hover:underline">{e.item}</Link>}
                {e.summary}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {when(e.ts, today)}{e.actor ? ` · ${e.actor}` : ''}
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
