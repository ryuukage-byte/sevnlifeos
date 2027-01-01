/** Kontrak isi kejadian v1 (docs/INTEGRATIONS.md) dan cara menerapkannya ke tabel lokal. */
import { z } from 'zod'
import { add, patch, remove, table, type Rows, type TableName } from '../db'
import { dedupeKey } from '../dedupe'
import { saveExchange } from '../finance/store'
import type { AppId, Base } from '../types'
import type { ApplyOptions, Incoming } from './engine'

/** Bukan kesalahan: kejadian sengaja dilewati, dengan alasannya. */
export class Skip extends Error {}
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), domain = z.enum(['deen', 'health', 'knowledge', 'career', 'creation', 'finance', 'social']), cur = z.enum(['JPY', 'IDR', 'USD'])
const v = z.literal(1).default(1)
export const accountPayload = z.object({ v, name: z.string().min(1), currency: cur, opening_balance: z.number() })
export const txPayload = z.object({
  v, date: day, kind: z.enum(['income', 'expense', 'transfer']), amount: z.number().positive(), currency: cur,
  category: z.string().min(1), merchant: z.string().default(''), note: z.string().default(''),
  /** id rekening di aplikasi asal */ account: z.string().nullable().default(null), to_account: z.string().nullable().default(null),
  /** pindah beda mata uang: yang diterima rekening tujuan */ received: z.object({ amount: z.number().positive(), currency: cur, estimate: z.boolean() }).nullable().default(null),
  /** nominal hasil hitung kurs, bukan angka asli */ estimate: z.boolean().default(false),
  /** hanya diisi pengimpor lokal: rekening Life OS pilihan pengguna */ account_id: z.string().nullable().default(null),
})
export const budgetPayload = z.object({ v, month: z.string().regex(/^\d{4}-\d{2}$/), category: z.string().min(1), amount: z.number().positive(), currency: cur })
export const projectPayload = z.object({ v, title: z.string().min(1), domain, start_date: day, target_date: day })
export const taskPayload = z.object({ v, title: z.string().min(1), domain, project: z.string().nullable().default(null), duration_min: z.number().positive(), priority: z.union([z.literal(1), z.literal(2), z.literal(3)]), earliest_date: day.nullable(), due_date: day.nullable(), done: z.boolean() })
export const habitPayload = z.object({ v, title: z.string().min(1), domain, weekdays: z.array(z.number().int().min(0).max(6)) })
export const habitLogPayload = z.object({ v, habit: z.string(), date: day })
export const activityPayload = z.object({ v, date: day, start_min: z.number().min(0).max(1440), end_min: z.number().positive(), title: z.string().min(1), domain, done: z.boolean(), health: z.object({ kind: z.enum(['workout', 'meal']), kcal: z.number().nullable() }).nullable() })
export const journalPayload = z.object({ v, date: day, text: z.string().min(1), saved_at: z.string() })
export const sessionPayload = z.object({ v, date: day, subject: z.string().min(1), duration_seconds: z.number().nonnegative().nullable(), items: z.number().int().nonnegative().nullable().default(null) })
/** Rekap harian hasil membaca berkas SevnQuest: [id aktivitas, detik]. Digabung per id, jadi berkas yang saling tumpang tindih aman. */
export const dayPayload = z.object({ v, date: day, activities: z.array(z.tuple([z.string(), z.number().nonnegative()])), timer_seconds: z.number().nonnegative() })

export const mapped = (app: AppId, entity: string, external_id: string) =>
  table('id_maps').where('[app+entity+external_id]').equals([app, entity, external_id]).filter((m) => !m.deleted_at).first()
const link = (app: AppId, entity: string, external_id: string, internal_id: string) => add('id_maps', { app, entity, external_id, internal_id })
const GONE = 'Sudah kamu hapus di Life OS, jadi tidak dimunculkan lagi'
/** Baris lokal pasangan external_id. undefined = belum pernah ada. Melewati bila pengguna sudah menghapusnya. */
async function current<K extends TableName>(app: AppId, entity: string, ext: string, k: K): Promise<Rows[K] | undefined> {
  const m = await mapped(app, entity, ext); if (!m) return
  const row = await table(k).get(m.internal_id)
  if (!row || (row as Base).deleted_at) throw new Skip(GONE)
  return row
}
async function upsert<K extends TableName>(app: AppId, ev: Incoming, k: K, row: Omit<Rows[K], keyof Base>) {
  const cur = await current(app, ev.entity, ev.entity_id, k)
  if (cur) { await patch(k, cur.id, row as unknown as Partial<Rows[K]>); return cur.id }
  const r = await add(k, row as never); await link(app, ev.entity, ev.entity_id, r.id); return r.id
}
async function parent(app: AppId, entity: string, ext: string | null, label: string) {
  if (!ext) return null
  const m = await mapped(app, entity, ext)
  if (!m) throw new Error(`${label} "${ext}" belum pernah diterima. Impor ${label.toLowerCase()}nya dulu, lalu coba lagi.`)
  return m.internal_id
}
type Handler = (app: AppId, ev: Incoming, opt: ApplyOptions) => Promise<void>
const deleted = (ev: Incoming) => ev.event_type.endsWith('.deleted')

