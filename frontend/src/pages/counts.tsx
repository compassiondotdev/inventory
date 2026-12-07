import { ChevronRight, ClipboardCheck } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useD } from '@/App'
import { Bar, Empty, PageHeader, Panel, Pill, Stat, type Tone } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { isCountable } from '@/lib/data'
import { dt, when } from '@/lib/format'

export function Audits() {
  const d = useD()
  const act = d.items.filter(isCountable)
  return (
    <>
      <PageHeader title="Counts" subtitle="Walk through a room and tick off what's there. Every count is kept here." />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Panel className="lg:col-span-2" title="Start a count" bodyClass="p-0">
          <ul className="divide-y">
            {d.tree.map((t) => {
              const sub = d.subtree(t.code)
              const its = act.filter((i) => sub.has(i.location))
              const pct = its.length ? Math.round((100 * its.filter((i) => i.check === 'ok').length) / its.length) : 0
              return (
                <li key={t.code}>
                  <Link to={`/l/${t.code}/count`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50">
                    <div className="min-w-0 flex-1" style={{ paddingLeft: `${t.depth * 1}rem` }}>
                      <div className={t.depth ? 'truncate text-sm' : 'truncate text-sm font-medium'}>{t.name}</div>
                      <div className="mt-1 flex items-center gap-2"><Bar pct={pct} className="max-w-28" /><span className="text-[11px] text-muted-foreground">{its.length} items · {pct}%</span></div>
                    </div>
                    <ClipboardCheck className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </Panel>
        <div className="lg:col-span-3">
          {d.audits.length ? (
            <Panel title="Past counts" bodyClass="p-0">
              <ul className="divide-y">
                {d.audits.map((a) => {
                  const missing = a.lines.filter((x) => x.result === 'missing').length
                  return (
                    <li key={a.id}>
                      <Link to={`/counts/${a.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/50">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{a.locationName}</div>
                          <div className="text-xs text-muted-foreground">{when(a.at, d.today)} · {a.actor || '?'} · {a.lines.length} lines</div>
                        </div>
                        {missing ? <Pill tone="bad">{missing} missing</Pill> : <Pill tone="ok">All there</Pill>}
                        <ChevronRight className="size-4 text-muted-foreground" />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </Panel>
          ) : <Empty icon={<ClipboardCheck />} title="No counts yet">Pick a location on the left to start the first one.</Empty>}
        </div>
      </div>
    </>
  )
}

const RESULT: Record<string, { tone: Tone; label: string }> = {
  found: { tone: 'ok', label: 'Found' }, counted: { tone: 'ok', label: 'Counted' }, missing: { tone: 'bad', label: 'Missing' }, skipped: { tone: 'muted', label: 'Skipped' },
}

export function AuditPage() {
  const d = useD()
  const { id = '' } = useParams()
  const a = d.audits.find((x) => x.id === id)
  if (!a) return <Empty title="Count not found"><Link to="/counts" className="underline">All counts</Link></Empty>
  const n = (r: string) => a.lines.filter((x) => x.result === r).length
  return (
    <>
      <PageHeader
        crumbs={[{ to: '/counts', label: 'Counts' }]}
        title={`Count of ${a.locationName}`}
        subtitle={`${dt(a.at)} by ${a.actor || '?'}`}
        actions={<Button variant="outline" asChild><Link to={`/l/${a.location}`}>Open location</Link></Button>}
      />
      {a.notes && <p className="-mt-2 mb-5 text-sm whitespace-pre-line text-muted-foreground">{a.notes}</p>}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Found" tone="ok" value={n('found')} />
        <Stat label="Counted (bulk)" tone="ok" value={n('counted')} />
        <Stat label="Missing" tone={n('missing') ? 'bad' : 'muted'} value={n('missing')} />
        <Stat label="Lines" value={a.lines.length} />
      </div>
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2.5 font-medium">Item</th><th className="px-3 py-2.5 font-medium">Result</th><th className="px-3 py-2.5 text-right font-medium">Expected</th><th className="px-3 py-2.5 text-right font-medium">Found</th><th className="px-3 py-2.5 font-medium">Condition</th><th className="px-4 py-2.5 font-medium">Note</th></tr>
          </thead>
          <tbody className="divide-y">
            {a.lines.map((x) => {
              const r = RESULT[x.result] || { tone: 'muted' as Tone, label: x.result }
              const off = x.expected != null && x.found != null && x.found !== x.expected
              return (
                <tr key={x.item} className={x.result === 'missing' ? 'bg-red-50/50 dark:bg-red-500/5' : ''}>
                  <td className="px-4 py-2.5"><Link to={`/i/${x.item}`} className="hover:underline"><span className="mr-2 font-mono text-xs text-muted-foreground">{x.item}</span>{x.name}</Link></td>
                  <td className="px-3 py-2.5"><Pill tone={r.tone}>{r.label}</Pill></td>
                  <td className="px-3 py-2.5 text-right tabular text-muted-foreground">{x.expected ?? ''}</td>
                  <td className={off ? 'px-3 py-2.5 text-right font-semibold text-amber-600 tabular' : 'px-3 py-2.5 text-right tabular'}>{x.found ?? ''}</td>
                  <td className="px-3 py-2.5">{x.condition}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{x.note}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
