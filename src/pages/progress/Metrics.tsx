import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { all } from '@/lib/db'
import { nowMin } from '@/lib/dates'
import { productMetrics, type Metric } from '@/lib/analytics'
import { dismissedDoubles } from '@/lib/finance/store'
import { possibleDoubles } from '@/lib/finance'
import { supabase } from '@/lib/supabase'
import { pct, Short, useFacts, useOutbox, usePeriod } from './facts'

const show = (m: Metric) => m.value === null ? <Short /> : <b>{m.unit === 'percent' ? pct(m.value) : m.unit === 'perWeek' ? `${m.value.toLocaleString('id-ID', { maximumFractionDigits: 1 })} dari 7` : m.value}</b>
/** Halaman sepi: apakah aplikasinya sendiri berguna. */
export function Metrics() {
  const { period, nav, today } = usePeriod(), f = useFacts(period, today), outbox = useOutbox(), x = useLiveQuery(async () => ({ events: await all('int_events'), dismissed: await dismissedDoubles() }))
  if (!f || !x || !outbox) return <>{nav}</>
  const doubles = possibleDoubles(f.txs.filter((t) => f.days.includes(t.date)), x.dismissed).reduce((n, g) => n + g.length - 1, 0)
  const ms = productMetrics({ blocks: f.blocks, learning: f.learnRows, insights: f.insights, entries: f.entries, journals: f.journals, transactions: f.txs, milestones: f.milestones, events: x.events, outbox, syncOn: !!supabase, doubles }, f.days, today, nowMin())
  return <>
    {nav}
    <p className="mb-5 max-w-[60ch]">Angka di sini menilai aplikasinya, bukan kamu. Semuanya dihitung di perangkat ini.</p>
    <dl>{ms.map((m) => <div key={m.id} className="border-b border-line py-3"><div className="flex items-baseline justify-between gap-4"><dt className="font-medium">{m.label}</dt><dd className="shrink-0">{show(m)}</dd></div><dd className="text-[14px] text-ink2">{m.detail}</dd></div>)}</dl>
    <Link to="/progres" className="mt-4 inline-grid min-h-11 place-items-center font-bold underline decoration-2 underline-offset-4">Kembali ke kain</Link>
  </>
}