const account: Handler = async (app, ev) => { await upsert(app, ev, 'accounts', strip(accountPayload.parse(ev.payload))) }
function strip<T extends { v: number }>({ v: _v, ...rest }: T) { return rest }

const transaction: Handler = async (app, ev, opt) => {
  const cur = await current(app, 'transaction', ev.entity_id, 'transactions')
  if (deleted(ev)) { if (!cur) throw new Skip('Tidak pernah masuk ke Life OS'); await remove('transactions', cur.id); return }
  const p = txPayload.parse(ev.payload)
  const account_id = (await parent(app, 'account', p.account, 'Rekening')) ?? p.account_id, to_account_id = await parent(app, 'account', p.to_account, 'Rekening')
  const row = {
    date: p.date, kind: p.kind, amount: p.amount, currency: p.currency, category: p.category, merchant: p.merchant, note: p.note, account_id, to_account_id,
    receipt_id: null, source_app: app, origin: p.estimate ? 'estimate' as const : 'imported' as const, verification: opt.confirm && !p.estimate ? 'verified' as const : 'pending' as const,
  }
  if (cur) {
    if (p.received) throw new Skip('Penukaran mata uang yang berubah perlu kamu sunting sendiri di Uang')
    // Nominal yang berubah harus disahkan ulang; perubahan lain tidak membatalkan cap.
    const same = cur.amount === p.amount && cur.date === p.date && cur.currency === p.currency && cur.kind === p.kind
    await patch('transactions', cur.id, { ...row, receipt_id: cur.receipt_id, verification: opt.confirm && !p.estimate ? 'verified' : same ? cur.verification : 'pending', dedupe_key: dedupeKey(p) })
    return
  }
  if (p.kind === 'transfer' && p.received) {
    const r = p.received
    const [a, b] = await saveExchange(row, r.amount, r.currency, r.estimate ? { inOrigin: 'estimate', inVerification: 'pending', inNote: [p.note, 'Jumlah diterima dihitung dari kurs, periksa lagi'].filter(Boolean).join('. ') } : {})
    await link(app, 'transaction', ev.entity_id, a.id); await link(app, 'transaction_in', ev.entity_id, b.id)
    return
  }
  const r = await add('transactions', { ...row, dedupe_key: dedupeKey(p) }); await link(app, 'transaction', ev.entity_id, r.id)
}
const budget: Handler = async (app, ev) => {
  const p = budgetPayload.parse(ev.payload), mine = await mapped(app, 'budget', ev.entity_id)
  if (!mine && (await table('budgets').where('month').equals(p.month).toArray()).some((b) => !b.deleted_at && b.category === p.category && b.currency === p.currency)) throw new Skip('Anggaran untuk bulan dan kategori ini sudah ada')
  await upsert(app, ev, 'budgets', strip(p))
}
const project: Handler = async (app, ev) => {
  const p = strip(projectPayload.parse(ev.payload)), cur = await current(app, 'project', ev.entity_id, 'projects')
  await upsert(app, ev, 'projects', { ...p, goal_id: cur?.goal_id ?? null, milestone_id: cur?.milestone_id ?? null, status: cur?.status ?? 'active' })
}
const task: Handler = async (app, ev) => {
  const { done, project: ext, ...p } = strip(taskPayload.parse(ev.payload)), cur = await current(app, 'task', ev.entity_id, 'tasks')
  await upsert(app, ev, 'tasks', { ...p, project_id: await parent(app, 'project', ext, 'Proyek'), milestone_id: cur?.milestone_id ?? null, goal_id: cur?.goal_id ?? null, energy: cur?.energy ?? 'medium', status: done ? 'done' : cur?.status ?? 'open', done_at: cur?.done_at ?? null })
}
const habit: Handler = async (app, ev) => { const cur = await current(app, 'habit', ev.entity_id, 'habits'); await upsert(app, ev, 'habits', { ...strip(habitPayload.parse(ev.payload)), active: cur?.active ?? true }) }
const habitLog: Handler = async (app, ev) => {
  const p = habitLogPayload.parse(ev.payload), habit_id = (await parent(app, 'habit', p.habit, 'Kebiasaan'))!
  if ((await table('habit_logs').where('habit_id').equals(habit_id).toArray()).some((l) => !l.deleted_at && l.date === p.date)) throw new Skip('Hari itu sudah tercatat')
  await upsert(app, ev, 'habit_logs', { habit_id, date: p.date })
}
const activity: Handler = async (app, ev) => {
  const p = activityPayload.parse(ev.payload), cur = await current(app, 'activity', ev.entity_id, 'blocks')
  await upsert(app, ev, 'blocks', { date: p.date, start_min: p.start_min, end_min: p.end_min, title: p.title, domain: p.domain, kind: cur?.kind ?? 'event', status: cur && cur.status !== 'planned' ? cur.status : p.done ? 'done' : 'planned', source_id: null, locked: true, moved_to_date: cur?.moved_to_date ?? null, note: cur?.note ?? '' })
  if (!p.health || await mapped(app, 'activity_health', ev.entity_id)) return
  const h = await add('health', { date: p.date, kind: p.health.kind, title: p.title, duration_min: p.health.kind === 'workout' ? p.end_min - p.start_min : null, value: p.health.kcal, unit: p.health.kcal ? 'kkal' : '', origin: 'estimate', verification: 'pending' })
  await link(app, 'activity_health', ev.entity_id, h.id)
}
const journal: Handler = async (app, ev) => {
  const p = journalPayload.parse(ev.payload), cur = await mapped(app, 'journal', ev.entity_id)
  if (!cur && (await table('journals').where('date').equals(p.date).toArray()).some((j) => !j.deleted_at)) throw new Skip('Tanggal itu sudah punya jurnal')
  await upsert(app, ev, 'journals', { date: p.date, narrative: p.text, key_events: [], reflections: [], open_questions: [], engine: 'ai', edited: false, approved_at: p.saved_at })
}

