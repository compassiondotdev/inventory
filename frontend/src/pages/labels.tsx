import { useQuery } from '@tanstack/react-query'
import { Printer, QrCode } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useD } from '@/App'
import { Empty, PageHeader } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { APP_BASE, api } from '@/lib/api'
import { filterItems } from '@/lib/data'

type Label = { code: string; title: string; sub: string; href: string }

export default function Labels() {
  const d = useD()
  const [q] = useSearchParams()
  const [footer, setFooter] = useState(localStorage.getItem('labelFooter') || '')

  const labels = useMemo(() => {
    const items = q.has('codes')
      ? (q.get('codes') || '').split(',').filter((c) => c && c !== '-').map((c) => d.itemBy[c]).filter(Boolean)
      : filterItems(d, q)
    const locs = q.get('locations') ? d.tree.filter((t) => !q.get('loc') || d.subtree(q.get('loc')!).has(t.code)) : []
    const out: Label[] = [
      ...items.map((i) => ({ code: i.code, title: i.name, sub: [i.brand, i.model].filter(Boolean).join(' ') || i.path, href: `${APP_BASE}#/i/${i.code}` })),
      ...locs.map((t) => ({ code: t.code, title: t.name, sub: t.path, href: `${APP_BASE}#/l/${t.code}` })),
    ]
    return { out, nItems: items.length, nLocs: locs.length }
  }, [d, q])

  // QR codes are drawn by the API (one request for the whole sheet)
  const qr = useQuery({
    queryKey: ['qr', labels.out.map((l) => l.href)],
    queryFn: () => api<{ svgs: string[] }>('POST', '/api/qr', { texts: labels.out.map((l) => l.href) }),
    enabled: labels.out.length > 0,
    staleTime: Infinity,
  })

  return (
    <>
      <PageHeader
        title={<>Labels <span className="ml-1 rounded-full bg-gold/15 px-2 py-0.5 align-middle font-sans text-xs font-medium text-gold-deep dark:text-gold">Experimental</span></>}
        subtitle={<>{labels.nItems} item label{labels.nItems === 1 ? '' : 's'}{labels.nLocs ? `, ${labels.nLocs} location label${labels.nLocs === 1 ? '' : 's'}` : ''}. Sized for 62×29 mm label rolls; print at 100% scale. Scanning a label opens it in this app. This page is still being tried out: check a test print before printing a whole roll.</>}
        actions={
          <>
            <Input className="w-64 bg-card" value={footer} placeholder="Bottom line, e.g. Property of …"
              onChange={(e) => { setFooter(e.target.value); localStorage.setItem('labelFooter', e.target.value) }} />
            <Button onClick={() => print()} disabled={!labels.out.length || qr.isLoading}><Printer /> Print</Button>
          </>
        }
      />
      <div className="mb-5 rounded-xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-foreground/[0.07] noprint">
        Pick items on the <Link to="/items" className="text-foreground underline-offset-2 hover:underline">Items</Link> page (select rows, then Labels),
        or filter there and choose “Labels for these”. <Link to="/labels?codes=-&locations=1" className="text-foreground underline-offset-2 hover:underline">All location labels</Link>
      </div>
      {!labels.out.length ? <Empty icon={<QrCode />} title="No labels selected" /> : (
        <div className="labels">
          {labels.out.map((l, n) => (
            <div key={l.code} className="label">
              <div className="qr" dangerouslySetInnerHTML={{ __html: qr.data?.svgs[n] || '' }} />
              <div className="t">
                <div className="c">{l.code}</div>
                <div>{l.title}</div>
                <div className="s">{l.sub}</div>
                {footer && <div className="org">{footer}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
