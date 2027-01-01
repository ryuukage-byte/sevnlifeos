import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const ask = vi.hoisted(() => ({ fn: vi.fn(async (..._a: unknown[]): Promise<unknown> => null) }))
vi.mock('../ai', () => ({ askAi: ask.fn }))
import { add, all, db, patch, table } from '../db'
import { dedupeKey } from '../dedupe'
import { openQuestions } from './compile'
import { approve, compileDay, everything, journalOf, processEntry, reject, unapprove, type MoneyChoice } from './store'
import { join, sensitive, snapshot, token } from './share'

const D = '2027-01-01'
const M: MoneyChoice = { kind: 'expense', category: 'Makan', merchant: '', date: D }
const write = (text: string, at = 600) => add('entries', { date: D, at_min: at, original_text: text, input_kind: 'text', tags: [], status: 'saved' })
const read = async (text: string) => { const e = await write(text); await processEntry(e.id); return { e, ins: (await all('insights')).filter((i) => i.entry_id === e.id) } }
const tx = (x = {}) => { const c = { date: D, kind: 'expense' as const, amount: 380, currency: 'JPY' as const }; return add('transactions', { ...c, category: 'Makan', merchant: 'Konbini', note: '', account_id: null, to_account_id: null, receipt_id: null, source_app: 'lifeos', dedupe_key: dedupeKey(c), origin: 'user', verification: 'verified', ...x }) }
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); ask.fn.mockReset(); ask.fn.mockResolvedValue(null) })

