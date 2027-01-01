import type { Currency } from './types'
import { table } from './db'
/** Dua catatan pembelian dianggap sama bila tanggal, arah, mata uang, dan nominalnya sama. Toko dipakai sebagai pembeda bila keduanya terisi. */
export const dedupeKey = (t: { date: string; kind: string; amount: number; currency: Currency }) => `${t.date}|${t.kind}|${t.currency}|${Math.round(t.amount * 100)}`
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Transaksi yang mungkin sama. Selalu tanyakan ke pengguna; jangan gabungkan diam-diam. */
export async function findDuplicates(t: { date: string; kind: string; amount: number; currency: Currency; merchant: string }, exceptId?: string) {
  const rows = await table('transactions').where('dedupe_key').equals(dedupeKey(t)).toArray()
  return rows.filter((r) => !r.deleted_at && r.id !== exceptId && (!r.merchant || !t.merchant || norm(r.merchant).includes(norm(t.merchant)) || norm(t.merchant).includes(norm(r.merchant))))
}
