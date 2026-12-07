import { useQueryClient } from '@tanstack/react-query'
import { Boxes, Check, CheckCheck, ChevronDown, Loader2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { useD } from '@/App'
import { Empty, PageHeader, Pick, Thumb, optChoices } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { api, type Audit } from '@/lib/api'
import { TIER_ORDER, foldSets, isCountable, type ItemX } from '@/lib/data'
import { day } from '@/lib/format'
import { cn } from '@/lib/utils'

type Line = { result: 'skip' | 'found' | 'missing'; qty: string; condition: string; note: string; open?: boolean }
const blank: Line = { result: 'skip', qty: '', condition: '', note: '' }

export default function CountPage() {
  const d = useD()
  const { code = '' } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const l = d.locBy[code]
  const rows = useMemo(() => {
    if (!l) return []
    const sub = d.subtree(code)
    return d.items.filter((i) => sub.has(i.location) && isCountable(i))
      .sort((a, b) => a.path.localeCompare(b.path) || TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.name.localeCompare(b.name))
  }, [d, code, l])
  const sub = useMemo(() => (l ? d.subtree(code) : new Set<string>()), [d, code, l])
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [notes, setNotes] = useState('')
  const [show, setShow] = useState<'all' | 'todo' | 'done'>('all')
  const [busy, setBusy] = useState(false)
  if (!l) return <Empty title="Location not found" />

  const line = (c: string) => lines[c] || blank
  const upd = (c: string, p: Partial<Line>) => setLines((o) => ({ ...o, [c]: { ...(o[c] || blank), ...p } }))
  // filled in on this sheet
  const touched = (i: ItemX) => line(i.code).result !== 'skip' || line(i.code).qty !== ''
  // done: filled in now, or already counted recently (here or on another location's sheet), as on the Counts page
  const isDone = (i: ItemX) => touched(i) || i.check === 'ok'
  const done = rows.filter(isDone).length
  const filled = rows.filter(touched).length
  const missing = rows.filter((i) => line(i.code).result === 'missing').length
  const pct = rows.length ? Math.round((100 * done) / rows.length) : 0
  const shown = rows.filter((i) => show === 'all' || (show === 'done') === isDone(i))

  const allFound = () => setLines((o) => {
    const n = { ...o }
    for (const i of rows) if (!isDone(i)) n[i.code] = { ...(n[i.code] || blank), result: 'found' }
    return n
  })

  const save = async () => {
    if (!filled) return toast.error('Nothing was filled in yet.')
    setBusy(true)
    try {
      const body = {
        notes,
        lines: Object.fromEntries(rows.map((i) => {
          const x = line(i.code)
          return [i.code, { result: x.result, qty: x.qty === '' ? null : Number(x.qty), condition: x.condition, note: x.note }]
        })),
      }
      const a = await api<Audit>('POST', `/api/locations/${encodeURIComponent(code)}/count`, body)
      const t = (r: string) => a.lines.filter((x) => x.result === r).length
      toast.success(`Count saved: ${t('found')} found, ${t('counted')} counted, ${t('missing')} missing.`)
      await qc.invalidateQueries()
      nav(`/counts/${a.id}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  let lastPath = ''
  return (
    <>
      <PageHeader
        crumbs={[{ to: '/counts', label: 'Counts' }, { to: `/l/${code}`, label: l.path }]}
        title={`Count ${l.name}`}
        subtitle={`Tap Found or Missing for each item. For bulk stock, type how many you see. Rows you leave alone are not changed. Items counted in the last ${d.staleDays % 365 === 0 ? `${(d.staleDays / 365) * 12} months` : `${d.staleDays} days`} are already done; you can still count them again.`}
      />

      {/* progress header */}
      <div className="sticky top-14 z-20 -mx-4 mb-4 border-b bg-canvas/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-card/90 lg:top-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="min-w-40 flex-1">
            <div className="flex items-baseline justify-between text-sm">
              <span><span className="text-lg font-semibold tabular">{done}</span><span className="text-muted-foreground"> of {rows.length} done</span></span>
              {missing > 0 && <span className="text-xs font-medium text-red-600 dark:text-red-400">{missing} missing</span>}
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} /></div>
          </div>
          <ToggleGroup type="single" variant="outline" size="sm" value={show} onValueChange={(v) => v && setShow(v as typeof show)}>
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="todo">To do · {rows.length - done}</ToggleGroupItem>
            <ToggleGroupItem value="done">Done · {done}</ToggleGroupItem>
          </ToggleGroup>
          <Button variant="outline" size="sm" onClick={allFound} disabled={done === rows.length}><CheckCheck /> Rest found</Button>
        </div>
      </div>

      {!rows.length ? <Empty title="No items in this location" /> : (
        <div className="space-y-2">
          {(() => {
            const shownCodes = new Set(shown.map((i) => i.code))
            const card = (i: ItemX) => {
              const x = line(i.code)
              const diff = x.qty !== '' && i.quantity != null ? Number(x.qty) - i.quantity : null
              return (
                <div className={cn('rounded-xl bg-card p-3 ring-1 ring-foreground/[0.07] transition',
                    x.result === 'found' && 'ring-emerald-500/40', x.result === 'missing' && 'bg-red-50/60 ring-red-500/40 dark:bg-red-500/5',
                    x.qty !== '' && x.result === 'skip' && 'ring-emerald-500/40', !touched(i) && i.check === 'ok' && 'ring-emerald-500/20')}>
                    <div className="flex items-center gap-3">
                      <Thumb photo={i.photos[0]} className="size-12" />
                      <div className="min-w-0 flex-1">
                        <Link to={`/i/${i.code}`} className="block truncate text-sm font-medium hover:underline">{i.name}</Link>
                        <div className="truncate text-xs text-muted-foreground">
                          {[i.code, [i.brand, i.model].filter(Boolean).join(' '), i.serial && `SN ${i.serial}`].filter(Boolean).join(' · ')}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          expected {i.quantity ?? '?'} · {i.check === 'ok'
                            ? <span className="text-emerald-700 dark:text-emerald-400">already counted {day(i.lastChecked)}{i.checkedBy && ` by ${i.checkedBy}`}</span>
                            : <span className="text-amber-600 dark:text-amber-400">{i.check === 'never' ? 'never counted' : 'not counted recently'}</span>}
                        </div>
                      </div>
                      <div className="hidden items-center gap-2 sm:flex">
                        <Controls i={i} x={x} upd={upd} />
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2 sm:hidden"><Controls i={i} x={x} upd={upd} /></div>
                    {diff != null && diff !== 0 && (
                      <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-muted/60 p-2 text-center text-xs">
                        <div><div className="text-muted-foreground">Expected</div><div className="text-base font-semibold tabular">{i.quantity}</div></div>
                        <div><div className="text-muted-foreground">Counted</div><div className="text-base font-semibold tabular">{x.qty}</div></div>
                        <div><div className="text-muted-foreground">Difference</div><div className={cn('text-base font-semibold tabular', diff < 0 ? 'text-amber-600' : 'text-sky-600')}>{diff > 0 ? '+' : ''}{diff}</div></div>
                      </div>
                    )}
                    {x.open && (
                      <div className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2">
                        <Pick value={x.condition} onChange={(v) => upd(i.code, { condition: v })} blank={`Condition unchanged${i.condition ? ` (${i.condition})` : ''}`} choices={optChoices(d.conditions)} />
                        <Input value={x.note} onChange={(e) => upd(i.code, { note: e.target.value })} placeholder="Note" />
                      </div>
                    )}
                  </div>
              )
            }
            const away = (m: ItemX) => (
              <div key={m.code} className="flex items-center gap-3 rounded-xl border border-dashed p-3 text-muted-foreground">
                <Thumb photo={m.photos[0]} className="size-12 opacity-40 grayscale" />
                <div className="min-w-0 flex-1">
                  <Link to={`/i/${m.code}`} className="block truncate text-sm hover:underline">{m.name}</Link>
                  <div className="truncate text-xs"><span className="font-mono">{m.code}</span>{m.serial && ` · SN ${m.serial}`}</div>
                  <div className="text-xs font-medium text-amber-700 dark:text-amber-400">In another location: {m.path}. Not part of this count.</div>
                </div>
              </div>
            )
            return foldSets(d, shown, (i) => sub.has(i.location)).map((f) => {
              const present = (f.members || []).filter((m) => !m.away && shownCodes.has(m.item.code)).map((m) => m.item)
              const path = (present[0] || f.item).path
              const head = path !== lastPath ? path : null
              lastPath = path
              return (
                <div key={f.item.code}>
                  {head && <div className="px-1 pt-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{head}</div>}
                  {f.members ? (
                    <div className="rounded-2xl bg-brand/[0.04] p-2 ring-1 ring-brand/15">
                      <Link to={`/i/${f.item.code}`} className="flex items-center gap-2 px-1.5 pt-0.5 pb-2 text-sm font-medium hover:underline">
                        <Boxes className="size-4 text-brand" /> {f.item.name}
                        <span className="font-normal text-muted-foreground">· set of {f.members.length}</span>
                      </Link>
                      <div className="space-y-2">
                        {f.members.map((m) => (m.away ? away(m.item) : shownCodes.has(m.item.code) ? <div key={m.item.code}>{card(m.item)}</div> : null))}
                      </div>
                    </div>
                  ) : card(f.item)}
                </div>
              )
            })
          })()}
          {!shown.length && <div className="py-10 text-center text-sm text-muted-foreground">{show === 'todo' ? 'Everything is done.' : 'Nothing done yet.'}</div>}
          <div className="pt-4">
            <label className="mb-2 block text-sm font-medium" htmlFor="notes">Notes about this count</label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="bg-card" placeholder="Anything the next person should know" />
          </div>
        </div>
      )}

      <div className="sticky bottom-20 z-20 mt-6 flex items-center justify-between gap-3 rounded-2xl bg-night p-2 pl-4 text-white shadow-2xl lg:bottom-4">
        <span className="text-sm">{rows.length - done ? `${rows.length - done} item${rows.length - done === 1 ? '' : 's'} to go` : 'All done'}</span>
        <Button onClick={save} disabled={busy || !filled} variant="gold">
          {busy && <Loader2 className="animate-spin" />} Save count
        </Button>
      </div>
    </>
  )
}

function Controls({ i, x, upd }: { i: ItemX; x: Line; upd: (c: string, p: Partial<Line>) => void }) {
  const tap = (r: Line['result']) => upd(i.code, { result: x.result === r ? 'skip' : r })
  return (
    <>
      {i.tier === 'bulk' && (
        <Input type="number" min={0} inputMode="numeric" value={x.qty} onChange={(e) => upd(i.code, { qty: e.target.value })}
          placeholder="count" aria-label={`Count for ${i.code}`} className="h-10 w-20 text-center tabular" />
      )}
      <button onClick={() => tap('found')} aria-pressed={x.result === 'found'}
        className={cn('flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 ring-foreground/10 transition sm:flex-none',
          x.result === 'found' ? 'bg-emerald-600 text-white ring-emerald-600' : 'hover:bg-accent')}>
        <Check className="size-4" /> Found
      </button>
      <button onClick={() => tap('missing')} aria-pressed={x.result === 'missing'}
        className={cn('flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 ring-foreground/10 transition sm:flex-none',
          x.result === 'missing' ? 'bg-red-600 text-white ring-red-600' : 'hover:bg-accent')}>
        <X className="size-4" /> Missing
      </button>
      <Button variant="ghost" size="icon" className="size-10" onClick={() => upd(i.code, { open: !x.open })} aria-label="Condition and note">
        <ChevronDown className={cn('transition', x.open && 'rotate-180')} />
      </Button>
    </>
  )
}
