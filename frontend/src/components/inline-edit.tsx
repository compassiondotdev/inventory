// Edit an item's details where they are shown: hover a row and click it (or the pencil) to change that one value.
// Enter or clicking away saves, Esc cancels. Quantity gets − / + buttons that save after a short pause.
import { useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, Loader2, MapPin, Minus, Pencil, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useD } from '@/App'
import { ConditionBadge, locationChoices, optChoices, StatusBadge, type Choice } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError, type Bootstrap, type Item } from '@/lib/api'
import type { Data, ItemX } from '@/lib/data'
import { day, euro } from '@/lib/format'
import { SetRow } from '@/components/sets'
import { cn } from '@/lib/utils'

export type Field =
  | 'name' | 'category' | 'brand' | 'model' | 'serial' | 'location' | 'quantity' | 'condition' | 'status'
  | 'purchaseDate' | 'purchasePrice' | 'estValue' | 'supplier' | 'notes'

const input = (it: Item) => ({
  tier: it.tier, name: it.name, category: it.category, brand: it.brand, model: it.model, serial: it.serial,
  location: it.location, quantity: it.quantity, condition: it.condition, status: it.status,
  purchaseDate: it.purchaseDate, purchasePrice: it.purchasePrice, estValue: it.estValue, supplier: it.supplier, notes: it.notes,
})

/** Saves one or more fields of an item. Resolves true when saved. */
export function useSaveItem() {
  const qc = useQueryClient()
  return async (it: Item, patch: Partial<Record<Field, unknown>>) => {
    try {
      const saved = await api<Item>('PUT', `/api/items/${encodeURIComponent(it.code)}`, { ...input(it), ...patch, rev: it.rev })
      // show the change straight away; the full reload below fills in the history and counts
      qc.setQueryData<Bootstrap>(['bootstrap'], (b) => b && {
        ...b, items: (b.items || []).map((i) => (i.code === it.code ? { ...i, ...saved, photos: saved.photos ?? i.photos, onLoan: i.onLoan } : i)),
      })
      void qc.invalidateQueries()
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        await qc.invalidateQueries()
        toast.error('Someone else changed this item just now.', { description: 'Their version is shown. Make your change again.' })
      } else toast.error((e as Error).message)
      return false
    }
  }
}

type Kind = 'text' | 'mono' | 'long' | 'date' | 'money' | 'pick' | 'category'
const KIND: Record<Field, Kind> = {
  name: 'text', category: 'category', brand: 'text', model: 'text', serial: 'mono', location: 'pick', quantity: 'text',
  condition: 'pick', status: 'pick', purchaseDate: 'date', purchasePrice: 'money', estValue: 'money', supplier: 'text', notes: 'long',
}

function choices(d: Data, f: Field): { list: Choice[]; blank?: string } {
  if (f === 'location') return { list: locationChoices(d), blank: 'No location' }
  if (f === 'condition') return { list: optChoices(d.conditions), blank: '–' }
  return { list: optChoices(d.statuses) }
}

const asText = (v: unknown) => (v == null ? '' : String(v))

/** One "label: value" row that turns into an editor when clicked. */
export function EditRow({ item, field, label, children, className }: {
  item: Item; field: Field; label: string; children?: ReactNode; className?: string
}) {
  const [editing, setEditing] = useState(false)
  const empty = children == null || children === '' || children === false
  return (
    <div className={cn('group/row grid grid-cols-[8.5rem_1fr] items-start gap-3 py-2 text-sm first:pt-0 last:pb-0', className)}>
      <dt className="pt-1 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">
        {field === 'quantity' ? (
          <QuantityStepper item={item} />
        ) : editing ? (
          <Editor item={item} field={field} onDone={() => setEditing(false)} />
        ) : (
          <Shown onEdit={() => setEditing(true)} label={label}>
            {empty ? <span className="text-muted-foreground/70">Add…</span> : children}
          </Shown>
        )}
      </dd>
    </div>
  )
}

/** The value with a pencil that shows on hover (always on touch screens). The whole value is clickable. */
export function Shown({ children, onEdit, label, className }: { children: ReactNode; onEdit: () => void; label: string; className?: string }) {
  return (
    <div className={cn('-mx-1.5 -my-0.5 flex min-h-7 items-start gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-accent/60', className)}>
      <div
        role="button" tabIndex={0} title={`Change ${label.toLowerCase()}`}
        className="min-w-0 flex-1 cursor-text break-words pt-0.5 outline-none [&_a]:cursor-pointer"
        onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) onEdit() }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEdit() } }}
      >
        {children}
      </div>
      <button
        type="button" onClick={onEdit} aria-label={`Change ${label.toLowerCase()}`}
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-100 noprint"
      >
        <Pencil className="size-3.5" />
      </button>
    </div>
  )
}

