import { all, audit, add, db, patch, remove, restore, table } from '../db'
import { dedupeKey, findDuplicates } from '../dedupe'
import type { Currency, Transaction, TransactionItem } from '../types'
import { groupKey } from './index'

export type TxDraft = Omit<Transaction, 'id' | 'created_at' | 'updated_at' | 'deleted_at' | 'is_demo' | 'dedupe_key'>
export type ItemDraft = { id?: string; name: string; amount: number | null; qty: number; name_source: TransactionItem['name_source'] }

/** Simpan transaksi baru atau perubahan, berikut rinciannya. Atomik: rincian tidak pernah tertinggal tanpa induk. */
export async function saveTx(d: TxDraft, items: ItemDraft[], id?: string): Promise<Transaction> {
  return db.transaction('rw', [db.table('transactions'), db.table('transaction_items'), db.table('receipts'), db.outbox], async () => {
    const row = { ...d, dedupe_key: dedupeKey(d) }
    let txId = id
    if (id) await patch('transactions', id, row); else txId = (await add('transactions', row)).id
    const old = (await table('transaction_items').where('transaction_id').equals(txId!).toArray()).filter((i) => !i.deleted_at)
    for (const o of old) if (!items.some((i) => i.id === o.id)) await remove('transaction_items', o.id)
    for (const { id: iid, ...i } of items) if (iid) await patch('transaction_items', iid, i); else await add('transaction_items', { ...i, transaction_id: txId! })
    if (d.receipt_id) await patch('receipts', d.receipt_id, { verification: 'verified', date: d.date, merchant: d.merchant, total: d.amount, currency: d.currency })
    return (await table('transactions').get(txId!))!
  })
}
/**
 * Pindah antar rekening beda mata uang dicatat sebagai dua baris 'transfer': keluar dari rekening asal, masuk ke rekening tujuan.
 * Keduanya berbagi created_at yang sama, jadi bisa ditemukan lagi sebagai pasangan.
 */
export async function saveExchange(d: TxDraft, received: number, toCurrency: Currency, opt: { inOrigin?: TxDraft['origin']; inVerification?: TxDraft['verification']; inNote?: string } = {}) {
  const created_at = new Date().toISOString(), { to_account_id, ...rest } = d
  const base = { ...rest, kind: 'transfer' as const, created_at }
  const out = { ...base, to_account_id: null }
  const inn = { ...base, account_id: null, to_account_id, amount: received, currency: toCurrency, origin: opt.inOrigin ?? d.origin, verification: opt.inVerification ?? d.verification, note: opt.inNote ?? d.note }
  const a = await add('transactions', { ...out, dedupe_key: dedupeKey(out) })
  const b = await add('transactions', { ...inn, dedupe_key: dedupeKey(inn) })
  return [a, b] as const
}
export async function pairOf(t: Transaction): Promise<Transaction | undefined> {
  if (t.kind !== 'transfer' || (t.account_id && t.to_account_id)) return
  // Server menulis waktu yang sama dengan bentuk lain (+00:00, bukan Z), jadi yang dibandingkan nilainya. Arahnya harus berlawanan.
  const at = Date.parse(t.created_at), other = (x: Transaction) => (t.account_id ? !x.account_id && !!x.to_account_id : !!x.account_id && !x.to_account_id)
  return (await table('transactions').where('date').equals(t.date).toArray()).find((x) => x.id !== t.id && x.kind === 'transfer' && Date.parse(x.created_at) === at && other(x) && !x.deleted_at)
}
/** Hapus (lunak) beserta pasangannya. Mengembalikan fungsi untuk mengurungkan. */
export async function deleteTx(t: Transaction) {
  const pair = await pairOf(t), ids = [t.id, ...(pair ? [pair.id] : [])]
  for (const i of ids) await remove('transactions', i)
  return async () => { for (const i of ids) await restore('transactions', i) }
}
/** Tolak usulan: barisnya tetap ada sebagai jejak, tetapi tidak dihitung dan tidak ditawarkan lagi. */
export async function setVerification(rows: Transaction[], verification: Transaction['verification']) {
  await db.transaction('rw', [db.table('transactions'), db.outbox], async () => { for (const r of rows) await patch('transactions', r.id, { verification }) })
  return async () => { for (const r of rows) await patch('transactions', r.id, { verification: r.verification }) }
}
export const duplicatesOf = (d: TxDraft, exceptId?: string) => findDuplicates(d, exceptId)
const NOT_DOUBLE = 'not_duplicate'
export const dismissDoubles = (ids: string[]) => audit(NOT_DOUBLE, 'transactions', groupKey(ids))
export const dismissedDoubles = async () => new Set((await all('audit')).filter((a) => a.action === NOT_DOUBLE).map((a) => a.entity_id))
