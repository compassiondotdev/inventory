import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useD } from '@/App'
import { PageHeader, Panel } from '@/components/bits'
import { Timeline } from '@/components/timeline'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type Event } from '@/lib/api'

const PAGE = 200

export default function Activity() {
  const d = useD()
  const [q] = useSearchParams()
  const before = q.get('before') || ''
  const [text, setText] = useState('')
  const ev = useQuery({
    queryKey: ['events', before],
    queryFn: () => api<Event[]>('GET', `/api/events?limit=${PAGE}${before ? `&before=${encodeURIComponent(before)}` : ''}`),
  })
  const events = ev.data || []
  const t = text.trim().toLowerCase()
  const shown = t ? events.filter((e) => [e.summary, e.item, e.actor, e.kind].some((v) => (v || '').toLowerCase().includes(t))) : events
  return (
    <>
      <PageHeader
        title="Activity"
        subtitle="Every change, newest first."
        actions={
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Filter by text, code or name" className="w-72 bg-card pl-9" />
          </div>
        }
      />
      <Panel>
        {ev.isLoading ? <div className="py-10 text-center text-sm text-muted-foreground">Loading…</div>
          : ev.error ? <div className="py-10 text-center text-sm text-red-600">{(ev.error as Error).message}</div>
          : <Timeline events={shown} today={d.today} empty={t ? 'Nothing matches.' : 'No activity.'} />}
      </Panel>
      <div className="mt-4 flex justify-between">
        {before ? <Button variant="outline" asChild><Link to="/activity">Newest</Link></Button> : <span />}
        {events.length === PAGE && (
          <Button variant="outline" asChild><Link to={`/activity?before=${encodeURIComponent(events[events.length - 1].id)}`}>Older</Link></Button>
        )}
      </div>
    </>
  )
}
