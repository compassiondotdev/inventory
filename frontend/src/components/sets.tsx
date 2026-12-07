// Sets: separate items that belong together (a speaker pair). Each member keeps its own code, label and serial;
// counting, moving or lending the set does it to every member.
import { useQueryClient } from '@tanstack/react-query'
import { Boxes, MapPin, Plus, Search, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useD } from '@/App'
import { Code, Pick, StatusBadge, Thumb, type Choice } from '@/components/bits'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FormDialog } from '@/components/dialogs'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api, type Item } from '@/lib/api'
import { useAction, type Data, type Fold, type ItemX } from '@/lib/data'
import { cn } from '@/lib/utils'

const join = (codes: string[], set: string) => api<{ changed: number }>('POST', '/api/bulk', { codes, action: 'join', set })

/** "Speaker pair" for two items with the same name, "… set" for more; empty when the names differ. */
function suggestName(items: Item[]) {
  if (!items.length) return ''
  const same = (k: 'name' | 'brand' | 'model') => items.every((i) => i[k] && i[k] === items[0][k])
  const base = same('brand') && same('model') ? `${items[0].brand} ${items[0].model}`
    : same('name') ? items[0].name.replace(/\s*\([^)]*\)/g, '').trim() : '' // "Power amplifier (unit 1 of 4)" → "Power amplifier"
  return base && `${base} ${items.length === 2 ? 'pair' : 'set'}`
}

const setChoices = (d: Data, except = ''): Choice[] => d.items
  .filter((i) => i.tier === 'set' && i.code !== except && i.status !== 'retired')
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((s) => ({ value: s.code, label: `${s.name} · ${s.code} (${d.members[s.code]?.length || 0})` }))

