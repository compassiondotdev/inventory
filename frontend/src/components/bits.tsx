import { ImageOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'
import type { Photo } from '@/lib/api'
import type { Data, ItemX } from '@/lib/data'
import { day } from '@/lib/format'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'

// ------------------------------------------------------------------ status dots and pills

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'orange'

const DOT: Record<Tone, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  orange: 'bg-orange-500',
  bad: 'bg-red-500',
  info: 'bg-sky-500',
  muted: 'bg-zinc-400',
}
const SOFT: Record<Tone, string> = {
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  warn: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  orange: 'bg-orange-50 text-orange-800 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-400/20',
  bad: 'bg-red-50 text-red-700 ring-red-600/15 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/20',
  info: 'bg-sky-50 text-sky-800 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20',
  muted: 'bg-zinc-100 text-zinc-600 ring-zinc-500/15 dark:bg-zinc-500/15 dark:text-zinc-300 dark:ring-zinc-400/20',
}

export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return <span className={cn('inline-block size-2 shrink-0 rounded-full', DOT[tone], className)} />
}

// Dot + text: used for status in tables (calm, scannable)
export function DotLabel({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm whitespace-nowrap', className)}>
      <Dot tone={tone} />
      {children}
    </span>
  )
}

export function Pill({ tone = 'muted', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', SOFT[tone], className)}>
      {children}
    </span>
  )
}

export const STATUS_TONE: Record<string, Tone> = {
  ok: 'ok', needs_repair: 'warn', in_repair: 'info', missing: 'bad', to_discard: 'orange', retired: 'muted',
}
export const COND_TONE: Record<string, Tone> = { New: 'ok', Good: 'ok', Fair: 'info', Poor: 'warn', Broken: 'bad' }

export function StatusBadge({ d, status, pill }: { d: Data; status: string; pill?: boolean }) {
  const tone = STATUS_TONE[status] ?? 'muted'
  const label = d.statusLabel[status] || status
  return pill ? <Pill tone={tone}><Dot tone={tone} />{label}</Pill> : <DotLabel tone={tone}>{label}</DotLabel>
}

export function ConditionBadge({ condition }: { condition: string }) {
  if (!condition) return <span className="text-muted-foreground">–</span>
  return <Pill tone={COND_TONE[condition] ?? 'muted'}>{condition}</Pill>
}

export function TierBadge({ d, tier }: { d: Data; tier: string }) {
  return (
    <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{d.tierLabel[tier] || tier}</span>
  )
}

export function CountedBadge({ item, short }: { item: ItemX; short?: boolean }) {
  if (item.check === 'never') return <Pill tone="warn">Never counted</Pill>
  const tone: Tone = item.check === 'stale' ? 'warn' : 'ok'
  return <Pill tone={tone}>{short ? day(item.lastChecked) : `Counted ${day(item.lastChecked)}`}</Pill>
}

export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[0.8em] font-medium tracking-tight text-muted-foreground', className)}>{children}</span>
}

export function ItemLink({ code, className }: { code: string; className?: string }) {
  return (
    <Link to={`/i/${encodeURIComponent(code)}`} className={cn('font-mono text-[0.85em] font-medium hover:underline', className)}>
      {code}
    </Link>
  )
}

// ------------------------------------------------------------------ photos

export function Thumb({ photo, className, alt = '' }: { photo?: Photo; className?: string; alt?: string }) {
  const src = photo?.thumbUrl || photo?.url
  return (
    <div className={cn('flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/5', className)}>
      {src ? <img src={src} alt={alt} loading="lazy" className="size-full object-cover" /> : <ImageOff className="size-4 text-muted-foreground/60" />}
    </div>
  )
}

// ------------------------------------------------------------------ page layout

export function Crumbs({ items, className }: { items: { to?: string; label: string }[]; className?: string }) {
  return (
    <nav className={cn('flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground', className)}>
      {items.map((c, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1.5">
          {i > 0 && <span className="text-muted-foreground/50">/</span>}
          {c.to ? <Link to={c.to} className="truncate hover:text-foreground">{c.label}</Link> : <span className="truncate">{c.label}</span>}
        </span>
      ))}
    </nav>
  )
}

export function PageHeader({ title, subtitle, actions, crumbs, children }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { to?: string; label: string }[]; children?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {crumbs && <Crumbs items={crumbs} className="mb-1.5" />}
        <h1 className="text-2xl font-semibold tracking-tight text-balance md:text-[1.7rem]">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted-foreground">{subtitle}</div>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 noprint">{actions}</div>}
    </div>
  )
}

export function Panel({ title, action, children, className, bodyClass }: {
  title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string
}) {
  return (
    <section className={cn('rounded-xl bg-card ring-1 ring-foreground/[0.07] shadow-xs', className)}>
      {title && (
        <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={cn('p-4', bodyClass)}>{children}</div>
    </section>
  )
}

export function Stat({ label, value, tone, to, hint, children }: {
  label: string; value: ReactNode; tone?: Tone; to?: string; hint?: ReactNode; children?: ReactNode
}) {
  const body = (
    <>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {tone && <Dot tone={tone} />}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-2 text-[1.75rem] leading-none font-semibold tracking-tight tabular">{value}</div>
      {hint && <div className="mt-1.5 text-xs text-muted-foreground">{hint}</div>}
      {children}
    </>
  )
  const cls = 'block rounded-xl bg-card p-4 ring-1 ring-foreground/[0.07] shadow-xs transition'
  return to ? <Link to={to} className={cn(cls, 'hover:ring-foreground/20')}>{body}</Link> : <div className={cls}>{body}</div>
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center">
      {icon && <div className="mb-3 text-muted-foreground [&_svg]:size-8">{icon}</div>}
      <div className="font-medium">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Bar({ pct, className, tone = 'brand' }: { pct: number; className?: string; tone?: 'brand' | 'warn' }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div className={cn('h-full rounded-full transition-all', tone === 'brand' ? 'bg-brand' : 'bg-amber-500')} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  const shown = rows.filter(([, v]) => v !== '' && v != null && v !== false)
  return (
    <dl className="divide-y">
      {shown.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

// ------------------------------------------------------------------ pickers (Radix Select can't hold "", so blanks use a placeholder value)

const BLANK = '__blank__'
export type Choice = { value: string; label: string; depth?: number }

export function Pick({ value, onChange, choices, blank, placeholder, className, size, id, name }: {
  value: string; onChange: (v: string) => void; choices: Choice[]; blank?: string; placeholder?: string
  className?: string; size?: 'sm' | 'default'; id?: string; name?: string
}) {
  return (
    <Select value={value === '' ? (blank != null ? BLANK : '') : value} onValueChange={(v) => onChange(v === BLANK ? '' : v)} name={name}>
      <SelectTrigger id={id} size={size} className={cn('w-full', className)}>
        <SelectValue placeholder={placeholder ?? blank} />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-80">
        {blank != null && <SelectItem value={BLANK}>{blank}</SelectItem>}
        {blank != null && choices.length > 0 && <SelectSeparator />}
        {choices.map((c) => (
          <SelectItem key={c.value} value={c.value} style={c.depth ? { paddingLeft: `${0.5 + c.depth * 0.9}rem` } : undefined}>
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export const locationChoices = (d: Data): Choice[] => d.tree.map((t) => ({ value: t.code, label: t.name, depth: t.depth }))
export const optChoices = (list: { key: string; label: string }[] | string[]): Choice[] =>
  list.map((o) => (typeof o === 'string' ? { value: o, label: o } : { value: o.key, label: o.label }))