// ---------- belajar ----------
const sessionsOn = async (app: AppId, entity: string, date: string) => {
  for (const l of await table('learning').where('date').equals(date).toArray()) if (!l.deleted_at && l.source_app === app && await table('id_maps').filter((m) => m.internal_id === l.id && m.entity === entity && !m.deleted_at).count()) return true
  return false
}
/** Durasi yang tidak dicatat tetap 0 dan menunggu; kita tidak mengarang menit. */
const timed = (seconds: number | null) => seconds ? { duration_min: Math.max(1, Math.round(seconds / 60)), origin: 'imported' as const, verification: 'verified' as const } : { duration_min: 0, origin: 'estimate' as const, verification: 'pending' as const }
const learningSession: Handler = async (app, ev) => {
  const cur = await current(app, 'learning_session', ev.entity_id, 'learning')
  if (deleted(ev)) { if (!cur) throw new Skip('Tidak pernah masuk ke Life OS'); await remove('learning', cur.id); return }
  const p = sessionPayload.parse(ev.payload)
  if (!cur && await sessionsOn(app, 'learning_day', p.date)) throw new Skip('Hari itu sudah dihitung dari impor berkas')
  await upsert(app, ev, 'learning', { date: p.date, subject: p.subject, items: p.items, source_app: app, ...(cur?.origin === 'user' ? { duration_min: cur.duration_min, origin: cur.origin, verification: cur.verification } : timed(p.duration_seconds)) })
}
const learningDay: Handler = async (app, ev) => {
  const p = dayPayload.parse(ev.payload), cur = await current(app, 'learning_day', p.date, 'learning')
  if (!cur && await sessionsOn(app, 'learning_session', p.date)) throw new Skip('Hari itu sudah diterima langsung dari aplikasinya')
  const acts = new Map(p.activities); let timer = p.timer_seconds
  const before = (await table('int_events').filter((e) => e.app === app && e.entity === 'learning_day' && e.entity_id === p.date && e.status === 'applied' && !e.deleted_at).toArray()).map((e) => dayPayload.parse(e.payload))
  for (const o of before) { for (const [id, s] of o.activities) acts.set(id, Math.max(s, acts.get(id) ?? 0)); timer = Math.max(timer, o.timer_seconds) }
  // Penghitung waktu SevnQuest mengukur seluruh hari; jumlah per aktivitas hanya dipakai bila semuanya punya durasi.
  const each = [...acts.values()], seconds = timer || (each.length && each.every((s) => s > 0) ? each.reduce((a, b) => a + b, 0) : null)
  await upsert(app, { ...ev, entity_id: p.date }, 'learning', { date: p.date, subject: cur?.subject ?? 'SevnQuest', items: acts.size || null, source_app: app, ...(cur?.origin === 'user' ? { duration_min: cur.duration_min, origin: cur.origin, verification: cur.verification } : timed(seconds)) })
}
export const HANDLERS: Record<string, Handler> = { account, project, habit, budget, transaction, task, habit_log: habitLog, activity, journal, learning_day: learningDay, learning_session: learningSession }
/** Urutan penerapan: induk dulu. */
export const entities = Object.keys(HANDLERS)
export const ENTITY_LABEL: Record<string, string> = { account: 'rekening', project: 'proyek', habit: 'kebiasaan', budget: 'anggaran', transaction: 'transaksi', task: 'tugas', habit_log: 'hari kebiasaan', activity: 'kegiatan', journal: 'jurnal', learning_day: 'hari belajar', learning_session: 'sesi belajar' }
