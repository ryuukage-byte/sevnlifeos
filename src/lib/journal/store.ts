import { askAi } from '../ai'
import { add, all, between, db, patch, table } from '../db'
import { nowMin, today } from '../dates'
import { dedupeKey, findDuplicates } from '../dedupe'
import type { Currency, DailyEntry, DailyJournal, InsightKind, JournalInsight, LearningSession, HealthLog, Transaction, WritingFeedback } from '../types'
import { compileInput, compileLocal, type DayData, type Story } from './compile'
import { correctLocal, notesFromDiff } from './coach'
import { extractLocal, groundMoney, type Draft } from './extract'

type Ins = Omit<JournalInsight, 'currency'> & { currency: Currency | null }
const live = <R extends { deleted_at: string | null }>(r: R) => !r.deleted_at
const now = () => new Date().toISOString()

// ---------- baca catatan ----------
export interface ReadResult { aiFailed: string | null }
const busy = new Map<string, Promise<ReadResult>>()
/** saved → extract → correct. Aman dipanggil berulang: catatan yang sama tidak pernah dibaca dua kali bersamaan. */
export function processEntry(id: string): Promise<ReadResult> {
  const cur = busy.get(id); if (cur) return cur
  const p = read(id).finally(() => busy.delete(id)); busy.set(id, p); return p
}
async function read(id: string): Promise<ReadResult> {
  const e = await table('entries').get(id)
  if (!e || e.deleted_at) return { aiFailed: null }
  const text = e.original_text
  let aiFailed: string | null = null, drafts: Draft[] = extractLocal(text).insights, usedAi = false
  let fb: Pick<WritingFeedback, 'corrected_text' | 'notes' | 'engine'> = { ...correctLocal(text), engine: 'local' }
  if (text.trim()) {
    try {
      const r = await askAi('extract', { text })
      // Tanpa kutipan persis, hasil AI dibuang.
      if (r) { usedAi = true; drafts = r.insights.filter((i) => text.includes(i.evidence)).map(groundMoney) }
    } catch (x) { aiFailed = (x as Error).message || 'AI tidak menjawab' }
    try {
      const r = aiFailed ? null : await askAi('correct', { text })
      if (r?.corrected_text.trim()) fb = { corrected_text: r.corrected_text, notes: notesFromDiff(text, r.corrected_text, r.notes), engine: 'ai' }
    } catch (x) { aiFailed = (x as Error).message || 'AI tidak menjawab' }
  }
  await db.transaction('rw', [db.table('entries'), db.table('insights'), db.table('feedback'), db.outbox], async () => {
    const cur = await table('entries').get(id)
    if (!cur || cur.deleted_at) return
    const old = (await table('insights').where('entry_id').equals(id).toArray()).filter(live)
    // Jawabanmu dipertahankan; hanya yang belum dijawab yang dibaca ulang.
    for (const i of old) if (i.verification === 'pending' && i.origin === 'ai') await patch('insights', i.id, { deleted_at: now() })
    const kept = old.filter((i) => !(i.verification === 'pending' && i.origin === 'ai'))
    for (const d of drafts) if (!kept.some((k) => k.kind === d.kind && (k.evidence.includes(d.evidence) || d.evidence.includes(k.evidence)))) await addInsight(cur, d)
    const oldFb = (await table('feedback').where('entry_id').equals(id).toArray()).filter(live)[0]
    if (!text.trim()) { /* hanya lampiran */ }
    else if (oldFb) await patch('feedback', oldFb.id, fb)
    else await add('feedback', { entry_id: id, original_text: text, ...fb, is_demo: cur.is_demo })
    await patch('entries', id, { status: aiFailed && !usedAi ? 'failed' : 'processed' })
  })
  return { aiFailed }
}
const addInsight = (e: DailyEntry, d: Draft, verification: JournalInsight['verification'] = 'pending') =>
  add('insights', { ...d, entry_id: e.id, date: e.date, linked_id: null, origin: 'ai', verification, is_demo: e.is_demo })
/** Jawaban atas pertanyaan terbuka: menjadi hasil baca yang masih perlu disahkan, atau ditolak. */
export const answer = (e: DailyEntry, d: Draft, yes: boolean) => addInsight(e, d, yes ? 'pending' : 'rejected')

