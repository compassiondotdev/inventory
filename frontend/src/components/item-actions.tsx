import { ArrowLeftRight, CircleAlert, ClipboardCheck, MapPin, StickyNote } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useD } from '@/App'
import { Pick, locationChoices, optChoices } from '@/components/bits'
import { FormDialog } from '@/components/dialogs'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { useAction, type ItemX } from '@/lib/data'
import { cn } from '@/lib/utils'

export type ActionKind = 'check' | 'move' | 'status' | 'note' | 'loan' | 'delete'

export function useItemAction(code: string, after?: (kind: string) => void) {
  return useAction(
    (body: Record<string, unknown>) => api('POST', `/api/items/${encodeURIComponent(code)}/action`, body),
    {
      success: (_, b) => ({
        check: 'Marked as counted today.', move: 'Moved.', join: 'Saved.', status: 'Status updated.', note: 'Note added.', loan: 'Loan recorded.',
        return: 'Return recorded.', delete: `Deleted ${code}.`,
      } as Record<string, string>)[b.kind as string] || 'Saved.',
      onDone: (_, b) => after?.(b.kind as string),
    },
  )
}

const ACTIONS: { kind: ActionKind; label: string; icon: typeof MapPin }[] = [
  { kind: 'check', label: 'Counted', icon: ClipboardCheck },
  { kind: 'move', label: 'Move', icon: MapPin },
  { kind: 'loan', label: 'Lend out', icon: ArrowLeftRight },
  { kind: 'status', label: 'Status', icon: CircleAlert },
  { kind: 'note', label: 'Note', icon: StickyNote },
]

// The big tap targets under an item (as on the item page of most inventory apps): one dialog each.
export function ActionButtons({ item, className, compact }: { item: ItemX; className?: string; compact?: boolean }) {
  const [open, setOpen] = useState<ActionKind | null>(null)
  return (
    <>
      <div className={cn('grid grid-cols-5 gap-2', className)}>
        {ACTIONS.map((a) => (
          <button
            key={a.kind}
            onClick={() => setOpen(a.kind)}
            className={cn(
              'flex flex-col items-center justify-center gap-1.5 rounded-xl bg-card text-xs font-medium ring-1 ring-foreground/10 transition hover:bg-accent hover:ring-foreground/20 active:scale-[0.98]',
              compact ? 'h-16' : 'h-[4.5rem]',
              a.kind === 'check' && 'bg-primary text-primary-foreground ring-0 hover:bg-primary/90',
            )}
          >
            <a.icon className="size-5" />
            {a.label}
          </button>
        ))}
      </div>
      <ActionDialog item={item} kind={open} onClose={() => setOpen(null)} />
    </>
  )
}

export function ActionDialog({ item, kind, onClose }: { item: ItemX; kind: ActionKind | null; onClose: () => void }) {
  const d = useD()
  const nav = useNavigate()
  const act = useItemAction(item.code, (k) => k === 'delete' && nav('/items'))
  const [s, setS] = useState<Record<string, string>>({})
  const v = (k: string) => s[k] ?? ''
  const put = (k: string) => (val: string) => setS((o) => ({ ...o, [k]: val }))
  const on = (k: string) => (e: { target: { value: string } }) => put(k)(e.target.value)
  const close = (o: boolean) => { if (!o) { onClose(); setS({}) } }
  const run = (body: Record<string, unknown>) => act.mutateAsync({ kind, ...body })
  const field = (label: string, el: ReactNode, hint?: string) => (
    <div className="grid gap-2"><Label>{label}</Label>{el}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
  )
  const isSet = item.tier === 'set'
  const notAsset = item.tier !== 'asset' && !isSet
  const n = d.members[item.code]?.length || 0
  const all = isSet ? ` This applies to the set and the ${n} item${n === 1 ? '' : 's'} in it.` : ''

  return (
    <>
      <FormDialog open={kind === 'check'} onOpenChange={close} title="Mark as counted today" description={`You're looking at ${item.name} right now.${all}`}
        submit="Mark counted" onSubmit={() => run({ condition: v('condition'), quantity: notAsset && v('quantity') !== '' ? Number(v('quantity')) : null })}>
        {field('Condition', <Pick value={v('condition')} onChange={put('condition')} blank={`Unchanged${item.condition ? ` (${item.condition})` : ''}`} choices={optChoices(d.conditions)} />)}
        {notAsset && field('How many are there?', <Input type="number" min={0} inputMode="numeric" value={v('quantity')} onChange={on('quantity')} placeholder={`Recorded: ${item.quantity ?? 'unknown'}`} />, 'Leave empty to keep the recorded number.')}
      </FormDialog>

      <FormDialog open={kind === 'move'} onOpenChange={close} title="Move" description={`Now in ${item.path}.${all}`} submit="Move"
        onSubmit={() => run({ location: v('location') || item.location })}>
        {field('New location', <Pick value={v('location') || item.location} onChange={put('location')} blank="— no location —" choices={locationChoices(d)} />)}
      </FormDialog>

      <FormDialog open={kind === 'status'} onOpenChange={close} title="Set status" submit="Save" description={all.trim() || undefined}
        onSubmit={() => run({ status: v('status') || item.status, note: v('note') })}>
        {field('Status', <Pick value={v('status') || item.status} onChange={put('status')} choices={optChoices(d.statuses)} />)}
        {field('Why? (optional)', <Input value={v('note')} onChange={on('note')} placeholder="e.g. crackles when moved" />)}
      </FormDialog>

      <FormDialog open={kind === 'note'} onOpenChange={close} title="Add a note" description="It goes into this item's history." submit="Add note"
        onSubmit={() => run({ note: v('note') })}>
        <Textarea value={v('note')} onChange={on('note')} required autoFocus rows={4} placeholder="What should the team know?" />
      </FormDialog>

      <FormDialog open={kind === 'loan'} onOpenChange={close} title={isSet ? 'Lend out the whole set' : 'Lend out'} submit="Record loan"
        description={isSet ? `Records a loan for each of the ${n} items, so they can also come back one by one.` : undefined}
        onSubmit={() => run({ borrower: v('borrower'), qty: notAsset ? Number(v('qty')) || 1 : 1, due: v('due'), purpose: v('purpose') })}>
        {field('Lent to', <Input value={v('borrower')} onChange={on('borrower')} required autoFocus placeholder="Name" />)}
        <div className={cn('grid gap-4', notAsset && 'grid-cols-2')}>
          {notAsset && field('How many', <Input type="number" min={1} value={v('qty') || '1'} onChange={on('qty')} />)}
          {field('Due back', <Input type="date" value={v('due')} onChange={on('due')} />)}
        </div>
        {field('Purpose', <Input value={v('purpose')} onChange={on('purpose')} placeholder="e.g. youth camp" />)}
      </FormDialog>

      <FormDialog open={kind === 'delete'} onOpenChange={close} title={`Delete ${item.code}?`} destructive submit="Delete for good"
        description={isSet ? 'Only the set goes; the items in it stay, just no longer grouped.' : "If it's just gone or thrown away, set the status instead so the history stays."}
        onSubmit={() => run({ confirm: v('confirm') })}>
        {field(`Type ${item.code} to confirm`, <Input value={v('confirm')} onChange={on('confirm')} placeholder={item.code} autoFocus />)}
      </FormDialog>
    </>
  )
}
