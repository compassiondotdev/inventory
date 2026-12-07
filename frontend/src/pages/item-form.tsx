import { useQueryClient } from '@tanstack/react-query'
import { Box, Boxes, Layers, Loader2, Package2 } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useD } from '@/App'
import { Empty, PageHeader, Panel, Pick, locationChoices, optChoices } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, api, type Item } from '@/lib/api'
import { itemsContext, locationContext } from '@/lib/browse'
import { uploadPhotos } from '@/lib/photos'
import { cn } from '@/lib/utils'

const TIER_INFO: Record<string, { icon: typeof Box; hint: string }> = {
  asset: { icon: Box, hint: 'One specific thing with its own label: mic, mixer, DI box.' },
  bulk: { icon: Layers, hint: 'Interchangeable things you count: XLR cables, clips.' },
  consumable: { icon: Package2, hint: 'Present or not: screws, cable ties.' },
  set: { icon: Boxes, hint: 'Separate items that belong together, like a speaker pair. Add the items after saving.' },
}

type F = Record<string, string>

// A fresh form for every item / "like" source, so state never leaks from one to the next.
export default function ItemFormPage() {
  const { code } = useParams()
  const [q] = useSearchParams()
  const [reloads, setReloads] = useState(0)
  return <ItemForm key={`${code || 'new'}|${q.get('like') || ''}|${q.get('location') || ''}|${reloads}`} reload={() => setReloads((n) => n + 1)} />
}

