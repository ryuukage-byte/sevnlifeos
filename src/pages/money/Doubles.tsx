import { Link } from 'react-router-dom'
import type { Transaction } from '@/lib/types'
import { longDate } from '@/lib/dates'
import { money } from '@/lib/domains'
import { deleteTx, dismissDoubles } from '@/lib/finance/store'
import { Btn, OriginText, Section, useToast } from '@/ui'
import type { MoneyData } from './bits'
import { APP_NAME } from './TxSheet'

/** Daftar yang mungkin tercatat dua kali. Aplikasi hanya bertanya; menggabungkan selalu keputusan pengguna. */
export function Doubles({ m, onOpen }: { m: MoneyData; onOpen: (t: Transaction) => void }) {
  const toast = useToast()
  return <Section title="Mungkin dobel" aside={<Link to="/uang" className="text-[14px] font-bold underline underline-offset-4">Kembali</Link>}>
    {m.doubles.length ? <p className="mb-5 max-w-[60ch]">Tanggal, arah, dan nominalnya sama. Hapus yang salah, atau beri tahu kalau memang terjadi lebih dari sekali.</p> : <p className="text-ink2">Tidak ada catatan yang tampak dobel.</p>}
    <ul>{m.doubles.map((g) => <li key={g.map((t) => t.id).join()} className="mb-7 border-b border-line pb-5">
      <h3 className="mb-1">{money(g[0].amount, g[0].currency)}, {longDate(g[0].date)}</h3>
      <ul>{g.map((t) => <li key={t.id} className="flex items-center justify-between gap-3 py-1"><button className="min-h-11 min-w-0 flex-1 text-left" onClick={() => onOpen(t)}><span className="block truncate font-medium">{t.merchant || t.category}</span><span className="text-[13px] text-ink2">{t.category}, {APP_NAME[t.source_app]}. </span><OriginText o={t.origin} v={t.verification} /></button><Btn tone="text" className="text-hanko" aria-label={`Hapus ${t.merchant || t.category}`} onClick={async () => { const undo = await deleteTx(t); toast(`${t.merchant || t.category} dihapus`, () => void undo()) }}>Hapus</Btn></li>)}</ul>
      <div className="mt-3"><Btn tone="line" onClick={async () => { await dismissDoubles(g.map((t) => t.id)); toast('Dicatat: memang berbeda') }}>Memang berbeda</Btn></div>
    </li>)}</ul>
  </Section>
}