describe('membaca', () => {
  it('asli tidak berubah, hasil baca menunggu', async () => {
    const t = 'Beli teh 380 yen. tiba tiba hujan'; const { e, ins } = await read(t)
    expect(ins).toHaveLength(1); expect(ins[0]).toMatchObject({ verification: 'pending', origin: 'ai', linked_id: null }); expect(await all('transactions')).toHaveLength(0)
    expect(await table('entries').get(e.id)).toMatchObject({ original_text: t, status: 'processed' }); expect((await all('feedback'))[0]).toMatchObject({ original_text: t, corrected_text: 'Beli teh 380 yen. Tiba-tiba hujan', engine: 'local' })
    await Promise.all([processEntry(e.id), processEntry(e.id)]); expect(await all('insights')).toHaveLength(1); expect(await all('feedback')).toHaveLength(1)
  })
  it('AI gagal: kembali ke pembaca lokal dan mengaku', async () => {
    ask.fn.mockRejectedValue(new Error('500')); const e = await write('Beli teh 380 yen.')
    expect((await processEntry(e.id)).aiFailed).toBe('500'); expect(await all('insights')).toHaveLength(1); expect((await table('entries').get(e.id))!.status).toBe('failed')
  })
  it('bukti karangan AI dibuang', async () => {
    const x = { title: 'x', amount: null, currency: null, duration_min: null, quantity: null }
    ask.fn.mockImplementation(async (k) => k === 'extract' ? { insights: [{ ...x, kind: 'work', evidence: 'tidak ada di teks' }, { ...x, kind: 'work', evidence: 'rapat' }] } : null)
    expect((await read('Tadi rapat.')).ins.map((i) => i.evidence)).toEqual(['rapat'])
  })
  it('baca ulang mempertahankan jawaban', async () => { const { e, ins } = await read('Beli teh 380 yen.'); await reject(ins[0].id); await processEntry(e.id); expect((await all('insights')).map((i) => i.verification)).toEqual(['rejected']) })
})
describe('pengesahan', () => {
  it('ketukan ganda menghasilkan satu transaksi', async () => {
    const { ins } = await read('Beli teh 380 yen.'); const r = await Promise.all([1, 2, 3].map(() => approve(ins[0].id, { money: M })))
    expect(r.map((x) => x.status).sort()).toEqual(['already', 'already', 'approved']); const t = await all('transactions')
    expect(t).toHaveLength(1); expect(t[0]).toMatchObject({ amount: 380, currency: 'JPY', note: 'Teh', source_app: 'journal', verification: 'verified' }); expect((await table('insights').get(ins[0].id))!.linked_id).toBe(t[0].id)
    await unapprove(ins[0].id); expect(await all('transactions')).toHaveLength(0); expect((await approve(ins[0].id, { money: M })).status).toBe('approved'); expect(await all('transactions')).toHaveLength(1)
  })
  it('kembar: bertanya, menautkan, dan urung tidak menghapus yang lama', async () => {
    const old = await tx(), { ins } = await read('Beli teh 380 yen.'); const r = await approve(ins[0].id, { money: M })
    expect(r).toMatchObject({ status: 'ask' }); expect(await all('transactions')).toHaveLength(1); expect((await table('insights').get(ins[0].id))!.verification).toBe('pending')
    await approve(ins[0].id, { money: M, link: old.id }); expect(await all('transactions')).toHaveLength(1); expect((await table('insights').get(ins[0].id))!.linked_id).toBe(old.id)
    await unapprove(ins[0].id); expect(await all('transactions')).toHaveLength(1)
    await approve(ins[0].id, { money: M, isNew: true }); expect(await all('transactions')).toHaveLength(2)
  })
  it('mata uang kosong dan catatan ditolak tidak lolos begitu saja', async () => {
    const { ins } = await read('Beli bakso 15 ribu.'); expect((await approve(ins[0].id, { money: M })).status).toBe('incomplete'); expect((await approve(ins[0].id)).status).toBe('incomplete'); expect(await all('transactions')).toHaveLength(0)
    const e = { title: 'Bakso', kind: 'finance' as const, amount: 15000, currency: 'IDR' as const, duration_min: null }; expect((await approve(ins[0].id, { money: M, edit: e })).status).toBe('approved'); expect((await all('transactions'))[0].currency).toBe('IDR')
  })
  it('belajar dan tidur masuk ke ranahnya, tidur kembar ditanyakan', async () => {
    const { ins } = await read('Tidur 6 jam, lalu belajar 25 kotoba 40 menit.')
    await add('health', { date: D, kind: 'sleep', title: 'Tidur', duration_min: 400, value: null, unit: '', origin: 'user', verification: 'verified' })
    expect((await approve(ins.find((i) => i.kind === 'learning')!.id)).status).toBe('approved'); expect((await all('learning'))[0]).toMatchObject({ duration_min: 40, items: 25, source_app: 'journal' })
    expect((await approve(ins.find((i) => i.kind === 'sleep')!.id)).status).toBe('ask')
  })
})
describe('cerita harian', () => {
  it('satu per tanggal, urut jam, tidak menimpa yang diubah', async () => {
    const b = await write('Sore hujan.', 1000), a = await write('pagi cerah.', 400); await Promise.all([a, b].map((e) => processEntry(e.id)))
    await Promise.all([compileDay(D), compileDay(D)]); expect(await all('journals')).toHaveLength(1)
    const j = (await journalOf(D))!; expect(j.narrative).toBe('Pagi cerah.\n\nPukul 16.40 aku menulis lagi. Sore hujan.')
    await patch('journals', j.id, { narrative: 'Versiku.', edited: true }); expect((await compileDay(D)).status).toBe('protected'); expect((await journalOf(D))!.narrative).toBe('Versiku.')
    const r = await compileDay(D, true); expect((await journalOf(D))!.narrative).toContain('Pagi cerah'); if (r.status === 'done') await r.undo!(); expect(await journalOf(D)).toMatchObject({ narrative: 'Versiku.', edited: true })
  })
  it('hari tanpa tulisan tidak dikarang', async () => expect((await compileDay(D)).status).toBe('empty'))
})
describe('berbagi', () => {
  it('kalimat kerja dikeluarkan', async () => {
    const { ins } = await read('Hari ini cerah. Ada penghuni yang tiba tiba nyanyi waktu makan siang. Sorenya aku jalan pulang.')
    const p = snapshot('Hari ini cerah. Waktu makan siang, seseorang tiba-tiba nyanyi. Ada pasien baru. Sorenya aku jalan pulang.', ins)
    expect(p.map((x) => x.out)).toEqual([false, true, true, false]); expect(join(p)).toBe('Hari ini cerah. Sorenya aku jalan pulang.')
  })
  it('peringatan', () => { expect(sensitive('Bareng Tanaka-san dan 山田さん').map((x) => x.label)).toEqual(['nama orang']); expect(sensitive('Kerja di 株式会社ABC').map((x) => x.label)).toContain('tempat kerja'); expect(sensitive('Aku jalan di taman.')).toEqual([]) })
  it('token', () => { const t = token(); expect(t).toMatch(/^[\w-]{43}$/); expect(token()).not.toBe(t) })
})

describe('catatan dihapus dan rencana yang belum lewat', () => {
  it('hasil baca dari catatan yang dihapus tidak menunggu selamanya', async () => {
    const { e } = await read('Beli teh 380 yen.'); expect((await everything()).insights).toHaveLength(1)
    await patch('entries', e.id, { deleted_at: new Date().toISOString() }); expect((await everything()).insights).toEqual([])
  })
  it('rencana nanti sore tidak ditanyakan sebagai sudah terjadi', async () => {
    const b = await add('blocks', { date: D, start_min: 1020, end_min: 1080, title: 'Rapat', domain: 'career', kind: 'event', status: 'planned', source_id: null, locked: true, moved_to_date: null, note: '' })
    const d = { date: D, entries: [], feedback: [], insights: [], blocks: [b] }
    expect(openQuestions({ ...d, asOf: { today: D, min: 600 } })).toEqual([]); expect(openQuestions({ ...d, asOf: { today: D, min: 1080 } })).toHaveLength(1)
  })
})
