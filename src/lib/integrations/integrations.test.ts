import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { add, all, db, patch, remove } from '../db'
import { dedupeKey } from '../dedupe'
import { balances } from '../finance'
import { applyEvents, applyReceived, hash, previewPlan, retryEvents, skipEvents } from './engine'
import { parseCsv, parseOldLife, parseSevnQuest, parseSevnTracker, readOldStorage, readSevnQuest } from './parse'

// Semua data di bawah ini karangan.
const tracker = (p: object = {}) => ({
  _app: 'SevnTracker', _version: '9', _exportedAt: '2026-05-20T03:00:00.000Z', currency: 'JPY', rates: { JPY: 100, USD: 16000 }, budgets: { daily: 0, monthly: 5000000 },
  wallets: [{ id: 'w-yen', name: 'Dompet yen', currency: 'JPY', initialBalance: 10000 }, { id: 'w-rp', name: 'Rekening rupiah', currency: 'IDR', initialBalance: 0 }],
  transactions: [
    { id: 1, name: 'Roti contoh', amount: 30000, origAmount: 300, origCurrency: 'JPY', category: 'Konsumsi', date: '2026-05-02', note: '', tags: '', type: 'expense', walletId: 'w-yen', createdAt: '2026-05-02T01:00:00.000Z' },
    { id: 2, name: 'Honor contoh', amount: 500000, origAmount: 5000, origCurrency: 'JPY', category: 'Bonus', date: '2026-05-03', note: 'uji', tags: 'x', type: 'income', walletId: 'w-yen', createdAt: '2026-05-03T01:00:00.000Z' },
    { id: 3, name: 'Kirim contoh', amount: 200000, origAmount: 2000, origCurrency: 'JPY', category: 'Transfer', date: '2026-05-04', type: 'transfer', walletId: 'w-yen', toWalletId: 'w-rp', createdAt: '2026-05-04T01:00:00.000Z' },
  ] as Record<string, unknown>[], ...p,
})
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())) })
const count = async () => ({ tx: (await all('transactions')).length, acc: (await all('accounts')).length, maps: (await all('id_maps')).length, ev: (await all('int_events')).length, bud: (await all('budgets')).length })

