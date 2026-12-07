import { ChevronLeft, ChevronRight, ExternalLink, ImagePlus, Loader2, MoreHorizontal, Star, Trash2, Type } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, type Photo } from '@/lib/api'
import { useAction } from '@/lib/data'
import { uploadPhotos } from '@/lib/photos'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Confirm } from './dialogs'

// Photos of an item or location: the first one is the cover. Upload from phone camera or files.
export function Photos({ owner, photos }: { owner: string; photos: Photo[] }) {
  const [view, setView] = useState<number | null>(null)
  const [caption, setCaption] = useState<Photo | null>(null)
  const [del, setDel] = useState<Photo | null>(null)
  const op = useAction((b: { key: string; op: string; caption?: string }) => api('POST', '/api/photos/op', { owner, ...b }), {
    success: (_, b) => ({ delete: 'Photo deleted.', cover: 'Cover photo changed.', caption: 'Caption saved.' })[b.op] || 'Saved.',
  })
  const shown = view == null ? null : photos[view]
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((p, n) => (
          <figure key={p.key} className="group relative overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/5">
            <button className="block aspect-[4/3] w-full" onClick={() => setView(n)} aria-label="View photo">
              <img src={p.thumbUrl || p.url} alt={p.caption || ''} loading="lazy" className="size-full object-cover transition group-hover:scale-[1.02]" />
            </button>
            {n === 0 && photos.length > 1 && (
              <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">Cover</span>
            )}
            {p.caption && <figcaption className="truncate px-2.5 py-1.5 text-xs text-muted-foreground">{p.caption}</figcaption>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-xs" variant="secondary" className="absolute top-2 right-2 bg-background/85 opacity-100 shadow-sm backdrop-blur sm:opacity-0 sm:group-hover:opacity-100 data-[state=open]:opacity-100" aria-label="Photo options">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {n > 0 && <DropdownMenuItem onSelect={() => op.mutate({ key: p.key, op: 'cover' })}><Star /> Make cover photo</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => setCaption(p)}><Type /> {p.caption ? 'Edit caption' : 'Add caption'}</DropdownMenuItem>
                {p.url && <DropdownMenuItem asChild><a href={p.url} target="_blank" rel="noopener"><ExternalLink /> Open original</a></DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setDel(p)}><Trash2 /> Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </figure>
        ))}
        <Uploader owner={owner} compact={photos.length > 0} />
      </div>

      <Dialog open={shown != null} onOpenChange={(o) => !o && setView(null)}>
        <DialogContent className="max-w-[min(64rem,calc(100vw-2rem))] gap-3 p-3 sm:max-w-[min(64rem,calc(100vw-2rem))]">
          <DialogHeader className="sr-only"><DialogTitle>Photo</DialogTitle><DialogDescription>{shown?.caption || 'Photo'}</DialogDescription></DialogHeader>
          {shown && (
            <>
              <div className="relative flex items-center justify-center overflow-hidden rounded-lg bg-black">
                <img src={shown.url} alt={shown.caption || ''} className="max-h-[75vh] w-auto object-contain" />
                {photos.length > 1 && (
                  <>
                    <Button size="icon" variant="secondary" className="absolute left-2 rounded-full opacity-80" onClick={() => setView((view! + photos.length - 1) % photos.length)} aria-label="Previous"><ChevronLeft /></Button>
                    <Button size="icon" variant="secondary" className="absolute right-2 rounded-full opacity-80" onClick={() => setView((view! + 1) % photos.length)} aria-label="Next"><ChevronRight /></Button>
                  </>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 px-1 text-sm">
                <span className="truncate">{shown.caption || <span className="text-muted-foreground">No caption</span>}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{view! + 1} / {photos.length}{shown.addedBy ? ` · added by ${shown.addedBy}` : ''}</span>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <CaptionDialog photo={caption} onClose={() => setCaption(null)} onSave={(c) => op.mutateAsync({ key: caption!.key, op: 'caption', caption: c })} />
      <Confirm
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Delete this photo?"
        description="It can still be recovered from the bucket for 90 days."
        action="Delete"
        destructive
        onConfirm={() => op.mutateAsync({ key: del!.key, op: 'delete' })}
      />
    </div>
  )
}

function CaptionDialog({ photo, onClose, onSave }: { photo: Photo | null; onClose: () => void; onSave: (c: string) => Promise<unknown> }) {
  const [v, setV] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={!!photo} onOpenChange={(o) => { if (!o) onClose(); else setV(photo?.caption || '') }}>
      <DialogContent className="sm:max-w-md" onOpenAutoFocus={() => setV(photo?.caption || '')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try { await onSave(v); onClose() } finally { setBusy(false) }
          }}
          className="grid gap-4"
        >
          <DialogHeader><DialogTitle>Caption</DialogTitle><DialogDescription>A few words about what the photo shows.</DialogDescription></DialogHeader>
          <Input value={v} onChange={(e) => setV(e.target.value)} autoFocus placeholder="e.g. serial number sticker" />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Uploader({ owner, compact }: { owner: string; compact: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const up = useAction((files: File[]) => uploadPhotos(owner, files), { success: (n) => `${n} photo${n === 1 ? '' : 's'} added.` })
  const send = (files: FileList | null) => {
    const list = [...(files || [])].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    if (list.length) up.mutate(list)
  }
  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files) }}
      disabled={up.isPending}
      className={cn(
        'flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed text-sm text-muted-foreground transition hover:border-foreground/30 hover:text-foreground',
        compact ? 'aspect-[4/3]' : 'col-span-full py-10',
        drag && 'border-brand bg-brand/5 text-foreground',
      )}
    >
      {up.isPending ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
      <span className="font-medium">{up.isPending ? 'Uploading…' : 'Add photos'}</span>
      {!compact && <span className="text-xs">Take a picture or drop files here</span>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { send(e.target.files); e.target.value = '' }} />
    </button>
  )
}
