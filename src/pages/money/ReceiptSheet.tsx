import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Receipt } from '@/lib/types'
import { askAi } from '@/lib/ai'
import { getSettings, patch, table } from '@/lib/db'
import { supabase } from '@/lib/supabase'
import { isDay } from '@/lib/finance/receipt'
import { money } from '@/lib/domains'
import { parseAmount } from '@/lib/finance'
import { deleteTx, type ItemDraft } from '@/lib/finance/store'
import { Btn, Field, Sheet, Toggle, useToast } from '@/ui'
import { toJpeg } from '@/lib/finance/receipt'
import type { MoneyData } from './bits'
import { DoubleAsk, ItemsEditor, startValue, TxFields, useSave, type FormValue } from './TxForm'
import { Photo } from './TxSheet'

export function ReceiptSheet({ id, m, onClose }: { id: string; m: MoneyData; onClose: () => void }) {
  const r = useLiveQuery(() => table('receipts').get(id), [id]), ai = useLiveQuery(async () => !!supabase && (await getSettings()).ai_enabled)
  if (!r || ai === undefined) return null
  return <ReceiptForm r={r} ai={ai} m={m} onClose={onClose} />
}
type Checked = 'merchant' | 'date' | 'amount'
/**
 * Foto → bacaan (AI bila aktif) → pengguna memeriksa SETIAP kolom → transaksi.
 * Kolom hasil baca baru dianggap benar setelah dicentang atau diketik ulang.
 */
function ReceiptForm({ r, ai, m, onClose }: { r: Receipt; ai: boolean; m: MoneyData; onClose: () => void }) {
  const toast = useToast()
  const [read, setRead] = useState(r.origin === 'ai'), [reading, setReading] = useState(false), [fail, setFail] = useState('')
  const [v, setV] = useState<FormValue>(() => ({ ...startValue(m), merchant: r.merchant, date: r.date, currency: r.total !== null ? r.currency : startValue(m).currency, amount: r.total !== null ? String(r.total) : '' }))
  const [items, setItems] = useState<ItemDraft[]>([]), [itemsOk, setItemsOk] = useState(true), [totalOnly, setTotalOnly] = useState(r.total_only)
  const [ok, setOk] = useState<Record<Checked, boolean>>({ merchant: r.origin !== 'ai', date: r.origin !== 'ai', amount: r.origin !== 'ai' })
  const s = useSave(m, (t) => { toast(`${t.merchant || 'Struk'} ${money(t.amount, t.currency)} tercatat`, () => { void deleteTx(t); void patch('receipts', r.id, { verification: 'pending' }) }); onClose() })
  const set = (p: Partial<FormValue>) => { setV((o) => ({ ...o, ...p })); setOk((o) => ({ merchant: o.merchant || 'merchant' in p, date: o.date || 'date' in p, amount: o.amount || 'amount' in p || 'currency' in p })) }
  const ask = async () => {
    setReading(true); setFail('')
    try {
      const out = await askAi('receipt', await toJpeg(r.blob!))
      if (!out) { setFail('Pembaca struk tidak aktif. Isi sendiri di bawah.'); return }
      const date = out.date && isDay(out.date) ? out.date : v.date, currency = out.currency ?? v.currency
      const got = out.total_only ? [] : out.items.map((i): ItemDraft => ({ ...i, name_source: 'receipt' }))
      setV((o) => ({ ...o, merchant: out.merchant ?? '', date, currency, account: m.accounts.find((a) => a.id === o.account)?.currency === currency ? o.account : '', amount: out.total !== null ? String(out.total) : '' }))
      setItems(got); setItemsOk(!got.length); setTotalOnly(out.total_only); setRead(true); setOk({ merchant: false, date: false, amount: false })
      await patch('receipts', r.id, { origin: 'ai', merchant: out.merchant ?? '', date, currency, total: out.total, total_only: out.total_only, raw_text: got.map((i) => `${i.name} x${i.qty} ${i.amount ?? ''}`.trim()).join('\n') })
    } catch { setFail('Struknya gagal dibaca. Coba lagi, atau isi sendiri di bawah.') } finally { setReading(false) }
  }
  const check = (k: Checked, label: string, children: ReactNode) => <div className={read && !ok[k] ? 'border-l-4 border-dashed border-ink pl-3' : ''}>{children}{read && !ok[k] && <label className="-mt-2 mb-4 flex min-h-11 items-center gap-3"><input type="checkbox" className="h-6 w-6 accent-[var(--ai)]" checked={false} onChange={() => setOk({ ...ok, [k]: true })} />{label}</label>}</div>
  const ready = ok.merchant && ok.date && ok.amount && itemsOk
  const submit = async (force = false) => { await patch('receipts', r.id, { total_only: totalOnly }); await s.save(v, items, { origin: read ? 'ai' : 'user', receipt_id: r.id, source_app: 'lifeos' }, { force }) }
  return <Sheet open onClose={onClose} title={s.like.length ? 'Sudah pernah dicatat?' : 'Periksa struk'}>
    {s.like.length ? <DoubleAsk like={s.like} busy={s.busy} onForce={() => void submit(true)} onCancel={async () => { await patch('receipts', r.id, { verification: 'rejected' }); onClose() }} /> :
      <form onSubmit={(e) => { e.preventDefault(); if (ready && parseAmount(v.amount, v.currency)) void submit() }}>
        <div className="mb-4"><Photo r={r} /></div>
        {ai && r.blob ? <div className="mb-4"><Btn tone="line" disabled={reading} onClick={() => void ask()}>{reading ? 'Sedang dibaca' : read ? 'Baca ulang' : 'Baca struknya'}</Btn></div> : !read && <p className="mb-4">Salin dari foto ke isian di bawah. Pembaca otomatis menyala setelah AI diaktifkan di Pengaturan.</p>}
        {fail && <p role="alert" className="mb-4 font-bold">{fail}</p>}
        {read && !ready && <p className="mb-4">Cocokkan tiap isian dengan fotonya. Centang yang benar, atau ketik yang salah.</p>}
        {check('merchant', 'Nama tokonya benar', <Field label="Toko" value={v.merchant} onChange={(e) => set({ merchant: e.target.value })} />)}
        {check('date', 'Tanggalnya benar', <Field label="Tanggal di struk" type="date" required value={v.date} onChange={(e) => set({ date: e.target.value })} />)}
        {check('amount', 'Totalnya benar', <TxFields v={v} set={set} m={m} receipt />)}
        <Toggle label="Struknya hanya memuat total" checked={totalOnly} onChange={(x) => { setTotalOnly(x); if (x) { setItems(items.filter((i) => i.name_source === 'user')); setItemsOk(true) } }} />
        {totalOnly && <p className="mb-3 border-l-4 border-ink pl-3">Struk ini hanya menyebut total, jadi barangnya tidak ditebak. Kalau kamu ingat beli apa, tulis sendiri di bawah.</p>}
        <ItemsEditor items={items} set={setItems} total={parseAmount(v.amount, v.currency)} currency={v.currency} />
        {items.length > 0 && !itemsOk && <label className="mb-4 flex min-h-11 items-center gap-3"><input type="checkbox" className="h-6 w-6 accent-[var(--ai)]" checked={false} onChange={() => setItemsOk(true)} />Semua barang dan jumlahnya sudah kucocokkan</label>}
        {s.error && <p role="alert" className="mb-3 font-bold">{s.error}</p>}
        <div className="flex flex-wrap gap-3"><Btn type="submit" disabled={!ready || s.busy}>Sahkan dan catat</Btn><Btn tone="text" onClick={onClose}>Nanti saja</Btn></div>
      </form>}
  </Sheet>
}
