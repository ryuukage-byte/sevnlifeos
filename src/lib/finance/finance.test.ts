import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, all } from '../db'
import type { Account, Budget, Transaction } from '../types'
import { balances, budgetUse, comparePeriods, filterTx, groupKey, monthlyNeeded, parseAmount, possibleDoubles, report, totalPerCurrency } from './index'
import { deleteTx, dismissDoubles, dismissedDoubles, pairOf, saveExchange, saveTx, type TxDraft } from './store'

let n = 0
const base = { created_at: '', updated_at: '', deleted_at: null, is_demo: false }
const tx = (p: Partial<Transaction>): Transaction => ({ ...base, id: `t${n++}`, date: '2026-05-10', kind: 'expense', amount: 500, currency: 'JPY', category: 'Makan', merchant: '', note: '', account_id: 'a', to_account_id: null, receipt_id: null, source_app: 'lifeos', origin: 'user', verification: 'verified', dedupe_key: 'k', ...p })
const acc = (id: string, currency: Account['currency'], opening_balance = 0): Account => ({ ...base, id, name: id, currency, opening_balance })

describe('parseAmount', () => {
  it('membaca pemisah ribuan', () => { expect(parseAmount('1.250', 'JPY')).toBe(1250); expect(parseAmount('¥ 1,250', 'JPY')).toBe(1250); expect(parseAmount('1.250.000', 'IDR')).toBe(1250000); expect(parseAmount('1.250,00', 'IDR')).toBe(1250) })
  it('membaca sen dolar', () => { expect(parseAmount('12.5', 'USD')).toBe(12.5); expect(parseAmount('1,250.75', 'USD')).toBe(1250.75) })
  it('membaca singkatan ribu dan juta', () => { expect(parseAmount('15rb', 'IDR')).toBe(15000); expect(parseAmount('1,5 juta', 'IDR')).toBe(1500000); expect(parseAmount('2k', 'JPY')).toBe(2000); expect(parseAmount('850 yen', 'JPY')).toBe(850) })
  it('menolak yang kosong', () => { expect(parseAmount('', 'JPY')).toBeNull(); expect(parseAmount('abc', 'JPY')).toBeNull() })
})
describe('saldo', () => {
  const as = [acc('a', 'JPY', 1000), acc('b', 'JPY'), acc('c', 'IDR', 5000)]
  it('menghitung keluar, masuk, pindah; mengabaikan yang belum sah', () => {
    const b = balances(as, [tx({}), tx({ kind: 'income', amount: 2000 }), tx({ kind: 'transfer', amount: 300, to_account_id: 'b' }), tx({ amount: 9999, verification: 'pending' })])
    expect(b.map((x) => x.balance)).toEqual([2200, 300, 5000]); expect(b[0].pending).toBe(1)
  })
  it('tidak mencampur mata uang', () => {
    const b = balances(as, [tx({ currency: 'IDR', amount: 10000 })])
    expect(b[0].balance).toBe(1000); expect(b[0].foreign).toBe(1)
    expect(totalPerCurrency(b)).toEqual([['JPY', 1000], ['IDR', 5000]])
  })
})
describe('laporan', () => {
  it('memisahkan mata uang, membuang transfer dan yang menunggu', () => {
    const r = report([tx({}), tx({ amount: 700, category: 'Belanja' }), tx({ currency: 'IDR', amount: 90000 }), tx({ kind: 'transfer', amount: 1e6 }), tx({ verification: 'pending' }), tx({ verification: 'rejected' }), tx({ date: '2026-06-01' })], '2026-05-01', '2026-05-31')
    expect(r.currencies.map((c) => [c.currency, c.expense])).toEqual([['JPY', 1200], ['IDR', 90000]])
    expect(r.currencies[0].spentBy).toEqual([['Belanja', 700], ['Makan', 500]]); expect(r.pending).toBe(1)
  })
  it('bulan berjalan dibandingkan sampai tanggal yang sama', () => {
    expect(comparePeriods('2026-05', '2026-05-10')).toMatchObject({ partial: true, to: '2026-05-10', prevTo: '2026-04-10' })
    expect(comparePeriods('2026-03', '2026-03-30')).toMatchObject({ prevTo: '2026-02-28' })
    expect(comparePeriods('2026-01', '2026-05-10')).toMatchObject({ partial: false, to: '2026-01-31', prevFrom: '2025-12-01' })
  })
})
it('anggaran: sisa, lewat, dan kategori Semua', () => {
  const b = (category: string, amount: number): Budget => ({ ...base, id: category, month: '2026-05', category, amount, currency: 'JPY' })
  const u = budgetUse([b('Makan', 400), b('Semua', 2000)], [tx({}), tx({ category: 'Belanja', amount: 700 }), tx({ currency: 'IDR', amount: 1e5 })], '2026-05')
  expect(u.map((x) => [x.budget.category, x.spent, x.left, x.over])).toEqual([['Semua', 1200, 800, 0], ['Makan', 500, 0, 100]])
})
it('tabungan per bulan', () => {
  const g = { ...base, id: 's', title: '', target_amount: 1000, saved_amount: 400, currency: 'JPY' as const, target_date: '2026-08-01', goal_id: null }
  expect(monthlyNeeded(g, '2026-05-10')).toBe(200); expect(monthlyNeeded({ ...g, target_date: null }, '2026-05-10')).toBeNull(); expect(monthlyNeeded({ ...g, saved_amount: 1000 }, '2026-05-10')).toBeNull()
})
it('saring menurut teks, angka, dan asal', () => {
  const rows = [tx({ merchant: 'Konbini', amount: 1250 }), tx({ merchant: 'Kereta', origin: 'imported' })]
  expect(filterTx(rows, { q: 'konb' })).toHaveLength(1); expect(filterTx(rows, { q: '1.250' })).toHaveLength(1); expect(filterTx(rows, { origin: 'imported' })[0].merchant).toBe('Kereta')
})
it('mungkin dobel menghormati toko dan jawaban pengguna', () => {
  const a = tx({ id: 'x1', merchant: 'Konbini' }), b = tx({ id: 'x2', merchant: 'konbini timur' }), c = tx({ id: 'x3', merchant: 'Apotek' })
  expect(possibleDoubles([a, c, b]).map((g) => g.map((t) => t.id))).toEqual([['x1', 'x2']])
  expect(possibleDoubles([a, b, c], new Set([groupKey(['x2', 'x1'])]))).toEqual([])
})
describe('penyimpanan', () => {
  beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())) })
  const d: TxDraft = { date: '2026-05-10', kind: 'expense', amount: 500, currency: 'JPY', category: 'Makan', merchant: 'Konbini', note: '', account_id: null, to_account_id: null, receipt_id: null, source_app: 'lifeos', origin: 'user', verification: 'verified' }
  it('menyimpan, mengganti rincian, menghapus, mengurungkan', async () => {
    const t = await saveTx(d, [{ name: 'Teh', amount: 150, qty: 1, name_source: 'user' }])
    const [it0] = await all('transaction_items')
    await saveTx({ ...d, amount: 600 }, [{ ...it0, name: 'Teh hijau' }, { name: 'Roti', amount: 450, qty: 1, name_source: 'user' }], t.id)
    expect((await all('transactions'))[0]).toMatchObject({ amount: 600, dedupe_key: '2026-05-10|expense|JPY|60000' })
    expect((await all('transaction_items')).map((i) => i.name).sort()).toEqual(['Roti', 'Teh hijau'])
    const undo = await deleteTx(t); expect(await all('transactions')).toHaveLength(0); await undo(); expect(await all('transactions')).toHaveLength(1)
  })
  it('tukar mata uang = dua baris yang terhapus bersama', async () => {
    const [a] = await saveExchange({ ...d, kind: 'transfer', amount: 10000, account_id: 'y', to_account_id: 'r' }, 1050000, 'IDR')
    const b = balances([acc('y', 'JPY', 20000), acc('r', 'IDR')], await all('transactions'))
    expect(b.map((x) => x.balance)).toEqual([10000, 1050000]); await deleteTx(a); expect(await all('transactions')).toHaveLength(0)
  })
  it('mengingat jawaban "memang beda"', async () => { await dismissDoubles(['b', 'a']); expect(await dismissedDoubles()).toEqual(new Set(['a|b'])) })
})

describe('pasangan pindah mata uang', () => {
  it('tetap ketemu setelah satu sisi datang dari server dengan bentuk waktu lain', async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
    const d: TxDraft = { date: '2026-05-10', kind: 'transfer', amount: 10000, currency: 'JPY', category: 'Pindah', merchant: '', note: '', account_id: 'a', to_account_id: 'b', receipt_id: null, source_app: 'lifeos', origin: 'user', verification: 'verified' }
    const [a, b] = await saveExchange(d, 1000000, 'IDR')
    await db.table('transactions').update(a.id, { created_at: a.created_at.replace('Z', '+00:00') })
    const fresh = (await all('transactions')).find((t) => t.id === a.id)!
    expect((await pairOf(fresh))?.id).toBe(b.id)
    await deleteTx(fresh); expect(await all('transactions')).toEqual([])
  })
})
