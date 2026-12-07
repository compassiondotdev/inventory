// Talks to the Go API (the Lambda function URL, or the dev server).

declare global {
  interface Window { INVENTORY_API?: string }
}

export const API = (window.INVENTORY_API || import.meta.env.VITE_INVENTORY_API || '').replace(/\/$/, '')
// QR labels and Excel links point at this page; routes live after the #.
export const APP_BASE = location.origin + location.pathname

export type Opt = { key: string; label: string }

export type Photo = {
  key: string; thumb?: string; caption?: string; source?: string; added?: string; addedBy?: string
  url?: string; thumbUrl?: string
}

export type Item = {
  code: string; tier: string; name: string; category: string; brand: string; model: string; serial: string
  location: string; quantity: number | null; condition: string; status: string
  purchaseDate: string; purchasePrice: number | null; estValue: number | null; supplier: string; notes: string
  legacyId: string; source: string; lastChecked: string; checkedBy: string; createdAt: string; updatedAt: string
  onLoan: number; photos: Photo[] | null; rev: string
  set: string // code of the set this item belongs to
}

export type Location = {
  code: string; name: string; parent: string; kind: string; description: string; sort: number
  createdAt: string; photos: Photo[] | null
}

export type Loan = {
  id: string; item: string; itemName: string; qty: number; borrower: string; purpose: string
  out: string; due: string; returned: string; notes: string; actor: string; returnedBy: string
}

export type AuditLine = {
  item: string; name: string; tier: string; expected: number | null; found: number | null
  result: string; condition: string; note: string
}

export type Audit = {
  id: string; location: string; locationName: string; at: string; actor: string; notes: string; lines: AuditLine[]
}

export type Event = { id: string; ts: string; actor: string; kind: string; summary: string; item: string; location: string }

export type Bootstrap = {
  items: Item[] | null; locations: Location[] | null; loans: Loan[] | null; audits: Audit[] | null; events: Event[] | null
  lastBackup: string; today: string; staleDays: number
  tiers: Opt[]; statuses: Opt[]; conditions: string[]; categories: string[]
}

export type UploadSlot = { key: string; thumb: string; putUrl: string; thumbPutUrl: string; contentType: string }
export type BackupFile = { key: string; size: number; modified: string }

// ------------------------------------------------------------------ session
// Deployed: Cognito user accounts (config.js names the pool). Local dev server: the "dev" team password.

declare global {
  interface Window { INVENTORY_AUTH?: { userPoolId: string; clientId: string } }
}
const POOL = window.INVENTORY_AUTH?.userPoolId ? window.INVENTORY_AUTH : undefined
export const USES_COGNITO = !!POOL

let cognitoMod: Promise<typeof import('./cognito')> | undefined
/** The Cognito helpers (a separate download, only fetched when the app uses Cognito). */
export const cognito = () => (cognitoMod ??= import('./cognito').then((m) => { m.configure(POOL!); return m }))

type State = 'checking' | 'out' | 'in'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())
export const session = {
  state: (POOL ? 'checking' : localStorage.getItem('token') ? 'in' : 'out') as State,
  token: POOL ? '' : localStorage.getItem('token') || '', // dev password token
  actor: POOL ? '' : localStorage.getItem('actor') || '',
  email: '',
  /** Dev password sign-in. */
  setToken(t: string) {
    this.token = t
    if (t) localStorage.setItem('token', t)
    else localStorage.removeItem('token')
    this.state = t ? 'in' : 'out'
    emit()
  },
  /** Dev: the name typed in; Cognito: the name on the account (set through cognito().setName). */
  setActor(a: string) {
    this.actor = a.trim()
    if (!POOL) localStorage.setItem('actor', this.actor)
    emit()
  },
  /** Cognito sign-in finished (or found at start-up). */
  setUser(u: { name: string; email: string } | null) {
    this.actor = u ? u.name || u.email : ''
    this.email = u?.email || ''
    this.state = u ? 'in' : 'out'
    emit()
  },
  async signOut() {
    if (POOL) {
      await (await cognito()).logout()
      this.setUser(null)
    } else this.setToken('')
  },
  subscribe(f: () => void) {
    listeners.add(f)
    return () => { listeners.delete(f) }
  },
}
if (POOL) cognito().then((m) => m.current()).then((u) => session.setUser(u), () => session.setUser(null))

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const token = POOL ? await (await cognito()).idToken() : session.token
  const r = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      ...(POOL ? {} : { 'X-Actor': encodeURIComponent(session.actor) }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 && path !== '/api/login') {
    void session.signOut()
    throw new ApiError('Please sign in again.', 401)
  }
  if (!r.ok) throw new ApiError(j.error || `${r.status} ${r.statusText}`, r.status)
  return j as T
}

export async function putFile(url: string, blob: Blob, type: string) {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': type }, body: blob })
  if (!r.ok) throw new Error(`Upload failed (${r.status}).`)
}