// ---------- pengesahan ----------
export type Target = 'transactions' | 'health' | 'learning' | null
/** Ranah mana yang menerima catatan ini. null = cukup sah sebagai cerita. */
export function targetOf(i: Pick<JournalInsight, 'kind' | 'duration_min'>): Target {
  if (i.kind === 'finance') return 'transactions'
  if (i.kind === 'activity' || i.kind === 'nutrition') return 'health'
  if (i.kind === 'sleep') return i.duration_min ? 'health' : null
  if (i.kind === 'learning') return i.duration_min ? 'learning' : null
  return null
}
export interface MoneyChoice { kind: 'expense' | 'income'; category: string; merchant: string; date: string }
export interface InsightEdit { title: string; kind: InsightKind; amount: number | null; currency: Currency | null; duration_min: number | null }
export type Twin = { table: 'transactions'; row: Transaction } | { table: 'health'; row: HealthLog } | { table: 'learning'; row: LearningSession }
export type ApproveResult = { status: 'approved'; undo: () => Promise<void> } | { status: 'already' } | { status: 'ask'; twins: Twin[] } | { status: 'incomplete'; need: string }

/** Catatan lain yang mungkin menunjuk kejadian yang sama. */
export async function findTwins(i: JournalInsight, m: MoneyChoice | null): Promise<Twin[]> {
  const t = targetOf(i)
  if (t === 'transactions' && m && i.amount && i.currency) return (await findDuplicates({ date: m.date, kind: m.kind, amount: i.amount, currency: i.currency as Currency, merchant: m.merchant }, i.id)).filter((r) => r.verification !== 'rejected').map((row) => ({ table: 'transactions', row }))
  if (t === 'health' && i.kind !== 'nutrition') {
    const kind = i.kind === 'sleep' ? 'sleep' : 'workout'
    return (await between('health', i.date, i.date)).filter((r) => r.id !== i.id && r.kind === kind && r.verification === 'verified' && (kind === 'sleep' || !i.duration_min || !r.duration_min || Math.abs(r.duration_min - i.duration_min) <= 10)).map((row) => ({ table: 'health', row }))
  }
  if (t === 'learning') return (await between('learning', i.date, i.date)).filter((r) => r.id !== i.id && r.verification === 'verified' && Math.abs(r.duration_min - (i.duration_min ?? 0)) <= 10).map((row) => ({ table: 'learning', row }))
  return []
}
/**
 * Sahkan satu hasil baca. Baris yang dibuat memakai id yang SAMA dengan hasil bacanya,
 * jadi ketukan ganda, dua tab, atau dua perangkat tidak bisa melahirkan dua catatan.
 * `link` = id catatan yang sudah ada; `isNew` = pengguna menyatakan ini kejadian berbeda.
 */
export async function approve(id: string, o: { edit?: InsightEdit; money?: MoneyChoice; link?: string; isNew?: boolean } = {}): Promise<ApproveResult> {
  return db.transaction('rw', [db.table('insights'), db.table('transactions'), db.table('health'), db.table('learning'), db.outbox], async () => {
    const before = (await table('insights').get(id)) as Ins | undefined
    if (!before || before.deleted_at || before.verification === 'verified' || before.linked_id) return { status: 'already' as const }
    const i: Ins = { ...before, ...o.edit }, t = targetOf(i)
    if (t === 'transactions') {
      if (!o.money) return { status: 'incomplete' as const, need: 'Pilih jenis dan kategorinya dulu.' }
      if (!i.amount || i.amount <= 0) return { status: 'incomplete' as const, need: 'Isi nominalnya dulu.' }
      if (!i.currency) return { status: 'incomplete' as const, need: 'Pilih yen atau rupiah dulu.' }
    }
    if (t && !o.link && !o.isNew) { const twins = await findTwins(i, o.money ?? null); if (twins.length) return { status: 'ask' as const, twins } }
    const mark = { is_demo: i.is_demo, id: i.id, origin: i.origin, verification: 'verified' as const }
    if (t && !o.link) {
      if (t === 'transactions') {
        const m = o.money!, core = { date: m.date, kind: m.kind, amount: i.amount!, currency: i.currency! }
        await add('transactions', { ...mark, ...core, category: m.category, merchant: m.merchant.trim(), note: i.title, account_id: null, to_account_id: null, receipt_id: null, source_app: 'journal', dedupe_key: dedupeKey(core) })
      } else if (t === 'health') await add('health', { ...mark, date: i.date, kind: i.kind === 'sleep' ? 'sleep' : i.kind === 'nutrition' ? 'meal' : 'workout', title: i.title, duration_min: i.duration_min, value: null, unit: '' })
      else await add('learning', { ...mark, date: i.date, subject: i.title, duration_min: i.duration_min!, items: Number(i.quantity?.match(/\d+/)?.[0]) || null, source_app: 'journal' })
    }
    await patch('insights', id, { ...o.edit, verification: 'verified', linked_id: o.link ?? (t ? id : null) })
    return { status: 'approved' as const, undo: () => unapprove(id) }
  })
}
/** Batalkan pengesahan. Hanya menghapus baris yang dibuat oleh jurnal; catatan lama yang sekadar ditautkan dibiarkan. */
export async function unapprove(id: string) {
  await db.transaction('rw', [db.table('insights'), db.table('transactions'), db.table('health'), db.table('learning'), db.outbox], async () => {
    const i = await table('insights').get(id)
    if (!i || i.verification !== 'verified') return
    const t = targetOf(i)
    if (t && i.linked_id === i.id && (await db.table(t).get(i.id))) await patch(t, i.id, { deleted_at: now() })
    await patch('insights', id, { verification: 'pending', linked_id: null })
  })
}
export async function reject(id: string) {
  const i = await table('insights').get(id)
  if (!i || i.verification === 'verified') return
  await patch('insights', id, { verification: 'rejected' })
}
export const unreject = (id: string) => patch('insights', id, { verification: 'pending' })

