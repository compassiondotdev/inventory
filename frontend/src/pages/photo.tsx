import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

// Opened from the photo links in the Excel exports: #/photo?key=photos/A-001_….jpg
export default function PhotoPage() {
  const [q] = useSearchParams()
  const key = q.get('key') || ''
  const r = useQuery({ queryKey: ['photo', key], queryFn: () => api<{ url: string }>('POST', '/api/photo-url', { key }), enabled: !!key })
  const owner = (key.split('/')[1] || '').split('_')[0]
  return (
    <>
      <PageHeader
        title={key.split('/').pop() || 'Photo'}
        actions={
          <>
            {owner && <Button variant="outline" asChild><Link to={`/${owner.startsWith('L-') ? 'l' : 'i'}/${owner}`}><ArrowLeft /> Open {owner}</Link></Button>}
            {r.data && <Button variant="outline" asChild><a href={r.data.url} target="_blank" rel="noopener"><ExternalLink /> Original</a></Button>}
          </>
        }
      />
      {r.error ? <p className="text-sm text-red-600">{(r.error as Error).message}</p>
        : r.data ? <img src={r.data.url} alt="" className="mx-auto max-h-[80vh] rounded-xl ring-1 ring-foreground/10" />
        : <p className="text-sm text-muted-foreground">Loading…</p>}
    </>
  )
}