describe('SevnTracker', () => {
  it('membaca arti kolom: nominal asli, kategori, kantong', () => {
    const p = parseSevnTracker(tracker()), tx = p.events.filter((e) => e.entity === 'transaction').map((e) => e.payload)
    expect(tx[0]).toMatchObject({ amount: 300, currency: 'JPY', category: 'Makan', account: 'w-yen', estimate: false })
    expect(tx[1]).toMatchObject({ category: 'Lainnya', note: 'uji. Tag: x. Kategori di SevnTracker: Bonus' })
    expect(tx[2]).toMatchObject({ kind: 'transfer', category: 'Pindah', received: { amount: 200000, currency: 'IDR', estimate: true } })
    expect(p.events.find((e) => e.entity === 'budget')!.payload).toMatchObject({ month: '2026-05', category: 'Semua', amount: 50000, currency: 'JPY' })
  })
  it('mengimpor berkas yang sama dua kali tidak menambah apa pun', async () => {
    const p = parseSevnTracker(tracker())
    expect(await applyEvents('sevntracker', p.events, { confirm: true })).toMatchObject({ applied: 6, skipped: 0, failed: 0 })
    const before = await count(); expect(before).toMatchObject({ tx: 4, acc: 2, bud: 1, ev: 6 })
    expect(await previewPlan(parseSevnTracker(tracker()))).toMatchObject({ fresh: [], seen: 6, changed: [], doubles: [] })
    expect(await applyEvents('sevntracker', parseSevnTracker(tracker()).events, { confirm: true })).toMatchObject({ applied: 0, skipped: 6, failed: 0 })
    expect(await count()).toEqual(before)
  })
  it('sisi masuk penukaran adalah perkiraan dan menunggu, jadi saldo rupiah belum bertambah', async () => {
    await applyEvents('sevntracker', parseSevnTracker(tracker()).events, { confirm: true })
    const b = balances(await all('accounts'), await all('transactions'))
    expect(b.map((x) => [x.account.currency, x.balance, x.pending]).sort()).toEqual([['IDR', 0, 1], ['JPY', 12700, 0]])
  })
  it('tanpa pengesahan semuanya menunggu', async () => { await applyEvents('sevntracker', parseSevnTracker(tracker()).events); expect((await all('transactions')).every((t) => t.verification === 'pending')).toBe(true) })
  it('catatan lama tanpa nominal asli ditandai perkiraan dan tidak ikut disahkan', async () => {
    const p = parseSevnTracker(tracker({ wallets: undefined, budgets: {}, transactions: [{ id: 9, name: 'Lama', amount: 45050, category: 'Konsumsi', date: '2026-05-01', type: 'expense' }] }))
    expect(p.notes.join(' ')).toContain('perkiraan'); await applyEvents('sevntracker', p.events, { confirm: true })
    expect((await all('transactions'))[0]).toMatchObject({ amount: 451, currency: 'JPY', origin: 'estimate', verification: 'pending', account_id: null })
  })
  it('catatan yang berubah memperbarui baris yang sama dan minta disahkan ulang', async () => {
    await applyEvents('sevntracker', parseSevnTracker(tracker()).events, { confirm: true })
    const t = tracker(); t.transactions[0] = { ...t.transactions[0], origAmount: 350, amount: 35000 }
    const pv = await previewPlan(parseSevnTracker(t)); expect(pv.changed).toHaveLength(1); expect(pv.fresh).toHaveLength(0)
    await applyEvents('sevntracker', pv.changed); expect(await count()).toMatchObject({ tx: 4 })
    expect((await all('transactions')).find((x) => x.merchant === 'Roti contoh')).toMatchObject({ amount: 350, verification: 'pending' })
  })
  it('yang sudah dihapus di Life OS tidak dimunculkan lagi', async () => {
    await applyEvents('sevntracker', parseSevnTracker(tracker()).events)
    const row = (await all('transactions')).find((x) => x.merchant === 'Roti contoh')!; await remove('transactions', row.id)
    const t = tracker(); t.transactions[0] = { ...t.transactions[0], note: 'diubah' }
    expect(await applyEvents('sevntracker', parseSevnTracker(t).events)).toMatchObject({ applied: 0 }); expect(await count()).toMatchObject({ tx: 3 })
  })
  it('menanyakan yang mungkin dobel, dan mengingat jawabannya', async () => {
    const k = { date: '2026-05-02', kind: 'expense' as const, amount: 300, currency: 'JPY' as const }
    await add('transactions', { ...k, category: 'Makan', merchant: 'roti contoh', note: '', account_id: null, to_account_id: null, receipt_id: null, source_app: 'lifeos', origin: 'user', verification: 'verified', dedupe_key: dedupeKey(k) })
    const pv = await previewPlan(parseSevnTracker(tracker())); expect(pv.doubles).toHaveLength(1)
    await skipEvents('sevntracker', pv.doubles.map((d) => d.ev), 'Sudah tercatat')
    expect(await previewPlan(parseSevnTracker(tracker()))).toMatchObject({ seen: 1, doubles: [] })
  })
  it('menolak berkas aplikasi lain dan menghitung baris rusak', () => {
    expect(() => parseSevnTracker({ _app: 'SevnLifeOS' })).toThrow(/data lama/); expect(() => parseSevnTracker([])).toThrow(/bukan/)
    expect(parseSevnTracker(tracker({ transactions: [{ id: 1, date: 'kemarin', amount: 1 }, { date: '2026-05-01', amount: 5 }] })).invalid).toBe(2)
  })
})

describe('kejadian gagal', () => {
  const ev = { event_id: 'e1', entity: 'transaction', entity_id: 't1', event_type: 'transaction.created', event_at: '2026-05-01T00:00:00Z', payload: { v: 1, date: '2026-05-01', kind: 'expense', amount: 100, currency: 'JPY', category: 'Makan', account: 'w1' } }
  it('dicatat, tidak meninggalkan data setengah jadi, dan bisa dicoba lagi', async () => {
    expect((await applyEvents('sevntracker', [ev])).failed).toBe(1)
    let [row] = await all('int_events'); expect(row).toMatchObject({ status: 'failed', retry_count: 0 }); expect(row.error).toContain('w1'); expect(await count()).toMatchObject({ tx: 0, maps: 0 })
    expect((await retryEvents('sevntracker', [row])).failed).toBe(1); [row] = await all('int_events'); expect(row.retry_count).toBe(1)
    await applyEvents('sevntracker', [{ ...ev, event_id: 'e0', entity: 'account', entity_id: 'w1', payload: { v: 1, name: 'Tunai', currency: 'JPY', opening_balance: 0 } }])
    expect((await retryEvents('sevntracker', [row])).applied).toBe(1); expect(await count()).toMatchObject({ tx: 1, ev: 2 })
  })
  it('isi yang melanggar kontrak menyebut kolomnya', async () => { expect((await applyEvents('sevntracker', [{ ...ev, payload: { ...ev.payload, amount: -5 } }])).errors[0]).toMatch(/amount/) })
  it('event_id unik per aplikasi, bukan global', async () => {
    const s = { ...ev, entity: 'learning_session', payload: { v: 1, date: '2026-05-01', subject: 'Kanji', duration_seconds: 600 } }
    expect((await applyEvents('sevnquest', [s])).applied).toBe(1); expect((await applyEvents('journal', [s])).applied).toBe(1)
  })
})