// ---------- cerita harian ----------
export async function dayData(date: string): Promise<DayData> {
  const [entries, insights, blocks] = await Promise.all([between('entries', date, date), between('insights', date, date), between('blocks', date, date)])
  const feedback = (await table('feedback').where('entry_id').anyOf(entries.map((e) => e.id)).toArray()).filter(live)
  return { date, entries, insights, blocks, feedback, asOf: { today: today(), min: nowMin() } }
}
/** Bila ada lebih dari satu (dua perangkat), yang terakhir diubah yang dipakai. */
export const pickJournal = (rows: DailyJournal[]) => [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] as DailyJournal | undefined
export const journalOf = async (date: string) => pickJournal(await between('journals', date, date))
export const isProtected = (j: DailyJournal | undefined) => Boolean(j && (j.edited || j.approved_at))
export type CompileResult = { status: 'done'; aiFailed: string | null; undo: (() => Promise<void>) | null } | { status: 'protected' } | { status: 'empty' }

/** Susun cerita satu hari. Cerita yang sudah kamu ubah atau sahkan tidak ditimpa tanpa `force`. */
export async function compileDay(date: string, force = false): Promise<CompileResult> {
  if (!force && isProtected(await journalOf(date))) return { status: 'protected' }
  const d = await dayData(date)
  if (!d.entries.some((e) => e.original_text.trim())) return { status: 'empty' }
  let story: Story = compileLocal(d), engine: DailyJournal['engine'] = 'local', aiFailed: string | null = null
  try { const r = await askAi('compile', { text: compileInput(d) }); if (r?.narrative.trim()) { story = r; engine = 'ai' } } catch (x) { aiFailed = (x as Error).message || 'AI tidak menjawab' }
  return db.transaction('rw', [db.table('journals'), db.outbox], async (): Promise<CompileResult> => {
    const rows = await between('journals', date, date), cur = pickJournal(rows)
    if (!force && isProtected(cur)) return { status: 'protected' }
    for (const r of rows) if (r.id !== cur?.id) await patch('journals', r.id, { deleted_at: now() })
    if (!cur) { await add('journals', { date, ...story, engine, edited: false, approved_at: null, is_demo: d.entries.every((e) => e.is_demo) }); return { status: 'done', aiFailed, undo: null } }
    const { narrative, key_events, reflections, open_questions, edited, approved_at } = cur
    await patch('journals', cur.id, { ...story, engine, edited: false, approved_at: null })
    return { status: 'done', aiFailed, undo: () => patch('journals', cur.id, { narrative, key_events, reflections, open_questions, engine: cur.engine, edited, approved_at }) }
  })
}
/** Hasil baca dari catatan yang sudah dihapus tidak ditawarkan dan tidak dihitung lagi. */
export const ofEntries = (insights: JournalInsight[], entries: DailyEntry[]) => { const ids = new Set(entries.map((e) => e.id)); return insights.filter((i) => ids.has(i.entry_id)) }
export const everything = async () => { const [entries, journals, insights] = await Promise.all([all('entries'), all('journals'), all('insights')]); return { entries, journals, insights: ofEntries(insights, entries) } }
