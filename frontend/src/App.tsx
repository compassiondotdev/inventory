import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Boxes, Loader2 } from 'lucide-react'
import { createContext, useContext, useState, useSyncExternalStore, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { Navigate, Route, Routes, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Shell } from '@/components/shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api, cognito, session, USES_COGNITO } from '@/lib/api'
import type { Step } from '@/lib/cognito'
import { useData, type Data } from '@/lib/data'
import Dashboard from '@/pages/dashboard'
import Items from '@/pages/items'
import ItemPage from '@/pages/item'
import ItemForm from '@/pages/item-form'
import Locations from '@/pages/locations'
import LocationPage from '@/pages/location'
import LocationForm from '@/pages/location-form'
import CountPage from '@/pages/count'
import { AuditPage, Audits } from '@/pages/counts'
import Loans from '@/pages/loans'
import Labels from '@/pages/labels'
import Activity from '@/pages/activity'
import Backups from '@/pages/backups'
import PhotoPage from '@/pages/photo'

const DataCtx = createContext<Data | null>(null)
// useD gives a page the loaded inventory (pages only render once it is there).
export const useD = () => useContext(DataCtx)!

export default function App() {
  const state = useSyncExternalStore((f) => session.subscribe(f), () => session.state)
  if (state === 'checking') return <div className="flex min-h-svh items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
  if (state === 'out') return <Login />
  return (
    <Shell>
      <Gate>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/items" element={<Items />} />
          <Route path="/new" element={<ItemForm />} />
          <Route path="/i/:code" element={<ItemPage />} />
          <Route path="/i/:code/edit" element={<ItemForm />} />
          <Route path="/locations" element={<Locations />} />
          <Route path="/locations/new" element={<LocationForm />} />
          <Route path="/l/:code" element={<LocationPage />} />
          <Route path="/l/:code/edit" element={<LocationForm />} />
          <Route path="/l/:code/count" element={<CountPage />} />
          <Route path="/counts" element={<Audits />} />
          <Route path="/counts/:id" element={<AuditPage />} />
          <Route path="/loans" element={<Loans />} />
          <Route path="/labels" element={<Labels />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/backups" element={<Backups />} />
          <Route path="/photo" element={<PhotoPage />} />
          <Route path="/scan" element={<Scan />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Gate>
    </Shell>
  )
}

function Gate({ children }: { children: ReactNode }) {
  const { data, error, refetch, isFetching } = useData()
  if (data) return <DataCtx.Provider value={data}>{children}</DataCtx.Provider>
  if (error) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl bg-card p-6 text-center ring-1 ring-foreground/10">
        <AlertTriangle className="mx-auto mb-3 size-8 text-amber-500" />
        <div className="font-medium">Could not load the inventory</div>
        <p className="mt-1 text-sm text-muted-foreground">{(error as Error).message}</p>
        <Button className="mt-4" onClick={() => refetch()} disabled={isFetching}>
          {isFetching && <Loader2 className="animate-spin" />} Try again
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-64" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
      </div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  )
}

// /scan?code=A-001 jumps to the item or location with that code.
function resolve(d: Data, raw: string) {
  const c = raw.trim().toUpperCase()
  return d.itemBy[c] ? `/i/${c}` : d.locBy[c] ? `/l/${c}` : `/items?q=${encodeURIComponent(raw)}`
}
function Scan() {
  const d = useD()
  const [q] = useSearchParams()
  return <Navigate to={resolve(d, q.get('code') || '')} replace />
}

function Login() {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-[oklch(0.2_0.02_255)] p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-white/10"><Boxes className="size-5" /></div>
          <span className="font-semibold">Inventory</span>
        </div>
        <div className="mt-auto max-w-md">
          <div className="mb-4 text-xs font-medium tracking-[0.2em] text-emerald-300 uppercase">Media & sound team</div>
          <h1 className="text-5xl leading-[1.05] font-semibold tracking-tight">Every mic, cable and case, accounted for.</h1>
          <p className="mt-5 text-white/60">Count rooms, lend gear out, print labels, and keep a nightly Excel copy of everything.</p>
        </div>
        <div aria-hidden className="pointer-events-none absolute -right-32 -bottom-32 size-[28rem] rounded-full bg-emerald-400/10 blur-3xl" />
      </div>
      <div className="flex items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Boxes className="size-5" /></div>
            <span className="font-semibold">Inventory</span>
          </div>
          {USES_COGNITO ? <AccountLogin /> : <DevLogin />}
        </div>
      </div>
    </div>
  )
}

// Signs in, runs `work`, shows its error; `busy` while it runs.
function useSubmit() {
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await work()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

function Field({ id, label, hint, ...p }: { id: string; label: string; hint?: ReactNode } & ComponentProps<typeof Input>) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={id} className="h-10" required {...p} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <Button type="submit" size="lg" className="h-10 w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {children}</Button>
}

const PASSWORD_RULES = 'At least 12 characters, with upper- and lowercase letters and a number.'

// Team accounts in Cognito: invited by an admin (scripts/invite.sh), no self sign-up.
function AccountLogin() {
  const qc = useQueryClient()
  const { busy, run } = useSubmit()
  const [mode, setMode] = useState<'signin' | 'new-password' | 'forgot' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')

  const finish = async (step: Step) => {
    if (step === 'new-password') { setPassword(''); setMode('new-password'); return }
    if (step === 'reset-password') { await (await cognito()).sendResetCode(email); setPassword(''); setMode('reset'); return }
    const u = await (await cognito()).current()
    if (!u) throw new Error('Signing in did not work. Try again.')
    toast.dismiss()
    qc.clear()
    session.setUser(u)
  }

  if (mode === 'new-password') {
    return (
      <form onSubmit={run(async () => finish(await (await cognito()).setNewPassword(password)))}>
        <h2 className="text-2xl font-semibold tracking-tight">Choose your password</h2>
        <p className="mt-1 text-sm text-muted-foreground">Welcome! Replace the temporary password from your invitation.</p>
        <div className="mt-8 space-y-5">
          <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
          <Field id="new-password" label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={12} hint={PASSWORD_RULES} autoFocus />
          <Submit busy={busy}>Save and sign in</Submit>
        </div>
      </form>
    )
  }

  if (mode === 'forgot') {
    return (
      <form onSubmit={run(async () => { await (await cognito()).sendResetCode(email); setMode('reset') })}>
        <h2 className="text-2xl font-semibold tracking-tight">Reset your password</h2>
        <p className="mt-1 text-sm text-muted-foreground">We will email you a code.</p>
        <div className="mt-8 space-y-5">
          <Field id="email" label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus />
          <Submit busy={busy}>Send code</Submit>
          <Button type="button" variant="link" className="w-full" onClick={() => setMode('signin')}>Back to sign in</Button>
        </div>
      </form>
    )
  }

  if (mode === 'reset') {
    return (
      <form onSubmit={run(async () => {
        const c = await cognito()
        await c.resetWithCode(email, code, password)
        await finish(await c.login(email, password))
      })}>
        <h2 className="text-2xl font-semibold tracking-tight">Check your email</h2>
        <p className="mt-1 text-sm text-muted-foreground">If <span className="font-medium text-foreground">{email}</span> has an account, a code is on its way.</p>
        <div className="mt-8 space-y-5">
          <Field id="code" label="Code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" autoFocus />
          <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
          <Field id="new-password" label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={12} hint={PASSWORD_RULES} />
          <Submit busy={busy}>Save and sign in</Submit>
          <Button type="button" variant="link" className="w-full" onClick={() => setMode('signin')}>Back to sign in</Button>
        </div>
      </form>
    )
  }

  return (
    <form onSubmit={run(async () => finish(await (await cognito()).login(email, password)))}>
      <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
      <p className="mt-1 text-sm text-muted-foreground">With the account from your invitation email.</p>
      <div className="mt-8 space-y-5">
        <Field id="email" label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
        <Field id="password" label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <Submit busy={busy}>Sign in</Submit>
        <Button type="button" variant="link" className="w-full" onClick={() => { setPassword(''); setMode('forgot') }}>Forgot your password?</Button>
      </div>
    </form>
  )
}

// Local dev server: one shared password ("dev"), and you type your own name.
function DevLogin() {
  const qc = useQueryClient()
  const { busy, run } = useSubmit()
  const [actor, setActor] = useState(session.actor)
  const [password, setPassword] = useState('')
  return (
    <form onSubmit={run(async () => {
      const r = await api<{ token: string }>('POST', '/api/login', { password })
      toast.dismiss()
      session.setActor(actor)
      qc.clear()
      session.setToken(r.token)
    })}>
      <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
      <p className="mt-1 text-sm text-muted-foreground">Use the team password.</p>
      <div className="mt-8 space-y-5">
        <Field id="actor" label="Your name" value={actor} onChange={(e) => setActor(e.target.value)} autoComplete="name" hint="Shown next to every change you make." />
        <Field id="password" label="Team password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <Submit busy={busy}>Sign in</Submit>
      </div>
    </form>
  )
}
