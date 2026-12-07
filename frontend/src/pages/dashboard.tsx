import { ArrowRight, ChevronRight, ClipboardCheck, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { useD } from '@/App'
import { Bar, DotLabel, Panel, PageHeader, Stat, StatusBadge, Thumb, type Tone } from '@/components/bits'
import { Timeline } from '@/components/timeline'
import { Button } from '@/components/ui/button'
import { useActor } from '@/components/shell'
import { isActive, isOverdue } from '@/lib/data'
import { greeting, plural, when } from '@/lib/format'

export function Ring({ pct, size = 112, stroke = 10, className }: { pct: number; size?: number; stroke?: number; className?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <svg width={size} height={size} className={className} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={stroke} />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--brand)" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        className="transition-[stroke-dashoffset] duration-700"
      />
    </svg>
  )
}

export default function Dashboard() {
  const d = useD()
  const actor = useActor()
  const act = d.items.filter(isActive)
  const by = (f: (i: (typeof act)[number]) => boolean) => act.filter(f).length
  const total = act.length
  const never = by((i) => i.check === 'never')
  const stale = by((i) => i.check === 'stale')
  const counted = total - never - stale
  const progress = total ? Math.round((100 * counted) / total) : 0
  const st = (s: string) => d.items.filter((i) => i.status === s).length
  const open = d.loans.filter((l) => !l.returned)
  const overdue = open.filter((l) => isOverdue(l, d.today))
  const value = act.reduce((a, i) => a + (i.estValue ?? i.purchasePrice ?? 0) * (i.quantity ?? 1), 0)

  const attention = d.items
    .filter((i) => ['missing', 'needs_repair', 'in_repair', 'to_discard'].includes(i.status))
    .sort((a, b) => ['missing', 'needs_repair', 'to_discard', 'in_repair'].indexOf(a.status) - ['missing', 'needs_repair', 'to_discard', 'in_repair'].indexOf(b.status))

  const locRows = d.tree.filter((t) => t.depth <= 1).map((t) => {
    const sub = d.subtree(t.code)
    const its = act.filter((i) => sub.has(i.location))
    const ok = its.filter((i) => i.check === 'ok').length
    const last = d.audits.filter((a) => sub.has(a.location)).map((a) => a.at).sort().pop()
    return { t, n: its.length, ok, pct: its.length ? Math.round((100 * ok) / its.length) : 0, last }
  })

  return (
    <>
      <PageHeader
        title={greeting(actor)}
        subtitle={
          <>
            {plural(total, 'item')} in use ·{' '}
            {d.lastBackup ? <Link to="/backups" className="underline-offset-2 hover:underline">last backup {when(d.lastBackup, d.today)}</Link>
              : <Link to="/backups" className="font-medium text-red-600">no backup yet</Link>}
          </>
        }
        actions={
          <>
            <Button variant="outline" asChild><Link to="/counts"><ClipboardCheck /> Start a count</Link></Button>
            <Button asChild><Link to="/new"><Plus /> Add item</Link></Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* count progress: the one number the team works towards */}
        <div className="relative overflow-hidden rounded-xl bg-[oklch(0.22_0.025_255)] p-5 text-white shadow-sm lg:col-span-5 dark:bg-[oklch(0.24_0.02_255)] dark:ring-1 dark:ring-white/10">
          <div className="flex items-center gap-2 text-xs font-medium text-white/70">
            <span className="size-1.5 rounded-full bg-emerald-400" /> Count progress
          </div>
          <div className="mt-3 flex items-center gap-5">
            <div className="relative shrink-0">
              <Ring pct={progress} size={104} stroke={9} className="text-white" />
              <div className="absolute inset-0 flex items-center justify-center text-2xl font-semibold tabular">{progress}%</div>
            </div>
            <div className="min-w-0">
              <div className="text-lg leading-snug font-semibold">{counted} of {total} items counted in the last {Math.round(d.staleDays / 30)} months</div>
              <div className="mt-1 text-sm text-white/60">{never} never counted · {stale} out of date</div>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between gap-3 rounded-lg bg-white/[0.07] px-3 py-2.5">
            <div className="text-sm text-white/80">{never + stale ? `${never + stale} items still to check` : 'Everything is up to date'}</div>
            <Button size="sm" className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400" asChild>
              <Link to="/items?checked=stale">See them <ArrowRight /></Link>
            </Button>
          </div>
          <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-emerald-400/10 blur-3xl" />
        </div>

        <div className="grid grid-cols-2 gap-4 lg:col-span-7">
          <Stat label="Assets" value={by((i) => i.tier === 'asset')} to="/items?tier=asset" hint={`${by((i) => i.tier === 'bulk')} bulk lines · ${by((i) => i.tier === 'consumable')} consumables`} />
          <Stat label="In service" tone="ok" value={by((i) => i.status === 'ok')} to="/items?status=ok" hint={`of ${total} in use`} />
          <Stat label="Needs attention" tone={attention.length ? 'warn' : 'muted'} value={attention.length}
            hint={[st('missing') && `${st('missing')} missing`, st('needs_repair') && `${st('needs_repair')} need repair`, st('in_repair') && `${st('in_repair')} in repair`, st('to_discard') && `${st('to_discard')} to discard`].filter(Boolean).join(' · ') || 'Nothing broken or missing'} />
          <Stat label="On loan" tone={overdue.length ? 'bad' : open.length ? 'info' : 'muted'} value={open.length} to="/loans"
            hint={overdue.length ? <span className="font-medium text-red-600 dark:text-red-400">{overdue.length} overdue</span> : 'None overdue'} />
        </div>

        <Panel
          className="lg:col-span-7"
          title="Needs attention"
          action={<Link to="/items?status=all&sort=updated" className="text-xs text-muted-foreground hover:text-foreground">All items</Link>}
          bodyClass="p-0"
        >
          {attention.length === 0 && overdue.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">Nothing missing, broken or overdue.</div>
          ) : (
            <ul className="divide-y">
              {overdue.map((l) => (
                <li key={l.id}>
                  <Link to={`/i/${l.item}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50">
                    <Thumb photo={d.itemBy[l.item]?.photos[0]} className="size-9" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{l.itemName || l.item}</div>
                      <div className="truncate text-xs text-muted-foreground">{l.qty} with {l.borrower} · due {l.due}</div>
                    </div>
                    <DotLabel tone="bad">Overdue loan</DotLabel>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
              {attention.slice(0, 8).map((i) => (
                <li key={i.code}>
                  <Link to={`/i/${i.code}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50">
                    <Thumb photo={i.photos[0]} className="size-9" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{i.name}</div>
                      <div className="truncate text-xs text-muted-foreground"><span className="font-mono">{i.code}</span> · {i.path}</div>
                    </div>
                    <StatusBadge d={d} status={i.status} />
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
              {attention.length > 8 && (
                <li className="px-4 py-2.5 text-sm"><Link to="/items?status=all&sort=updated" className="text-muted-foreground hover:text-foreground">{attention.length - 8} more…</Link></li>
              )}
            </ul>
          )}
        </Panel>

        <Panel className="lg:col-span-5" title="Counted, by location" bodyClass="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-4 py-2 font-medium">Location</th>
                <th className="px-2 py-2 text-right font-medium">Items</th>
                <th className="w-[38%] px-4 py-2 font-medium">Counted</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {locRows.map(({ t, n, ok, pct, last }) => (
                <tr key={t.code} className="hover:bg-accent/40">
                  <td className="px-4 py-2.5" style={{ paddingLeft: `${1 + t.depth * 1}rem` }}>
                    <Link to={`/l/${t.code}`} className={t.depth ? '' : 'font-medium'}>{t.name}</Link>
                    {last && <div className="text-[11px] text-muted-foreground">last count {when(last, d.today)}</div>}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular text-muted-foreground">{n}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <Bar pct={pct} className="flex-1" />
                      <span className="w-9 text-right text-xs tabular text-muted-foreground">{n ? `${pct}%` : '–'}</span>
                    </div>
                    <span className="sr-only">{ok} of {n}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <div className="grid grid-cols-2 gap-4 lg:col-span-12 lg:grid-cols-4">
          <Gap to="/items?serial=missing" n={by((i) => i.tier === 'asset' && !i.serial)} label="Assets without serial no." />
          <Gap to="/items?photo=none" n={by((i) => !i.photos.length)} label="Items without a photo" />
          <Gap to="/items?condition=Poor" n={by((i) => i.condition === 'Poor' || i.condition === 'Broken')} label="Poor or broken condition" tone="warn" />
          <Stat label="Recorded value" value={`€ ${Math.round(value).toLocaleString()}`} hint="Only items with a price" />
        </div>

        <Panel className="lg:col-span-12" title="Recent activity" action={<Link to="/activity" className="text-xs text-muted-foreground hover:text-foreground">All activity</Link>}>
          <Timeline events={d.events} today={d.today} />
        </Panel>
      </div>
    </>
  )
}

function Gap({ to, n, label, tone }: { to: string; n: number; label: string; tone?: Tone }) {
  return <Stat to={to} label={label} value={n} tone={n ? tone ?? 'muted' : 'ok'} hint={n ? 'Tap to fill these in' : 'All done'} />
}