function Editor({ item, field, onDone }: { item: Item; field: Field; onDone: () => void }) {
  const d = useD()
  const save = useSaveItem()
  const kind = KIND[field]
  const start = asText(item[field])
  const [v, setV] = useState(start)
  const [busy, setBusy] = useState(false)
  const done = useRef(false)

  const commit = async (value = v) => {
    if (done.current) return
    let out: unknown = value.trim()
    if (kind === 'money') {
      if (out === '') out = null
      else {
        const n = Number((out as string).replace('€', '').replace(',', '.').trim())
        if (isNaN(n)) return toast.error('Enter an amount, like 120 or 89.50.')
        out = n
      }
    }
    if (field === 'name' && out === '') return toast.error('An item needs a name.')
    if (asText(out) === start.trim()) { done.current = true; return onDone() }
    done.current = true
    setBusy(true)
    const ok = await save(item, { [field]: out })
    setBusy(false)
    if (ok) onDone()
    else done.current = false
  }
  const cancel = () => { done.current = true; onDone() }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
    if (e.key === 'Enter' && (kind !== 'long' || e.metaKey || e.ctrlKey)) { e.preventDefault(); void commit() }
  }

  if (kind === 'pick') {
    const { list, blank } = choices(d, field)
    const BLANK = '__blank__'
    return (
      <Select
        defaultOpen value={v === '' ? (blank != null ? BLANK : '') : v} disabled={busy}
        onValueChange={(x) => { const val = x === BLANK ? '' : x; setV(val); void commit(val) }}
        onOpenChange={(o) => { if (!o) setTimeout(() => { if (!done.current) cancel() }, 0) }}
      >
        <SelectTrigger size="sm" className="w-full" autoFocus><SelectValue placeholder={blank} /></SelectTrigger>
        <SelectContent position="popper" className="max-h-80">
          {blank != null && <SelectItem value={BLANK}>{blank}</SelectItem>}
          {blank != null && <SelectSeparator />}
          {list.map((c) => (
            <SelectItem key={c.value} value={c.value} style={c.depth ? { paddingLeft: `${0.5 + c.depth * 0.9}rem` } : undefined}>{c.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  const common = {
    autoFocus: true, value: v, disabled: busy, onKeyDown: keys,
    onChange: (e: { target: { value: string } }) => setV(e.target.value),
    onBlur: () => void commit(),
  }
  return (
    <div className="flex items-start gap-1">
      {kind === 'long' ? (
        <Textarea {...common} rows={3} className="min-h-20 text-sm" onFocus={(e) => e.target.select()} />
      ) : (
        <>
          <Input
            {...common} className={cn('h-8 text-sm', kind === 'mono' && 'font-mono')}
            type={kind === 'date' ? 'date' : 'text'} inputMode={kind === 'money' ? 'decimal' : undefined}
            list={kind === 'category' ? 'inline-cats' : undefined} onFocus={(e) => e.target.select()}
          />
          {kind === 'category' && <datalist id="inline-cats">{d.categories.map((c) => <option key={c} value={c} />)}</datalist>}
        </>
      )}
      {/* mousedown keeps the input from losing focus (and saving) before the click lands */}
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Save" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void commit()}><Check /></Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Cancel" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={cancel}><X /></Button>
    </div>
  )
}

/** Quantity with − and +, or a typed number. Saves 0.7 s after the last change. Assets are always 1. */
export function QuantityStepper({ item, big }: { item: Item; big?: boolean }) {
  const save = useSaveItem()
  const [n, setN] = useState<number | null>(item.quantity)
  const [typing, setTyping] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const fade = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pending = useRef(false)
  // what the person sees next to the number: waiting to save, saving, saved, or failed
  const [state, setState] = useState<'idle' | 'waiting' | 'saving' | 'saved' | 'failed'>('idle')
  const latest = useRef(item)
  latest.current = item

  // follow saved changes (from here or elsewhere) unless a change of ours is still waiting
  useEffect(() => { if (!pending.current) setN(item.quantity) }, [item.quantity])
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(fade.current) }, [])

  if (item.tier === 'asset') return <span className={cn(big ? 'text-sm font-medium' : 'pt-0.5 inline-block')}>1 <span className="text-xs font-normal text-muted-foreground">(single asset)</span></span>

  const queue = (next: number | null) => {
    setN(next)
    pending.current = true
    setState('waiting')
    clearTimeout(timer.current)
    clearTimeout(fade.current)
    timer.current = setTimeout(async () => {
      setState('saving')
      const ok = await save(latest.current, { quantity: next })
      pending.current = false
      if (!ok) { setN(latest.current.quantity); setState('failed'); return }
      setState('saved')
      fade.current = setTimeout(() => setState('idle'), 2500)
    }, 700)
  }
  const step = (by: number) => queue(Math.max(0, (n ?? 0) + by))
  const finishTyping = () => {
    if (typing == null) return
    const t = typing.trim()
    setTyping(null)
    if (t === '') return queue(null)
    const v = Number(t)
    if (!Number.isInteger(v) || v < 0) return toast.error('Quantity must be a whole number.')
    if (v !== n) queue(v)
  }

  return (
    <div className={cn('inline-flex items-center gap-1', big ? '-ml-1' : '-my-0.5')}>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="One less" disabled={!n} onClick={() => step(-1)}
        className="text-muted-foreground opacity-40 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100 noprint"><Minus /></Button>
      <input
        aria-label="Quantity" inputMode="numeric"
        className={cn('w-12 rounded-md border border-transparent bg-transparent px-1 text-center tabular outline-none transition-colors hover:border-input focus:border-ring focus:bg-background',
          big ? 'h-7 text-sm font-medium' : 'h-7 text-sm', (state === 'waiting' || state === 'saving') && 'text-brand')}
        value={typing ?? (n == null ? '?' : String(n))}
        onFocus={(e) => { setTyping(n == null ? '' : String(n)); requestAnimationFrame(() => e.target.select()) }}
        onChange={(e) => setTyping(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={finishTyping}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') { setTyping(null); (e.target as HTMLInputElement).blur() }
          if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setTyping(null); step(1) }
          if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setTyping(null); step(-1) }
        }}
      />
      <Button type="button" variant="ghost" size="icon-sm" aria-label="One more" onClick={() => step(1)}
        className="text-muted-foreground opacity-40 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100 noprint"><Plus /></Button>
      <span role="status" aria-live="polite" className={cn('ml-1 inline-flex items-center gap-1 text-xs font-normal whitespace-nowrap transition-opacity noprint',
        state === 'idle' && 'opacity-0',
        state === 'saved' && 'text-emerald-600 dark:text-emerald-400',
        state === 'failed' && 'text-red-600 dark:text-red-400',
        (state === 'waiting' || state === 'saving') && 'text-muted-foreground')}>
        {(state === 'waiting' || state === 'saving') && <><Loader2 className="size-3.5 animate-spin" /> Saving…</>}
        {state === 'saved' && <><Check className="size-3.5" /> Saved</>}
        {state === 'failed' && <><CircleAlert className="size-3.5" /> Not saved</>}
      </span>
    </div>
  )
}

/** An inline-editable value outside a details list (e.g. the header's Location). */
export function EditValue({ item, field, label, children }: { item: Item; field: Field; label: string; children: ReactNode }) {
  const [editing, setEditing] = useState(false)
  return editing
    ? <Editor item={item} field={field} onDone={() => setEditing(false)} />
    : <div className="group/row"><Shown onEdit={() => setEditing(true)} label={label}>{children}</Shown></div>
}

const LABEL: Record<Field, string> = {
  name: 'Name', category: 'Category', brand: 'Brand', model: 'Model', serial: 'Serial no.', location: 'Location', quantity: 'Quantity',
  condition: 'Condition', status: 'Status', purchaseDate: 'Bought on', purchasePrice: 'Price paid', estValue: 'Est. value',
  supplier: 'Supplier', notes: 'Notes',
}

function show(d: Data, it: ItemX, f: Field): ReactNode {
  switch (f) {
    case 'serial': return it.serial && <span className="font-mono">{it.serial}</span>
    case 'location': return it.location
      ? <Link to={`/l/${it.location}`} className="inline-flex items-center gap-1 hover:underline"><MapPin className="size-3.5 shrink-0" />{it.path}</Link>
      : <span className="text-muted-foreground">{it.path}</span>
    case 'condition': return it.condition && <ConditionBadge condition={it.condition} />
    case 'status': return <StatusBadge d={d} status={it.status} />
    case 'purchaseDate': return day(it.purchaseDate)
    case 'purchasePrice': return euro(it.purchasePrice)
    case 'estValue': return euro(it.estValue)
    case 'notes': return it.notes && <span className="whitespace-pre-line">{it.notes}</span>
    default: return asText(it[f])
  }
}

/** A details list where every editable row can be changed in place. `extra` rows are read-only and hidden when empty. */
export function ItemFacts({ item, fields, extra = [] }: { item: ItemX; fields: Field[]; extra?: [string, ReactNode][] }) {
  const d = useD()
  const ro = extra.filter(([, v]) => v !== '' && v != null && v !== false)
  return (
    <dl className="divide-y">
      {fields.filter((f) => f !== 'serial' || item.tier === 'asset').map((f) => (
        <EditRow key={f} item={item} field={f} label={LABEL[f]}>{show(d, item, f)}</EditRow>
      ))}
      {item.tier !== 'set' && <SetRow item={item} Shown={Shown} />}
      {ro.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-3 py-2.5 text-sm last:pb-0">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