describe('kejadian yang ditarik dari server', () => {
  const put = (p: object) => add('int_events', { event_id: 'q1', app: 'sevnquest', entity: 'learning_session', entity_id: 's1', event_type: 'learning_session.completed', event_at: '2026-05-01T10:00:00Z', status: 'received', retry_count: 0, error: '', payload: { v: 1, date: '2026-05-01', subject: 'Kanji N2', duration_seconds: 900, items: 20 }, ...p })
  it('diterapkan sekali; hapus ikut diterapkan', async () => {
    await put({}); expect(await applyReceived()).toMatchObject({ applied: 1 }); expect(await applyReceived()).toMatchObject({ applied: 0, skipped: 0 })
    expect((await all('learning'))[0]).toMatchObject({ duration_min: 15, items: 20, verification: 'verified', source_app: 'sevnquest' })
    await put({ event_id: 'q2', event_type: 'learning_session.deleted', payload: {} }); await applyReceived(); expect(await all('learning')).toHaveLength(0)
  })
  it('tanpa durasi: nol menit, perkiraan, menunggu', async () => { await put({ payload: { v: 1, date: '2026-05-01', subject: 'Kanji', duration_seconds: null } }); await applyReceived(); expect((await all('learning'))[0]).toMatchObject({ duration_min: 0, origin: 'estimate', verification: 'pending' }) })
  it('uang dari luar selalu menunggu', async () => {
    await put({ app: 'sevntracker', entity: 'transaction', event_type: 'transaction.created', payload: { v: 1, date: '2026-05-01', kind: 'expense', amount: 100, currency: 'JPY', category: 'Makan' } }); await applyReceived()
    expect((await all('transactions'))[0].verification).toBe('pending')
  })
})

describe('SevnQuest', () => {
  const row = (id: string, created_at: string, duration_seconds: number | null, user_id = 'aku') => ({ id, user_id, activity_type: 'kanji_write', entity_type: null, entity_id: 'k1', result: 'correct', score: 10, xp_gained: 0, duration_seconds, metadata: {}, created_at })
  const plan = (r: object[], who?: string) => parseSevnQuest(readSevnQuest(JSON.stringify(r)), who)
  it('merekap per hari dan menggabung berkas yang tumpang tindih', async () => {
    await applyEvents('sevnquest', plan([row('a', '2026-05-01T03:00:00Z', 300), row('b', '2026-05-01T03:10:00Z', 300)]).events)
    expect((await all('learning'))).toMatchObject([{ date: '2026-05-01', duration_min: 10, items: 2, origin: 'imported', verification: 'verified' }])
    await applyEvents('sevnquest', plan([row('b', '2026-05-01T03:10:00Z', 300), row('c', '2026-05-01T04:00:00Z', 600)]).events)
    expect((await all('learning'))).toMatchObject([{ duration_min: 20, items: 3 }])
  })
  it('durasi tidak lengkap tidak dikarang; waktu dari simpanan melengkapinya', async () => {
    await applyEvents('sevnquest', plan([row('a', '2026-05-01T03:00:00Z', 300), row('b', '2026-05-01T03:10:00Z', 0)]).events)
    expect((await all('learning'))[0]).toMatchObject({ duration_min: 0, items: 2, origin: 'estimate', verification: 'pending' })
    const save = parseSevnQuest(readSevnQuest(JSON.stringify({ stats: { studyStats: {}, totalStudySeconds: 99999, todayStudySeconds: 1500, lastStudyDate: '2026-05-01' } })))
    expect(save.notes[0]).toContain('hanya ditampilkan'); await applyEvents('sevnquest', save.events)
    expect((await all('learning'))).toMatchObject([{ duration_min: 25, items: 2, origin: 'imported', verification: 'verified' }])
  })
  it('menit yang diisi pengguna tidak ditimpa', async () => {
    await applyEvents('sevnquest', plan([row('a', '2026-05-01T03:00:00Z', 0)]).events)
    await patch('learning', (await all('learning'))[0].id, { duration_min: 40, origin: 'user', verification: 'verified' })
    await applyEvents('sevnquest', plan([row('b', '2026-05-01T05:00:00Z', 60)]).events)
    expect((await all('learning'))[0]).toMatchObject({ duration_min: 40, items: 2, origin: 'user', verification: 'verified' })
  })
  it('tidak pernah mengimpor pemain lain', () => {
    const r = [row('a', '2026-05-01T03:00:00Z', 60), row('b', '2026-05-02T03:00:00Z', 60, 'orang lain')]
    expect(readSevnQuest(JSON.stringify(r)).players).toHaveLength(2); expect(() => plan(r)).toThrow(/pemain/); expect(plan(r, 'aku').events).toHaveLength(1)
  })
  it('hari yang sama tidak dihitung dari dua jalur', async () => {
    await applyEvents('sevnquest', plan([row('a', '2026-05-01T03:00:00Z', 60)]).events)
    await applyEvents('sevnquest', [{ event_id: 's', entity: 'learning_session', entity_id: 's', event_type: 'learning_session.completed', event_at: '', payload: { v: 1, date: '2026-05-01', subject: 'Kanji', duration_seconds: 60 } }])
    expect(await all('learning')).toHaveLength(1)
  })
  it('membaca CSV ekspor Supabase', () => {
    expect(parseCsv('a,b\r\n"x, ""y""","1\n2"\n')).toEqual([{ a: 'x, "y"', b: '1\n2' }])
    const f = readSevnQuest('id,user_id,activity_type,duration_seconds,metadata,created_at\n1,aku,quiz_answer,30,"{""a"":1}",2026-05-01 03:00:00.5+00\n')
    expect(parseSevnQuest(f).events[0]).toMatchObject({ entity_id: '2026-05-01', payload: { activities: [['1', 30]] } })
    expect(() => readSevnQuest('nama,umur\nx,1')).toThrow()
  })
})

