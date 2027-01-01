import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Transaction } from '@/lib/types'
import { add, remove, restore } from '@/lib/db'
import { longDate, monthEnd, monthName, monthOf, range, shortDate, today } from '@/lib/dates'
import { money } from '@/lib/domains'
import { comparePeriods, filterTx, report, spendPerDay, type TxFilter } from '@/lib/finance'
import { setVerification } from '@/lib/finance/store'
import { Btn, Empty, Field, Hanko, OriginText, Section, Select, useToast } from '@/ui'
import { FileBtn, useBusy, useMonth, type MoneyData } from './bits'

export function Ledger({ m, onOpen, onReceipt }: { m: MoneyData; onOpen: (t: Transaction) => void; onReceipt: (id: string) => void }) {
  const toast = useToast(), { month, nav } = useMonth()
  const [f, setF] = useState<TxFilter>({}), [open, setOpen] = useState(false), [shown, setShown] = useState(60), [busy, run] = useBusy()
  const days = range(month + '-01', monthEnd(month)), now = today()
  const mine = m.txs.filter((t) => monthOf(t.date) === month), r = report(mine, days[0], days[days.length - 1])
  const main = r.currencies.find((c) => c.currency === m.cur)?.currency ?? r.currencies[0]?.currency ?? m.cur
  const spend = useMemo(() => spendPerDay(m.txs, range(month + '-01', monthEnd(month)), main), [m.txs, month, main]), top = Math.max(...spend)
  const pending = m.txs.filter((t) => t.verification === 'pending'), unread = m.receipts.filter((x) => x.verification === 'pending')
  const filtered = filterTx(f.verification === 'pending' ? m.txs : mine, f), active = Object.values(f).filter(Boolean).length
  const groups = new Map<string, Transaction[]>(); for (const t of filtered.slice(0, shown)) groups.set(t.date, [...(groups.get(t.date) ?? []), t])
  const set = (p: TxFilter) => { setF((o) => ({ ...o, ...p })); setShown(60) }
  const cats = [...new Set(m.txs.map((t) => t.category))].sort()
  const stamp = async (rows: Transaction[]) => { const undo = await setVerification(rows, 'verified'); toast(rows.length === 1 ? `${rows[0].merchant || rows[0].category} disahkan` : `${rows.length} catatan disahkan`, () => void undo()) }
  const photo = (file: File) => run(async () => {
    const row = await add('receipts', { date: now, merchant: '', total: null, currency: m.cur, raw_text: '', blob: file, storage_path: null, total_only: false, origin: 'user', verification: 'pending' })
    onReceipt(row.id)
  })
  const row = (t: Transaction) => {
    const acc = m.accounts.find((a) => a.id === t.account_id), to = m.accounts.find((a) => a.id === t.to_account_id), n = m.items.filter((i) => i.transaction_id === t.id).length
    const where = t.kind === 'transfer' ? `${acc?.name ?? 'luar'} ke ${to?.name ?? 'luar'}` : acc?.name
    return <li key={t.id} className="flex items-center border-b border-line last:border-0">
      <button onClick={() => onOpen(t)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left">
        <i className="cl cl-sm h-8 w-2 shrink-0" data-domain="finance" data-status={t.verification === 'pending' ? 'planned' : t.kind === 'expense' ? 'done' : t.kind === 'income' ? 'unplanned' : 'moved'} aria-hidden />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.merchant || t.category}</span><span className="block truncate text-[13px] text-ink2">{t.category}{where ? `, ${where}` : ''}{n ? `, ${n} barang` : ''}{t.verification === 'pending' ? '. ' : ''}{t.verification === 'pending' && <OriginText o={t.origin} v={t.verification} />}</span></span>
        <span className={`shrink-0 text-right font-bold ${t.verification === 'pending' ? 'text-ink2' : ''}`}>{t.kind === 'income' ? '+ ' : ''}{money(t.amount, t.currency)}</span>
      </button>
      {t.verification === 'pending' && <Hanko v="pending" onClick={() => void stamp([t])} />}
    </li>
  }
  return <>
    {nav}
    {r.currencies.length ? <div className="mb-3 text-center">{r.currencies.map((c) => <p key={c.currency}>Keluar <b>{money(c.expense, c.currency)}</b>{c.income ? <>, masuk <b>{money(c.income, c.currency)}</b></> : ''}</p>)}</div> : <p className="mb-3 text-center text-ink2">Belum ada uang yang tercatat di {monthName(month)}.</p>}
    {/* Sebulan sebagai satu lembar: tiap lajur sehari, tercelup setinggi uang yang keluar */}
    <div className="bolt relative mb-1 flex h-28 items-end gap-px" role="group" aria-label="Uang keluar per hari">
      {days.map((d, i) => <button key={d} tabIndex={spend[i] ? 0 : -1} aria-pressed={f.day === d} aria-label={`${longDate(d)}, keluar ${money(spend[i], main)}`} title={`${shortDate(d)}: ${money(spend[i], main)}`} onClick={() => set({ day: f.day === d ? '' : d })} className={`relative h-full min-w-0 flex-1 ${d === now ? 'border-b-4 border-ink' : ''} ${f.day && f.day !== d ? 'opacity-35' : ''}`}>
        {spend[i] > 0 && <i className="cl absolute inset-x-0 bottom-0" data-domain="finance" data-status="done" style={{ height: `${Math.max(4, (spend[i] / top) * 100)}%` }} />}</button>)}
    </div>
    <div className="mb-6 flex justify-between text-[13px] text-ink2"><span>1</span><span>{top > 0 ? `Lajur tertinggi ${money(top, main)}` : ''}</span><span>{days.length}</span></div>

    <div className="mb-8 flex flex-wrap items-center gap-3"><FileBtn accept="image/*" onFile={(x) => void photo(x)}>Foto struk</FileBtn>{busy && <span className="text-ink2">Menyimpan foto</span>}</div>

    {(pending.length > 0 || unread.length > 0 || m.doubles.length > 0) && <div className="mb-8 border-l-4 border-ink pl-4">
      <h2 className="mb-1">Perlu jawabanmu</h2>
      {pending.length > 0 && <p className="flex flex-wrap items-center gap-x-4"><span>{pending.length} transaksi menunggu disahkan, belum dihitung.</span>{f.verification === 'pending' ? <Btn tone="text" onClick={() => void stamp(pending.filter((t) => t.origin !== 'estimate'))} disabled={!pending.some((t) => t.origin !== 'estimate')}>Sahkan semua selain perkiraan</Btn> : <Btn tone="text" onClick={() => set({ verification: 'pending', day: '' })}>Periksa</Btn>}</p>}
      {unread.map((x) => <p key={x.id} className="flex flex-wrap items-center gap-x-4"><span>Struk {shortDate(x.date)} belum selesai.</span><Btn tone="text" onClick={() => onReceipt(x.id)}>Lanjutkan</Btn><Btn tone="text" className="text-hanko" onClick={async () => { await remove('receipts', x.id); toast('Struk dihapus', () => void restore('receipts', x.id)) }}>Hapus</Btn></p>)}
      {m.doubles.length > 0 && <p className="flex flex-wrap items-center gap-x-4"><span>{m.doubles.length} pasang catatan mungkin dobel.</span><Link to="/uang/dobel" className="grid min-h-11 place-items-center font-bold underline decoration-2 underline-offset-4">Bandingkan</Link></p>}
    </div>}

    <Section title={f.verification === 'pending' ? 'Menunggu disahkan' : f.day ? longDate(f.day) : 'Catatan'} aside={active ? <Btn tone="text" className="-my-2" onClick={() => setF({})}>Tampilkan semua</Btn> : undefined}>
      {(mine.length > 0 || active > 0) && <>
        <div className="grid grid-cols-[1fr_auto] items-end gap-4"><Field label="Cari" type="search" value={f.q ?? ''} onChange={(e) => set({ q: e.target.value })} placeholder="Toko, catatan, atau nominal" /><div className="mb-4"><Btn tone="text" aria-expanded={open} onClick={() => setOpen(!open)}>Saring</Btn></div></div>
        {open && <div className="grid grid-cols-2 gap-x-4">
          <Select label="Kategori" value={f.category ?? ''} onChange={(e) => set({ category: e.target.value })}><option value="">Semua</option>{cats.map((c) => <option key={c}>{c}</option>)}</Select>
          <Select label="Rekening" value={f.account ?? ''} onChange={(e) => set({ account: e.target.value })}><option value="">Semua</option>{m.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          <Select label="Asal" value={f.origin ?? ''} onChange={(e) => set({ origin: e.target.value })}><option value="">Semua</option><option value="user">Tulisanmu</option><option value="imported">Impor</option><option value="ai">Hasil baca</option><option value="estimate">Perkiraan</option></Select>
          <Select label="Pengesahan" value={f.verification ?? ''} onChange={(e) => set({ verification: e.target.value })}><option value="">Semua</option><option value="verified">Sudah</option><option value="pending">Belum, semua bulan</option></Select>
        </div>}
      </>}
      {[...groups].map(([d, rows]) => <div key={d} className="mb-5"><h3 className="text-[14px] text-ink2">{longDate(d)}</h3><ul>{rows.map(row)}</ul></div>)}
      {filtered.length > shown && <Btn tone="line" onClick={() => setShown(shown + 100)}>Tampilkan {Math.min(100, filtered.length - shown)} lagi</Btn>}
      {!filtered.length && (m.txs.length === 0 ? <Empty action={<Link to="/aplikasi" className="inline-grid min-h-11 place-items-center border-2 border-ink px-5 font-bold">Impor dari SevnTracker</Link>}>Tekan Catat setiap kali uang keluar atau masuk. Kalau kamu sudah mencatat di SevnTracker, bawa saja ke sini.</Empty>
        : <p className="text-ink2">{active ? 'Tidak ada yang cocok dengan saringan ini.' : `${monthName(month)} masih polos. ${comparePeriods(month, now).partial ? 'Tekan Catat untuk mulai.' : ''}`}</p>)}
    </Section>
  </>
}
