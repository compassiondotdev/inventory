import { useQueryClient } from '@tanstack/react-query'
import { Box, DoorOpen, Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useD } from '@/App'
import { Empty, PageHeader, Panel, Pick, locationChoices } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type Location } from '@/lib/api'
import { cn } from '@/lib/utils'

export default function LocationFormPage() {
  const { code } = useParams()
  const [q] = useSearchParams()
  return <LocationForm key={`${code || 'new'}|${q.get('parent') || ''}`} />
}

function LocationForm() {
  const d = useD()
  const { code } = useParams()
  const [q] = useSearchParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const isNew = !code
  const l = code ? d.locBy[code] : undefined
  const [f, setF] = useState({
    name: l?.name || '', parent: l?.parent || q.get('parent') || '', kind: l?.kind || (q.get('parent') ? 'container' : 'room'), description: l?.description || '',
  })
  const [busy, setBusy] = useState(false)
  if (!isNew && !l) return <Empty title="Location not found" />

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = isNew ? await api<Location>('POST', '/api/locations', f) : await api<Location>('PUT', `/api/locations/${encodeURIComponent(code!)}`, f)
      toast.success('Saved.')
      await qc.invalidateQueries()
      nav(`/l/${r.code}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // a location can't go inside itself or anything inside it
  const blocked = code ? d.subtree(code) : new Set<string>()
  const kinds = [
    { key: 'room', label: 'Room / area', hint: 'A place: sound booth, storage room, stage.', icon: DoorOpen },
    { key: 'container', label: 'Container', hint: 'Something that holds things: box, case, cabinet.', icon: Box },
  ]
  return (
    <form onSubmit={save} className="mx-auto max-w-2xl">
      <PageHeader crumbs={[{ to: '/locations', label: 'Locations' }]} title={isNew ? 'New location' : `Edit ${l!.name}`} />
      <Panel>
        <div className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="name">Name<span className="text-red-500">*</span></Label>
            <Input id="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus={isNew} placeholder="e.g. Box 4 (red crate)" />
          </div>
          <div className="grid gap-2">
            <Label>Kind</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {kinds.map((k) => (
                <button type="button" key={k.key} onClick={() => setF({ ...f, kind: k.key })}
                  className={cn('flex gap-3 rounded-lg p-3 text-left ring-1 ring-foreground/10 transition', f.kind === k.key ? 'bg-brand/[0.07] ring-2 ring-brand' : 'hover:bg-accent')}>
                  <k.icon className={cn('mt-0.5 size-5 shrink-0', f.kind === k.key ? 'text-brand' : 'text-muted-foreground')} />
                  <span><span className="block text-sm font-medium">{k.label}</span><span className="block text-xs text-muted-foreground">{k.hint}</span></span>
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Inside</Label>
            <Pick value={f.parent} onChange={(v) => setF({ ...f, parent: v })} blank="— top level (a room) —" choices={locationChoices(d).filter((c) => !blocked.has(c.value))} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="desc">Description</Label>
            <Textarea id="desc" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Where exactly, what goes in it" />
          </div>
        </div>
      </Panel>
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" asChild><Link to={isNew ? '/locations' : `/l/${code}`}>Cancel</Link></Button>
        <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {isNew ? 'Create location' : 'Save changes'}</Button>
      </div>
    </form>
  )
}