function ItemForm({ reload }: { reload: () => void }) {
  const d = useD()
  const { code } = useParams()
  const [q] = useSearchParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const isNew = !code
  // came from a list on the item page: go back to the item with that list still attached
  const keep = !isNew && q.get('in') ? `?${q.get('in') === 'items' ? itemsContext(q) : locationContext(q.get('in')!)}` : ''
  const like = d.itemBy[q.get('like') || '']
  const existing = code ? d.itemBy[code] : undefined
  const src: Partial<Item> | undefined = isNew
    ? like ? { ...like, serial: '', notes: '' } : { tier: q.get('tier') || 'asset', status: 'ok', quantity: 1 }
    : existing
  const [f, setF] = useState<F>(() => ({
    tier: src?.tier || 'asset', name: src?.name || '', category: src?.category || '', brand: src?.brand || '', model: src?.model || '',
    serial: src?.serial || '', location: q.get('location') || src?.location || '', quantity: src?.quantity == null ? '' : String(src.quantity),
    condition: src?.condition || '', status: src?.status || 'ok', purchaseDate: src?.purchaseDate || '',
    purchasePrice: src?.purchasePrice == null ? '' : String(src.purchasePrice), estValue: src?.estValue == null ? '' : String(src.estValue),
    supplier: src?.supplier || '', notes: src?.notes || '',
  }))
  const [checkedNow, setCheckedNow] = useState(true)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  if (!isNew && !existing) return <Empty title="Item not found" />

  const set = (k: string) => (v: string) => setF((o) => ({ ...o, [k]: v }))
  const on = (k: string) => (e: { target: { value: string } }) => set(k)(e.target.value)
  const asset = f.tier === 'asset'
  const isSet = f.tier === 'set'

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const go = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value || 'item'
    const money = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
    const body = {
      ...f, serial: asset ? f.serial : '', quantity: asset ? 1 : f.quantity === '' ? null : Number(f.quantity),
      purchasePrice: money(f.purchasePrice), estValue: money(f.estValue), checkedNow: isNew && checkedNow, rev: existing?.rev || '',
    }
    if ([body.purchasePrice, body.estValue].some((x) => x != null && isNaN(x))) return toast.error('Prices must be numbers.')
    setBusy(go)
    try {
      if (isNew) {
        const created = await api<Item>('POST', '/api/items', body)
        if (files.length) await uploadPhotos(created.code, files)
        toast.success(`Created ${created.code}.`)
        await qc.invalidateQueries()
        nav(go === 'another' ? `/new?like=${created.code}` : `/i/${created.code}`)
      } else {
        await api('PUT', `/api/items/${encodeURIComponent(code!)}`, body)
        toast.success('Saved.')
        await qc.invalidateQueries()
        nav(`/i/${code}${keep}`)
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // someone saved this item while the form was open: show their version instead of overwriting it
        await qc.invalidateQueries()
        toast.error('Someone else changed this item while you were editing.', { description: 'The form now shows their version. Make your change again and save.', duration: 10000 })
        reload()
        return
      }
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl">
      <PageHeader
        crumbs={isNew ? [{ to: '/items', label: 'Items' }] : [{ to: '/items', label: 'Items' }, { to: `/i/${code}`, label: code! }]}
        title={isNew ? 'New item' : `Edit ${existing!.name}`}
        subtitle={isNew ? (like ? `Copied from ${like.code} ${like.name}. The new code is given when you save.` : 'The code (A-, B-, C- or S-number) is given when you save.') : undefined}
      />

      <div className="space-y-5">
        <Panel title="Type">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {d.tiers.map((t) => {
              const I = TIER_INFO[t.key]?.icon || Box
              const sel = f.tier === t.key
              return (
                <button
                  type="button" key={t.key} disabled={!isNew} onClick={() => set('tier')(t.key)}
                  className={cn('flex gap-3 rounded-lg p-3 text-left ring-1 ring-foreground/10 transition disabled:cursor-not-allowed',
                    sel ? 'bg-brand/[0.07] ring-2 ring-brand' : 'hover:bg-accent disabled:opacity-50')}
                >
                  <I className={cn('mt-0.5 size-5 shrink-0', sel ? 'text-brand' : 'text-muted-foreground')} />
                  <span>
                    <span className="block text-sm font-medium">{t.label}</span>
                    <span className="block text-xs text-muted-foreground">{TIER_INFO[t.key]?.hint}</span>
                  </span>
                </button>
              )
            })}
          </div>
          {!isNew && <p className="mt-2 text-xs text-muted-foreground">The type can't change after the item is created (it decides the code).</p>}
        </Panel>

        <Panel title="What is it">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2" required>
              <Input value={f.name} onChange={on('name')} required placeholder="e.g. Dynamic vocal microphone" autoFocus={isNew} />
            </Field>
            <Field label="Category">
              <Input value={f.category} onChange={on('category')} list="cats" placeholder="Choose or type" />
              <datalist id="cats">{d.categories.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="Brand"><Input value={f.brand} onChange={on('brand')} /></Field>
            <Field label="Model"><Input value={f.model} onChange={on('model')} /></Field>
            {asset && <Field label="Serial number"><Input value={f.serial} onChange={on('serial')} className="font-mono" /></Field>}
          </div>
        </Panel>

        <Panel title="Where and how it is">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Location"><Pick value={f.location} onChange={set('location')} blank="— no location —" choices={locationChoices(d)} /></Field>
            {!asset && !isSet && <Field label="Quantity" hint="Leave empty if unknown."><Input type="number" min={0} inputMode="numeric" value={f.quantity} onChange={on('quantity')} /></Field>}
            <Field label="Condition"><Pick value={f.condition} onChange={set('condition')} blank="–" choices={optChoices(d.conditions)} /></Field>
            <Field label="Status"><Pick value={f.status} onChange={set('status')} choices={optChoices(d.statuses)} /></Field>
          </div>
        </Panel>

        <Panel title="Purchase and value">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Purchase date"><Input type="date" value={f.purchaseDate} onChange={on('purchaseDate')} /></Field>
            <Field label="Supplier"><Input value={f.supplier} onChange={on('supplier')} /></Field>
            <Field label="Purchase price (€)"><Input inputMode="decimal" value={f.purchasePrice} onChange={on('purchasePrice')} /></Field>
            <Field label="Estimated value now (€)"><Input inputMode="decimal" value={f.estValue} onChange={on('estValue')} /></Field>
          </div>
        </Panel>

        <Panel title="Notes">
          <Textarea value={f.notes} onChange={on('notes')} rows={4} placeholder="Anything worth knowing: quirks, what's in the case, who uses it" />
        </Panel>

        {isNew && (
          <Panel title="Photos">
            <Input type="file" accept="image/*" multiple onChange={(e) => setFiles([...(e.target.files || [])])} />
            {files.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{files.length} photo{files.length === 1 ? '' : 's'} will be added after saving.</p>}
            <label className="mt-4 flex items-center gap-2.5 text-sm">
              <Checkbox checked={checkedNow} onCheckedChange={(v) => setCheckedNow(!!v)} />
              I'm looking at it now (mark as counted today)
            </label>
          </Panel>
        )}
      </div>

      <div className="sticky bottom-20 z-20 mt-6 flex flex-wrap items-center justify-end gap-2 rounded-xl bg-card/90 p-3 ring-1 ring-foreground/10 shadow-lg backdrop-blur lg:bottom-4">
        <Button type="button" variant="ghost" asChild><Link to={isNew ? '/items' : `/i/${code}${keep}`}>Cancel</Link></Button>
        {isNew && <Button type="submit" variant="outline" value="another" disabled={!!busy}>{busy === 'another' && <Loader2 className="animate-spin" />} Save and add another like this</Button>}
        <Button type="submit" value="item" disabled={!!busy}>{busy === 'item' && <Loader2 className="animate-spin" />} {isNew ? 'Create item' : 'Save changes'}</Button>
      </div>
    </form>
  )
}

function Field({ label, children, hint, className, required }: { label: string; children: ReactNode; hint?: string; className?: string; required?: boolean }) {
  return (
    <div className={cn('grid content-start gap-2', className)}>
      <Label>{label}{required && <span className="text-red-500">*</span>}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
