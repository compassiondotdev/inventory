import {
  ArrowLeftRight, ClipboardCheck, DatabaseBackup, History, LayoutDashboard, LogOut, MapPin, Menu, Monitor, Moon,
  Package, Plus, QrCode, Search, Sun, UserRound,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { cognito, session, USES_COGNITO } from '@/lib/api'
import { toast } from 'sonner'
import logoIcon from '@/assets/logo-icon-color.png'
import logoIconWhite from '@/assets/logo-icon-white.png'
import { useData } from '@/lib/data'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command'
import { Thumb } from './bits'

type NavItem = { to: string; label: string; icon: typeof Package; match?: RegExp; badge?: string }
const NAV: { group: string; items: NavItem[] }[] = [
  { group: '', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, match: /^\/$/ }] },
  {
    group: 'Inventory',
    items: [
      { to: '/items', label: 'Items', icon: Package, match: /^\/(items|i\/|new)/ },
      { to: '/locations', label: 'Locations', icon: MapPin, match: /^\/(locations|l\/[^/]+(\/edit)?$)/ },
    ],
  },
  {
    group: 'Work',
    items: [
      { to: '/counts', label: 'Counts', icon: ClipboardCheck, match: /^\/(counts|l\/[^/]+\/count)/ },
      { to: '/loans', label: 'Loans', icon: ArrowLeftRight },
      { to: '/labels', label: 'Labels', icon: QrCode, badge: 'Experimental' },
    ],
  },
  {
    group: 'Records',
    items: [
      { to: '/activity', label: 'Activity', icon: History },
      { to: '/backups', label: 'Backups', icon: DatabaseBackup },
    ],
  },
]
const ALL = NAV.flatMap((g) => g.items)

function useActive() {
  const { pathname } = useLocation()
  return (n: NavItem) => (n.match ? n.match.test(pathname) : pathname.startsWith(n.to))
}