describe('SevnLife OS lama', () => {
  const old = {
    _app: 'SevnLifeOS', projects: [{ id: 'p1', title: 'Proyek contoh', tag: 'Kesehatan', startDate: '2026-04-01', targetCompletionDate: '2026-04-30' }],
    tasks: [{ id: 't1', title: 'Tugas contoh', tag: 'x', projectId: 'p1', isDone: true, scheduleStart: '2026-04-02', scheduleEnd: '2026-04-05', estimatedMinutes: null }],
    habits: [{ id: 'h1', title: 'Jalan pagi', tag: 'Kesehatan', frequency: 'days', daysOfWeek: [1, 3], completions: { '2026-04-06': true, '2026-04-08': true, '2026-04-09': false } }],
    activities: [{ id: 'a1', date: '2026-04-06', timeStart: '23:30', timeEnd: '00:15', category: 'Olahraga', title: 'Lari contoh', caloriesBurned: 300, subTasks: [] }, { id: 'a2', date: '2026-04-06', timeStart: '08:00', timeEnd: '09:00', category: 'Belajar/Kerja', title: 'Baca contoh', subTasks: [{ title: 'x', isDone: true }] }],
    journal: [{ id: 'j1', date: '2026-04-06', text: 'Narasi contoh', createdAt: '2026-04-06T12:00:00Z' }], timelog: [{}],
  }
  it('memindahkan semuanya sekali, tanpa mengaku kegiatan sudah dijalani', async () => {
    const p = parseOldLife(old); expect(await applyEvents('sevnlifeos', p.events)).toMatchObject({ applied: 8, failed: 0 })
    expect(await applyEvents('sevnlifeos', parseOldLife(old).events)).toMatchObject({ applied: 0, skipped: 8 })
    const [project] = await all('projects'); expect((await all('tasks'))[0]).toMatchObject({ project_id: project.id, status: 'done', domain: 'health', duration_min: 30 })
    expect((await all('habit_logs'))).toHaveLength(2); expect((await all('habits'))[0].weekdays).toEqual([1, 3])
    const b = await all('blocks'); expect(b.find((x) => x.title === 'Lari contoh')).toMatchObject({ status: 'planned', start_min: 1410, end_min: 1455 }); expect(b.find((x) => x.title === 'Baca contoh')!.status).toBe('done')
    expect((await all('health'))).toMatchObject([{ kind: 'workout', duration_min: 45, value: 300, origin: 'estimate', verification: 'pending' }]); expect((await all('journals'))[0].narrative).toBe('Narasi contoh')
  })
  it('membaca localStorage di alamat yang sama', () => {
    const s = (o: Record<string, string>) => ({ getItem: (k: string) => o[k] ?? null })
    expect(readOldStorage(s({}))).toBeNull(); expect(parseOldLife(readOldStorage(s({ sevn_tasks: '[{"id":"t","title":"X"}]', sevn_habits: 'rusak' }))!).events).toHaveLength(1)
  })
})
it('hash stabil dan berbeda', () => { expect(hash({ a: 1 })).toBe(hash({ a: 1 })); expect(hash('a')).not.toBe(hash('b')) })
