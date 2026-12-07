import { useQuery } from '@tanstack/react-query'
import { Copy, Download, FileSpreadsheet, Loader2, ShieldCheck, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader, Panel } from '@/components/bits'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { APP_BASE, api, putFile, type BackupFile } from '@/lib/api'
import { useAction } from '@/lib/data'
import { dt, size } from '@/lib/format'

type Restore = { created: number; updated: number; newLocations?: string[]; problems?: string[] }

export default function Backups() {
  const b = useQuery({ queryKey: ['backups'], queryFn: () => api<{ files: BackupFile[] | null; lastBackup: string; bucket: string }>('GET', '/api/backups') })
  const now = useAction(() => api<{ day: string }>('POST', '/api/backups'), { success: (r) => `Backup written for ${r.day}.` })
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<Restore | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const restore = useAction(async (f: File) => {
    const slot = await api<{ key: string; putUrl: string }>('POST', '/api/import')
    await putFile(slot.putUrl, f, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    return api<Restore>('POST', '/api/restore', { key: slot.key })
  }, { success: 'Workbook loaded.', onDone: (r) => setResult(r) })

  const open = async (what: string, call: () => Promise<{ url: string }>) => {
    setBusy(what)
    try { location.href = (await call()).url } catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }

  const groups: Record<string, BackupFile[]> = {}
  for (const f of b.data?.files || []) {
    const parts = f.key.split('/')
    const g = parts.length > 2 ? parts.slice(1, -1).join('/') : 'latest'
    ;(groups[g] ||= []).push(f)
  }
  const order = Object.keys(groups).sort((x, y) => (x === 'latest' ? -1 : y === 'latest' ? 1 : y.localeCompare(x)))
  const sync = `aws s3 sync s3://${b.data?.bucket || '<bucket>'} inventory-backup --exclude "imports/*" --exclude "exports/*"`

  return (
    <>
      <PageHeader
        title="Backups"
        subtitle={<>A backup is made automatically every night. Last backup: {b.data?.lastBackup ? dt(b.data.lastBackup) : 'none yet'}.</>}
        actions={
          <>
            <Button variant="outline" disabled={busy === 'export'} onClick={() => open('export', () => api('POST', '/api/export', { appUrl: APP_BASE }))}>
              {busy === 'export' ? <Loader2 className="animate-spin" /> : <Download />} Download Excel now
            </Button>
            <Button disabled={now.isPending} onClick={() => now.mutate()}>{now.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Back up now</Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Panel className="lg:col-span-3" title="Backup files" bodyClass="p-0">
          {b.isLoading ? <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div> : !order.length ? (
            <div className="p-8 text-center text-sm text-muted-foreground">No backups yet.</div>
          ) : (
            <div className="divide-y">
              {order.map((g) => (
                <div key={g} className="px-4 py-3">
                  <div className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {g === 'latest' ? 'Newest workbook' : g.replace('daily/', 'Day ').replace('monthly/', 'Month ')}
                  </div>
                  <ul className="space-y-1">
                    {groups[g].map((f) => (
                      <li key={f.key}>
                        <button className="group flex w-full items-center gap-2.5 rounded-md py-1 text-left text-sm" disabled={busy === f.key}
                          onClick={() => open(f.key, () => api('POST', '/api/download', { key: f.key }))}>
                          {busy === f.key ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4 text-emerald-600" />}
                          <span className="group-hover:underline">{f.key.split('/').pop()}</span>
                          <span className="ml-auto text-xs text-muted-foreground">{size(f.size)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <div className="space-y-5 lg:col-span-2">
          <Panel title="If the app is down">
            <div className="space-y-3 text-sm">
              <p>Everything is also in Excel. Each workbook lists every item, location, loan, count and change; the photo columns link to the photo files.</p>
              <p className="text-muted-foreground">For an offline copy with working photo links, copy the whole bucket to a folder (needs the AWS CLI):</p>
              <div className="relative rounded-lg bg-muted p-3 pr-10 font-mono text-xs break-all">
                {sync}
                <Button size="icon-xs" variant="ghost" className="absolute top-2 right-2" aria-label="Copy command"
                  onClick={() => { navigator.clipboard?.writeText(sync); toast.success('Command copied.') }}><Copy /></Button>
              </div>
              <p className="text-muted-foreground">Then open <code className="rounded bg-muted px-1 text-xs">inventory-backup/backups/inventory-latest.xlsx</code>.</p>
              <p className="text-xs text-muted-foreground">Daily backups are kept for 31 days, the first backup of every month for good. Deleted photos can be recovered for 90 days.</p>
            </div>
          </Panel>
          <Panel title="Load edits from Excel">
            <p className="text-sm text-muted-foreground">
              Worked in a workbook while the app was down? Load it here. Rows are matched on Code; rows without a Code become new items;
              unknown locations are created. Photos, loans and counts are not changed. Every change shows up in Activity.
            </p>
            <Alert className="mt-3 border-amber-500/30 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTitle>The workbook wins</AlertTitle>
              <AlertDescription className="text-amber-900/80 dark:text-amber-200/80">Loading an older workbook rolls back newer changes made in the app.</AlertDescription>
            </Alert>
            <input ref={file} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setResult(null); restore.mutate(f) } e.target.value = '' }} />
            <Button className="mt-4 w-full" variant="outline" disabled={restore.isPending} onClick={() => file.current?.click()}>
              {restore.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Choose workbook…
            </Button>
            {result && (
              <div className="mt-3 space-y-2 text-sm">
                <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
                  {result.created} new item(s), {result.updated} updated{result.newLocations?.length ? `; new locations: ${result.newLocations.join(', ')}` : ''}.
                </div>
                {(result.problems || []).map((p) => <div key={p} className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">Skipped {p}</div>)}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
