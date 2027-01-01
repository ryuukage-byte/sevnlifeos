import { useState } from 'react'
import type { Currency, Transaction } from '@/lib/types'
import { CATEGORIES, INCOME_CATEGORIES, money } from '@/lib/domains'
import { shortDate, today } from '@/lib/dates'
import { CURRENCIES, parseAmount } from '@/lib/finance'
import { duplicatesOf, saveExchange, saveTx, type ItemDraft, type TxDraft } from '@/lib/finance/store'
import { Btn, Field, OriginText, Select } from '@/ui'
import { Choice, useBusy, type MoneyData } from './bits'

export interface FormValue { kind: Transaction['kind']; amount: string; currency: Currency; category: string; merchant: string; note: string; account: string; to: string; received: string; date: string }
/** Mulai dari kebiasaan terakhir: rekening dan mata uang transaksi terbaru. */
export function startValue(m: MoneyData, kind: Transaction['kind'] = 'expense', t?: Transaction): FormValue {
  if (t) return { kind: t.kind, amount: String(t.amount), currency: t.currency, category: t.category, merchant: t.merchant, note: t.note, account: t.account_id ?? '', to: t.to_account_id ?? '', received: '', date: t.date }
  const last = m.txs.find((x) => x.source_app === 'lifeos' && x.kind === kind), acc = m.accounts.find((a) => a.id === last?.account_id) ?? (m.accounts.length === 1 ? m.accounts[0] : undefined)
  return { kind, amount: '', currency: acc?.currency ?? m.cur, category: kind === 'income' ? 'Gaji' : kind === 'transfer' ? 'Pindah' : last?.category ?? 'Makan', merchant: '', note: '', account: acc?.id ?? '', to: '', received: '', date: today() }
}
/** Ubah isian menjadi transaksi. string = alasan belum bisa disimpan. */
export function toDraft(v: FormValue, m: MoneyData, from: Pick<TxDraft, 'origin' | 'receipt_id' | 'source_app'>, editing = false): TxDraft | string {
  const amount = parseAmount(v.amount, v.currency)
  if (!amount) return 'Isi nominalnya dulu.'
  if (!v.date) return 'Pilih tanggalnya.'
  if (v.kind === 'transfer') {
    if (!v.account && !v.to) return 'Pilih rekening asal dan tujuan.'
    if (v.account === v.to) return 'Rekening asal dan tujuan harus berbeda.'
    const to = m.accounts.find((a) => a.id === v.to)
    if (!editing && v.account && to && to.currency !== v.currency && !parseAmount(v.received, to.currency)) return `Isi jumlah ${to.currency} yang diterima.`
  }
  return { ...from, date: v.date, kind: v.kind, amount, currency: v.currency, category: v.kind === 'transfer' ? 'Pindah' : v.category, merchant: v.merchant.trim(), note: v.note.trim(), account_id: v.account || null, to_account_id: v.kind === 'transfer' ? v.to || null : null, verification: 'verified' }
}

