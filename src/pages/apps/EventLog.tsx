import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { AppId, IntegrationEvent } from '@/lib/types'
import { all } from '@/lib/db'
import { retryEvents } from '@/lib/integrations/engine'
import { ENTITY_LABEL } from '@/lib/integrations/handlers'
import { Btn, Section, useToast } from '@/ui'
import { useBusy } from '../money/bits'
import { APP_NAME } from '../money/TxSheet'

const STATUS: Record<IntegrationEvent['status'], string> = { received: 'baru diterima', applied: 'masuk', skipped: 'dilewati', failed: 'gagal' }
export function EventLog() {
  const toast = useToast(), [busy, run] = useBusy(), [n, setN] = useState(40)
  const rows = useLiveQuery(async () => (await all('int_events')).sort((a, b) => b.updated_at.localeCompare(a.updated_at)))
  if (!rows) return null
  const failed = rows.filter((r) => r.status === 'failed'), rest = rows.filter((r) => r.status !== 'failed')
  const retry = (list: IntegrationEvent[]) => run(async () => { let ok = 0, bad = 0; for (const app of new Set(list.map((r) => r.app))) { const o = await retryEvents(app as AppId, list); ok += o.applied + o.skipped; bad += o.failed } toast(`${ok} berhasil${bad ? `, ${bad} masih gagal` : ''}`) })
  const line = (r: IntegrationEvent) => <div className="min-w-0 flex-1"><span className="block">{APP_NAME[r.app] ?? r.app}, {ENTITY_LABEL[r.entity] ?? r.entity} {STATUS[r.status]}</span><span className="block break-words text-[13px] text-ink2">{new Date(r.updated_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}{r.retry_count ? `, sudah dicoba ulang ${r.retry_count} kali` : ''}{r.error ? `. ${r.error}` : ''}</span></div>
  return <>
    {failed.length > 0 && <Section title={`${failed.length} gagal`} aside={<Btn tone="text" className="-my-2" disabled={busy} onClick={() => void retry(failed)}>Coba semua lagi</Btn>}><ul>{failed.map((r) => <li key={r.id} className="flex items-center gap-4 border-b border-line py-2">{line(r)}<Btn tone="text" disabled={busy} onClick={() => void retry([r])}>Coba lagi</Btn></li>)}</ul></Section>}
    <Section title="Riwayat">{rest.length ? <><ul>{rest.slice(0, n).map((r) => <li key={r.id} className="border-b border-line py-2 last:border-0">{line(r)}</li>)}</ul>{rest.length > n && <div className="mt-4"><Btn tone="line" onClick={() => setN(n + 100)}>Tampilkan lagi</Btn></div>}</> : <p className="text-ink2">Belum ada impor. Mulai dari tab Sumber.</p>}</Section>
  </>
}