/** Put one or more items in a new set or an existing one (bulk bar, item menu, the Set row in the details). */
export function GroupDialog({ codes, open, onOpenChange, onDone, startNew }: {
  codes: string[]; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void; startNew?: boolean
}) {
  const d = useD()
  const qc = useQueryClient()
  const nav = useNavigate()
  const items = codes.map((c) => d.itemBy[c]).filter((i) => i && i.tier !== 'set')
  const single = items.length === 1
  const sets = setChoices(d, single ? items[0].set : '')
  const [picked, setMode] = useState<'new' | 'existing' | null>(null)
  const mode = picked ?? (single && sets.length && !startNew ? 'existing' : 'new')
  const [name, setName] = useState<string | null>(null)
  const [target, setTarget] = useState('')
  const shownName = name ?? suggestName(items)

  const submit = async () => {
    if (!items.length) throw toast.error('Sets hold items, not other sets.')
    try {
      let set = target
      if (mode === 'new') {
        if (!shownName.trim()) throw new Error('Give the set a name.')
        const locs = new Set(items.map((i) => i.location))
        const cats = new Set(items.map((i) => i.category))
        const created = await api<Item>('POST', '/api/items', {
          tier: 'set', name: shownName.trim(), status: 'ok',
          location: locs.size === 1 ? items[0].location : '', category: cats.size === 1 ? items[0].category : '',
        })
        set = created.code
      } else if (!set) throw new Error('Choose a set.')
      await join(items.map((i) => i.code), set)
      await qc.invalidateQueries()
      setName(null); setMode(null); setTarget('')
      onDone()
      if (single && mode === 'new') { // a set of one: go there to add the rest
        toast.success(`New set ${set} made. Add the other items to it here.`)
        nav(`/i/${set}`)
      } else {
        toast.success(`${single ? items[0].code + ' is' : `${items.length} items are`} now in set ${set}.`, { action: { label: 'Open set', onClick: () => nav(`/i/${set}`) } })
      }
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title={single ? `Add ${items[0].code} to a set` : `Group ${items.length} items as a set`} submit={mode === 'new' ? 'Make set' : 'Add to set'}
      description="Each item keeps its own code, label and serial number. The set can then be counted, moved or lent out in one go."
      onSubmit={submit}>
      <RadioGroup value={mode} onValueChange={(v) => setMode(v as 'new' | 'existing')} className="grid gap-3">
        <label className="flex items-center gap-2.5 text-sm"><RadioGroupItem value="new" /> {single ? 'Start a new set with it' : 'A new set'}</label>
        {mode === 'new' && (
          <div className="grid gap-2 pl-6">
            <Label htmlFor="set-name">Name of the set</Label>
            <Input id="set-name" value={shownName} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Mackie Thump GO pair" />
          </div>
        )}
        <label className={cn('flex items-center gap-2.5 text-sm', !sets.length && 'opacity-50')}>
          <RadioGroupItem value="existing" disabled={!sets.length} /> Add to an existing set
        </label>
        {mode === 'existing' && <div className="pl-6"><Pick value={target} onChange={setTarget} placeholder="Choose a set" choices={sets} /></div>}
      </RadioGroup>
      <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-muted/50 p-2 text-sm">
        {items.map((i) => <li key={i.code} className="flex gap-2"><Code>{i.code}</Code><span className="truncate">{i.name}</span></li>)}
      </ul>
    </FormDialog>
  )
}

/** The members of a set, with remove buttons and "Add items". */
export function SetMembers({ set, compact }: { set: ItemX; compact?: boolean }) {
  const d = useD()
  const members = d.members[set.code] || []
  const [adding, setAdding] = useState(false)
  const leave = useAction((code: string) => join([code], ''), { success: (_, c) => `${c} taken out of the set.` })
  return (
    <div>
      {members.length ? (
        <ul className={cn('divide-y', !compact && '-mx-4 -mt-1')}>
          {members.map((m) => (
            <li key={m.code} className={cn('group/m flex items-center gap-3 py-2', !compact && 'px-4')}>
              <Thumb photo={m.photos[0]} className="size-9 rounded-md" />
              <Link to={`/i/${m.code}`} className="min-w-0 flex-1 hover:underline">
                <div className="truncate text-sm font-medium">{m.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  <span className="font-mono">{m.code}</span>
                  {m.serial && <> · SN <span className="font-mono">{m.serial}</span></>}
                  {m.tier !== 'asset' && <> · qty {m.quantity ?? '?'}</>}
                  {m.location !== set.location && <> · {m.path}</>}
                  {m.onLoan > 0 && <span className="text-sky-600 dark:text-sky-400"> · {m.onLoan} lent out</span>}
                </div>
              </Link>
              {!compact && <StatusBadge d={d} status={m.status} />}
              <Button variant="ghost" size="icon-sm" aria-label={`Take ${m.code} out of the set`} title="Take out of the set" disabled={leave.isPending}
                className="text-muted-foreground opacity-0 group-hover/m:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={() => leave.mutate(m.code)}><X /></Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-sm text-muted-foreground">No items in this set yet.</p>
      )}
      <Button variant="outline" size="sm" className="mt-3" onClick={() => setAdding(true)}><Plus /> Add items</Button>
      <AddMembers set={set} d={d} open={adding} onOpenChange={setAdding} />
    </div>
  )
}

function AddMembers({ set, d, open, onOpenChange }: { set: ItemX; d: Data; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [pick, setPick] = useState<Set<string>>(new Set())
  const list = useMemo(() => {
    const t = text.trim().toLowerCase()
    return d.items
      .filter((i) => i.tier !== 'set' && i.set !== set.code && i.status !== 'retired')
      .filter((i) => !t || [i.code, i.name, i.brand, i.model, i.serial].some((v) => (v || '').toLowerCase().includes(t)))
      // things already in the same place first
      .sort((a, b) => Number(b.location === set.location) - Number(a.location === set.location) || a.name.localeCompare(b.name))
      .slice(0, 60)
  }, [d, text, set])
  const close = (o: boolean) => { onOpenChange(o); if (!o) { setPick(new Set()); setText('') } }
  return (
    <FormDialog open={open} onOpenChange={close} title={`Add items to ${set.name}`} submit={pick.size ? `Add ${pick.size}` : 'Add'}
      onSubmit={async () => {
        if (!pick.size) throw toast.error('Tick the items to add.')
        try {
          await join([...pick], set.code)
          await qc.invalidateQueries()
          toast.success(`Added ${pick.size} item${pick.size === 1 ? '' : 's'}.`)
          setPick(new Set())
        } catch (e) { toast.error((e as Error).message); throw e }
      }}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search name, code, serial…" className="pl-9" autoFocus />
      </div>
      <ul className="-mx-1 max-h-72 overflow-y-auto">
        {list.map((i) => (
          <li key={i.code}>
            <label className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-1.5 hover:bg-accent">
              <Checkbox checked={pick.has(i.code)} onCheckedChange={(v) => setPick((s) => { const n = new Set(s); if (v) n.add(i.code); else n.delete(i.code); return n })} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{i.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  <span className="font-mono">{i.code}</span> · {i.path}{i.set && ` · now in ${i.set}`}
                </span>
              </span>
            </label>
          </li>
        ))}
        {!list.length && <li className="px-1 py-4 text-center text-sm text-muted-foreground">Nothing found.</li>}
      </ul>
    </FormDialog>
  )
}

/** Link from a member to its set. */
export function PartOfSet({ item }: { item: Item }) {
  const d = useD()
  const s = item.set && d.itemBy[item.set]
  if (!s) return null
  return (
    <Link to={`/i/${s.code}`} className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-xs font-medium text-brand hover:bg-brand/15">
      <Boxes className="size-3.5" /> Part of {s.name}
    </Link>
  )
}

export const setSize = (d: Data, code: string) => (d.members[code] || []).length

/** The "Set" row in an item's details: hover and pick a set, start a new one, or take the item out. */
export function SetRow({ item, Shown }: { item: ItemX; Shown: (p: { children: React.ReactNode; onEdit: () => void; label: string }) => React.ReactNode }) {
  const d = useD()
  const [editing, setEditing] = useState(false)
  const [making, setMaking] = useState(false)
  const move = useAction((set: string) => join([item.code], set), {
    success: (_, set) => (set ? `Added to ${d.itemBy[set]?.name || set}.` : 'Taken out of the set.'),
  })
  const NONE = '__none__', NEW = '__new__'
  const choices = setChoices(d)
  return (
    <div className="group/row grid grid-cols-[8.5rem_1fr] items-start gap-3 py-2 text-sm first:pt-0 last:pb-0">
      <dt className="pt-1 text-muted-foreground">Set</dt>
      <dd className="min-w-0">
        {editing ? (
          <Select defaultOpen value={item.set || NONE} disabled={move.isPending}
            onValueChange={(v) => {
              setEditing(false)
              if (v === NEW) setMaking(true)
              else if ((v === NONE ? '' : v) !== item.set) move.mutate(v === NONE ? '' : v)
            }}
            onOpenChange={(o) => { if (!o) setTimeout(() => setEditing(false), 0) }}>
            <SelectTrigger size="sm" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent position="popper" className="max-h-80">
              <SelectItem value={NONE}>Not in a set</SelectItem>
              {choices.length > 0 && <SelectSeparator />}
              {choices.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
              <SelectSeparator />
              <SelectItem value={NEW}><Plus /> New set…</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <Shown onEdit={() => setEditing(true)} label="Set">
            {item.set && d.itemBy[item.set] ? <PartOfSet item={item} />
              : <span className="text-muted-foreground/70">Add to a set…</span>}
          </Shown>
        )}
        <GroupDialog codes={[item.code]} open={making} onOpenChange={setMaking} onDone={() => setMaking(false)} startNew />
      </dd>
    </div>
  )
}

/** A set's photo, or a set icon when it has none. */
export function ItemThumb({ item, className }: { item: ItemX; className?: string }) {
  if (item.tier !== 'set' || item.photos[0]) return <Thumb photo={item.photos[0]} className={className} />
  return <div className={cn('grid size-10 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand', className)}><Boxes className="size-5" /></div>
}

/**
 * A compact list where set members sit under their set. `row` draws a top-level line; members get a standard
 * indented line, greyed out with their location when they are somewhere else.
 */
export function FoldedList({ folds, row, skip, href = (c) => `/i/${c}` }: {
  folds: Fold[]; row: (i: ItemX) => ReactNode; skip?: string; href?: (code: string) => string
}) {
  const d = useD()
  return (
    <ul className="divide-y">
      {folds.map((f) => (
        <li key={f.item.code}>
          {row(f.item)}
          {!!f.members?.length && (
            <ul className="pb-1.5">
              {f.members.filter((m) => m.item.code !== skip).map(({ item: m, away }) => (
                <li key={m.code}>
                  <Link to={href(m.code)} title={away ? `Part of this set, but kept in ${m.path}` : undefined}
                    className={cn('flex items-center gap-3 py-1.5 pr-4 pl-9 hover:bg-accent/50', away && 'text-muted-foreground')}>
                    <span className="h-7 border-l-2 border-brand/25" />
                    <Thumb photo={m.photos[0]} className={cn('size-7 rounded-md', away && 'opacity-40 grayscale')} />
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate text-sm', away && 'opacity-70')}>{m.name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        <span className="font-mono">{m.code}</span>{m.serial && <> · SN <span className="font-mono">{m.serial}</span></>}
                        {away && <span className="ml-1 inline-flex items-center gap-0.5 font-medium text-amber-700 dark:text-amber-400"><MapPin className="size-3" />In another location: {m.path}</span>}
                      </div>
                    </div>
                    {!away && <StatusBadge d={d} status={m.status} />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