export function useActor() {
  return useSyncExternalStore((f) => session.subscribe(f), () => session.actor)
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      <img src={logoIcon} alt="Compassion Global Ministries" className="h-8 w-auto dark:hidden" />
      <img src={logoIconWhite} alt="Compassion Global Ministries" className="hidden h-8 w-auto dark:block" />
      <div className="leading-tight">
        <div className="font-heading text-[17px] font-semibold">Inventory</div>
        <div className="text-[11px] text-muted-foreground">Media & sound</div>
      </div>
    </div>
  )
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const isActive = useActive()
  return (
    <nav className="flex flex-col gap-5">
      {NAV.map((g) => (
        <div key={g.group} className="flex flex-col gap-0.5">
          {g.group && <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{g.group}</div>}
          {g.items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              onClick={onNavigate}
              className={cn(
                'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                isActive(n) && 'bg-accent font-medium text-foreground',
              )}
            >
              <n.icon className="size-4" />
              {n.label}
              {n.badge && <span className="ml-auto rounded-full bg-gold/15 px-1.5 py-px text-[10px] font-medium text-gold-deep dark:text-gold">{n.badge}</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const next = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light'
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor
  return (
    <Button variant="ghost" size="icon-sm" onClick={() => setTheme(next)} title={`Theme: ${theme} (switch to ${next})`} aria-label="Switch theme">
      <Icon />
    </Button>
  )
}

function Who({ compact }: { compact?: boolean }) {
  const actor = useActor()
  const email = useSyncExternalStore((f) => session.subscribe(f), () => session.email)
  const [v, setV] = useState(actor)
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  useEffect(() => { setV(actor) }, [actor])
  const save = async () => {
    if (!USES_COGNITO) { session.setActor(v); return }
    setBusy(true)
    try {
      session.setUser(await (await cognito()).setName(v))
      toast.success('Name saved.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className={cn('flex min-w-0 items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-accent', compact ? '' : 'flex-1')}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-semibold text-brand">
            {actor ? actor.split(/[\s@.]+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase() : <UserRound className="size-4" />}
          </span>
          {!compact && (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-medium">{actor || 'Add your name'}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{email || 'Shown in the history'}</span>
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          {email && <div className="truncate text-xs text-muted-foreground">Signed in as <span className="font-medium text-foreground">{email}</span></div>}
          <label className="text-sm font-medium" htmlFor="actor">Your name</label>
          <div className="flex gap-2">
            <Input id="actor" value={v} onChange={(e) => setV(e.target.value)} placeholder="your name" autoComplete="name" />
            <Button type="submit" disabled={busy || !v.trim() || v.trim() === actor}>Save</Button>
          </div>
          <p className="text-xs text-muted-foreground">Every change you make is recorded under this name.</p>
          <Button type="button" variant="outline" onClick={() => { void session.signOut(); qc.clear() }}>
            <LogOut /> Sign out
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

// ------------------------------------------------------------------ search palette (⌘K)

export function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: d } = useData()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const go = (to: string) => { onOpenChange(false); setQ(''); nav(to) }
  const text = q.trim().toLowerCase()
  const items = !d ? [] : (text
    ? d.items.filter((i) => [i.code, i.name, i.brand, i.model, i.serial, i.category, i.legacyId].some((v) => (v || '').toLowerCase().includes(text)))
    : d.items.filter((i) => i.status !== 'retired').sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  ).slice(0, text ? 30 : 6)
  const locs = !d ? [] : d.tree.filter((t) => !text || t.code.toLowerCase().includes(text) || t.path.toLowerCase().includes(text)).slice(0, text ? 10 : 4)
  const pages = ALL.filter((n) => !text || n.label.toLowerCase().includes(text))
  return (
    <CommandDialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setQ('') }} title="Search" description="Find an item, location or page">
      <Command shouldFilter={false}>
      <CommandInput value={q} onValueChange={setQ} placeholder="Code, name, brand, serial…" />
      <CommandList className="max-h-[min(70vh,28rem)]">
        <CommandEmpty>
          Nothing found.{' '}
          {q && <button className="underline" onClick={() => go(`/items?q=${encodeURIComponent(q)}`)}>Search all items</button>}
        </CommandEmpty>
        {items.length > 0 && (
          <CommandGroup heading={text ? 'Items' : 'Recently changed'}>
            {items.map((i) => (
              <CommandItem key={i.code} value={`item ${i.code}`} onSelect={() => go(`/i/${i.code}`)} className="gap-3">
                <Thumb photo={i.photos[0]} className="size-8 rounded-md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{i.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{[i.brand, i.model].filter(Boolean).join(' ') || i.path}</div>
                </div>
                <span className="font-mono text-xs text-muted-foreground">{i.code}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {locs.length > 0 && (
          <CommandGroup heading="Locations">
            {locs.map((t) => (
              <CommandItem key={t.code} value={`loc ${t.code}`} onSelect={() => go(`/l/${t.code}`)}>
                <MapPin />
                <span className="truncate">{t.path}</span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">{t.code}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandSeparator />
        <CommandGroup heading="Go to">
          {!text && (
            <CommandItem value="new item" onSelect={() => go('/new')}>
              <Plus /> Add an item
            </CommandItem>
          )}
          {pages.map((n) => (
            <CommandItem key={n.to} value={`page ${n.label}`} onSelect={() => go(n.to)}>
              <n.icon /> {n.label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
      </Command>
    </CommandDialog>
  )
}

// ------------------------------------------------------------------ layout

export function Shell({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState(false)
  const [more, setMore] = useState(false)
  const isActive = useActive()
  const { pathname } = useLocation()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]'))) {
        e.preventDefault()
        setSearch(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname]) // (block body: newer browsers return a Promise from scrollTo)

  const tabs: NavItem[] = [ALL[0], ALL[1], ALL[2]] // Dashboard, Items, Locations; the rest sits under "More"
  const moreActive = !tabs.some(isActive)

  return (
    <div className="min-h-svh bg-canvas">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-sidebar px-3 py-4 lg:flex noprint">
        <Brand />
        <button
          onClick={() => setSearch(true)}
          className="mt-5 mb-5 flex h-9 items-center gap-2 rounded-lg border bg-background px-2.5 text-sm text-muted-foreground shadow-xs hover:text-foreground"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search</span>
          <kbd className="rounded border bg-muted px-1.5 font-mono text-[10px]">⌘K</kbd>
        </button>
        <NavLinks />
        <div className="mt-auto flex items-center gap-1 border-t pt-3">
          <Who />
          <ThemeToggle />
        </div>
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur lg:hidden noprint">
        <Brand />
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => setSearch(true)} aria-label="Search"><Search /></Button>
          <ThemeToggle />
          <Who compact />
        </div>
      </header>

      <main className="min-w-0 overflow-x-clip px-4 pt-5 pb-28 sm:px-6 lg:ml-60 lg:px-10 lg:pt-8 lg:pb-12">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>

      {/* mobile bottom tabs */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden noprint">
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
          {tabs.slice(0, 2).map((n) => <Tab key={n.to} n={n} active={isActive(n)} />)}
          <div className="flex justify-center">
            <button
              onClick={() => setSearch(true)}
              aria-label="Search"
              className="-mt-6 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background active:scale-95"
            >
              <Search className="size-5" />
            </button>
          </div>
          <Tab n={tabs[2]} active={isActive(tabs[2])} />
          <button onClick={() => setMore(true)} className={cn('flex flex-col items-center gap-1 text-[11px]', moreActive ? 'text-foreground' : 'text-muted-foreground')}>
            <Menu className="size-5" />
            More
          </button>
        </div>
      </nav>

      <Sheet open={more} onOpenChange={setMore}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader><SheetTitle>Menu</SheetTitle></SheetHeader>
          <div className="px-4"><NavLinks onNavigate={() => setMore(false)} /></div>
        </SheetContent>
      </Sheet>

      <SearchPalette open={search} onOpenChange={setSearch} />
    </div>
  )
}

function Tab({ n, active }: { n: NavItem; active: boolean }) {
  return (
    <NavLink to={n.to} className={cn('flex flex-col items-center gap-1 text-[11px]', active ? 'font-medium text-foreground' : 'text-muted-foreground')}>
      <n.icon className="size-5" />
      {n.label}
    </NavLink>
  )
}