/** Isian transaksi. Nominal dulu, sisanya sudah terisi dari kebiasaan. */
export function TxFields({ v, set, m, editing, receipt }: { v: FormValue; set: (p: Partial<FormValue>) => void; m: MoneyData; editing?: boolean; receipt?: boolean }) {
  const acc = m.accounts.find((a) => a.id === v.account), to = m.accounts.find((a) => a.id === v.to)
  const cats: string[] = v.kind === 'income' ? [...INCOME_CATEGORIES] : [...CATEGORIES]
  if (v.category && !cats.includes(v.category) && v.kind !== 'transfer') cats.push(v.category)
  const pickAcc = (id: string) => set({ account: id, currency: m.accounts.find((a) => a.id === id)?.currency ?? v.currency })
  const exchange = v.kind === 'transfer' && acc && to && to.currency !== acc.currency
  return <>
    {!receipt && <Choice label="Jenis" value={v.kind} options={[['expense', 'Keluar'], ['income', 'Masuk'], ['transfer', 'Pindah']]} onChange={(kind) => set({ kind, category: kind === 'income' ? 'Gaji' : kind === 'expense' ? 'Makan' : 'Pindah' })} />}
    <div className="grid grid-cols-[1fr_6rem] gap-4">
      <Field label={exchange ? `Jumlah ${v.currency} yang keluar` : 'Nominal'} inputMode="decimal" autoComplete="off" autoFocus={!editing && !receipt} required value={v.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0" />
      <Select label="Mata uang" value={v.currency} disabled={!!acc && acc.currency === v.currency} onChange={(e) => set({ currency: e.target.value as Currency })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>
    </div>
    {v.kind !== 'transfer' && <fieldset className="mb-4"><legend className="mb-2 text-[14px] font-bold text-ink2">Kategori</legend><div className="grid grid-cols-3 gap-1.5">{cats.map((c) => <button type="button" key={c} aria-pressed={c === v.category} onClick={() => set({ category: c })} className="cl min-h-11 px-1 text-[14px] font-bold" data-domain="finance" data-status={c === v.category ? 'done' : 'planned'}>{c}</button>)}</div></fieldset>}
    {!receipt && <Field label={v.kind === 'transfer' ? 'Keterangan, kalau perlu' : v.kind === 'income' ? 'Dari siapa' : 'Di mana atau untuk apa'} value={v.merchant} onChange={(e) => set({ merchant: e.target.value })} placeholder={v.kind === 'expense' ? 'Misalnya: konbini dekat stasiun' : ''} />}
    <div className="grid grid-cols-2 gap-4">
      <Select label={v.kind === 'transfer' ? 'Dari rekening' : 'Rekening'} value={v.account} onChange={(e) => pickAcc(e.target.value)}><option value="">{v.kind === 'transfer' ? 'Luar Life OS' : 'Tanpa rekening'}</option>{m.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
      {v.kind === 'transfer' ? <Select label="Ke rekening" value={v.to} onChange={(e) => set({ to: e.target.value })}><option value="">Luar Life OS</option>{m.accounts.filter((a) => a.id !== v.account).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
        : !receipt && <Field label="Tanggal" type="date" required value={v.date} onChange={(e) => set({ date: e.target.value })} />}
    </div>
    {exchange && !editing && <Field label={`Jumlah ${to.currency} yang diterima`} inputMode="decimal" value={v.received} onChange={(e) => set({ received: e.target.value })} hint="Dicatat sebagai dua baris, supaya dua mata uang tidak tercampur." />}
    {v.kind === 'transfer' && <Field label="Tanggal" type="date" required value={v.date} onChange={(e) => set({ date: e.target.value })} />}
  </>
}

/** Ketikan disimpan apa adanya; kalau ditulis ulang dari angkanya, "12.50" dolar berubah jadi 1250. */
function ItemAmount({ value, currency, onChange }: { value: number | null; currency: Currency; onChange: (n: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value)), shown = parseAmount(text, currency) === value ? text : value === null ? '' : String(value)
  return <Field label="Jumlah" inputMode="decimal" value={shown} onChange={(e) => { setText(e.target.value); onChange(parseAmount(e.target.value, currency)) }} />
}
/** Rincian barang dalam satu transaksi. */
export function ItemsEditor({ items, set, total, currency }: { items: ItemDraft[]; set: (i: ItemDraft[]) => void; total: number | null; currency: Currency }) {
  const edit = (i: number, p: Partial<ItemDraft>) => set(items.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const priced = items.filter((i) => i.amount !== null), sum = priced.reduce((n, i) => n + i.amount!, 0), diff = total !== null && priced.length === items.length && items.length ? total - sum : 0
  return <div className="mb-4">
    {items.map((it, i) => <div key={it.id ?? i} className="grid grid-cols-[1fr_3rem_5.5rem_2.75rem] items-end gap-x-3">
      <Field label={`Barang ${i + 1}`} value={it.name} onChange={(e) => edit(i, { name: e.target.value, name_source: 'user' })} />
      <Field label="Qty" inputMode="numeric" value={it.qty || ''} onChange={(e) => edit(i, { qty: Number(e.target.value.replace(/\D/g, '')) })} />
      <ItemAmount value={it.amount} currency={currency} onChange={(amount) => edit(i, { amount })} />
      <button type="button" aria-label={`Hapus barang ${i + 1}`} className="mb-4 h-11 text-xl text-ink2" onClick={() => set(items.filter((_, j) => j !== i))}>×</button>
    </div>)}
    {Math.abs(diff) > 0.005 && <p className="mb-2 text-[14px]">Jumlah barang {money(sum, currency)}, {diff > 0 ? `kurang ${money(diff, currency)} dari` : `lebih ${money(-diff, currency)} dari`} totalnya. Bisa jadi pajak atau potongan; kamu tetap boleh menyimpan.</p>}
    <Btn tone="text" onClick={() => set([...items, { name: '', amount: null, qty: 1, name_source: 'user' }])}>{items.length ? 'Tambah barang' : 'Rinci barangnya'}</Btn>
  </div>
}

/** Simpan dengan pemeriksaan dobel. Bila ada yang mirip, pengguna yang memutuskan. */
export function useSave(m: MoneyData, onDone: (t: Transaction) => void) {
  const [like, setLike] = useState<Transaction[]>([]), [error, setError] = useState(''), [busy, run] = useBusy()
  const save = (v: FormValue, items: ItemDraft[], from: Pick<TxDraft, 'origin' | 'receipt_id' | 'source_app'>, o: { id?: string; force?: boolean } = {}) => run(async () => {
    const d = toDraft(v, m, from, !!o.id)
    if (typeof d === 'string') { setError(d); return }
    setError('')
    const to = m.accounts.find((a) => a.id === d.to_account_id)
    if (o.id && d.account_id && to && to.currency !== d.currency) { setError('Pindah beda mata uang dicatat sebagai dua baris. Hapus catatan ini, lalu catat ulang lewat Pindahkan uang.'); return }
    if (!o.force) { const found = (await duplicatesOf(d, o.id)).filter((t) => t.verification !== 'rejected'); if (found.length) { setLike(found); return } }
    try {
      if (!o.id && d.kind === 'transfer' && d.account_id && to && to.currency !== d.currency) onDone((await saveExchange(d, parseAmount(v.received, to.currency)!, to.currency))[0])
      else onDone(await saveTx(d, items.filter((i) => i.name.trim()).map((i) => ({ ...i, name: i.name.trim(), qty: i.qty || 1 })), o.id))
    } catch (e) { setError(`Belum tersimpan: ${(e as Error).message}`) }
  })
  return { like, clear: () => setLike([]), error, busy, save }
}
export function DoubleAsk({ like, onForce, onCancel, busy }: { like: Transaction[]; onForce: () => void; onCancel: () => void; busy: boolean }) {
  return <div role="alert">
    <p className="mb-3">Ini mirip dengan yang sudah ada: tanggal, arah, dan nominalnya sama.</p>
    <ul className="mb-5 border-y border-line">{like.map((t) => <li key={t.id} className="flex items-baseline justify-between gap-3 py-2"><span className="min-w-0"><span className="block truncate font-bold">{t.merchant || t.category}</span><span className="text-[13px] text-ink2">{shortDate(t.date)}, {t.category}. </span><OriginText o={t.origin} v={t.verification} /></span><span className="shrink-0 font-bold">{money(t.amount, t.currency)}</span></li>)}</ul>
    <div className="flex flex-wrap gap-3"><Btn disabled={busy} onClick={onForce}>Memang dua kali, catat</Btn><Btn tone="line" onClick={onCancel}>Jangan catat</Btn></div>
  </div>
}
