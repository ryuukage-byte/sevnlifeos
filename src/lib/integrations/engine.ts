/**
 * Mesin impor. Setiap perubahan dari aplikasi lain lewat sini sebagai satu kejadian:
 * event_id unik per aplikasi (kejadian yang sama tidak diterapkan dua kali), external_id dipetakan ke id lokal,
 * dan satu kejadian = satu transaksi basis data (gagal satu tidak merusak yang lain).
 */
import { add, all, db, patch, table, TABLES } from '../db'
import { findDuplicates } from '../dedupe'
import type { AppId, IntegrationEvent, Transaction } from '../types'
import { entities, HANDLERS, mapped, Skip, txPayload } from './handlers'

export interface Incoming { event_id: string; entity: string; entity_id: string; event_type: string; event_at: string; payload: unknown }
export interface Plan { app: AppId; events: Incoming[]; /** yang akan diketahui pengguna sebelum menerapkan */ notes: string[]; /** baris rusak yang tidak bisa dibaca */ invalid: number }
export interface Outcome { applied: number; skipped: number; failed: number; errors: string[] }
export interface ApplyOptions { /** pengguna mengesahkan isi berkas saat pratinjau. Perkiraan tetap menunggu. */ confirm?: boolean }

/** cyrb53: hash teks pendek dan sinkron (di dalam transaksi IndexedDB kita tidak boleh menunggu crypto.subtle). */
export function hash(v: unknown): string {
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
/** `fingerprint` = isi mentah; berubah isinya berarti kejadian baru untuk catatan yang sama. */
export const incoming = (entity: string, entity_id: string, event_at: string, payload: unknown, fingerprint: unknown = payload): Incoming =>
  ({ event_id: `${entity}:${entity_id}:${hash(fingerprint)}`, entity, entity_id, event_type: `${entity}.imported`, event_at, payload })

const findEvent = async (app: AppId, event_id: string) => (await table('int_events').where('event_id').equals(event_id).toArray()).find((e) => e.app === app && !e.deleted_at)
const TOUCHED = () => [...Object.keys(TABLES).map((k) => db.table(k)), db.outbox]

async function applyOne(app: AppId, ev: Incoming, opt: ApplyOptions): Promise<{ status: 'applied' | 'skipped' | 'failed'; error: string }> {
  const seen = await findEvent(app, ev.event_id)
  if (seen && (seen.status === 'applied' || seen.status === 'skipped')) return { status: 'skipped', error: '' }
  const finish = (status: IntegrationEvent['status'], error: string, tries: number) => seen
    ? patch('int_events', seen.id, { status, error, retry_count: tries })
    : add('int_events', { ...ev, app, status, error, retry_count: tries })
  try {
    return await db.transaction('rw', TOUCHED(), async () => {
      const h = HANDLERS[ev.entity]
      if (!h) throw new Error(`Jenis data "${ev.entity}" belum dikenal`)
      try {
        await h(app, ev, opt); await finish('applied', '', seen?.retry_count ?? 0)
        return { status: 'applied' as const, error: '' }
      } catch (e) {
        if (!(e instanceof Skip)) throw e
        await finish('skipped', e.message, seen?.retry_count ?? 0)
        return { status: 'skipped' as const, error: e.message }
      }
    })
  } catch (e) {
    const error = readable(e)
    await finish('failed', error, (seen?.retry_count ?? -1) + 1)
    return { status: 'failed', error }
  }
}
function readable(e: unknown) {
  const issues = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues
  return issues ? `Isi tidak sesuai kontrak: ${issues.slice(0, 3).map((i) => `${i.path.map(String).join('.') || 'isi'} (${i.message})`).join(', ')}` : (e as Error).message
}
/** Terapkan berurutan: induk (rekening, proyek, kebiasaan) sebelum anaknya. */
export async function applyEvents(app: AppId, events: Incoming[], opt: ApplyOptions = {}): Promise<Outcome> {
  const r: Outcome = { applied: 0, skipped: 0, failed: 0, errors: [] }
  const rank = (e: Incoming) => { const i = entities.indexOf(e.entity); return i < 0 ? 99 : i }
  for (const ev of [...events].sort((a, b) => rank(a) - rank(b) || a.event_at.localeCompare(b.event_at))) {
    const x = await applyOne(app, ev, opt)
    r[x.status]++
    if (x.status === 'failed' && r.errors.length < 5) r.errors.push(x.error)
  }
  return r
}
/** Catat sebagai sudah diputuskan tanpa memasukkan apa pun, supaya impor berikutnya tidak menawarkannya lagi. */
export async function skipEvents(app: AppId, events: Incoming[], reason: string) {
  for (const ev of events) if (!(await findEvent(app, ev.event_id))) await add('int_events', { ...ev, app, status: 'skipped', error: reason, retry_count: 0 })
}
export const retryEvents = (app: AppId, rows: IntegrationEvent[]) => applyEvents(app, rows.filter((e) => e.app === app && e.status === 'failed'))

/** Terapkan kejadian kiriman aplikasi lain (rpc ingest_event) yang sudah ditarik lib/sync.ts dengan status 'received'. */
export async function applyReceived(): Promise<Outcome> {
  const total: Outcome = { applied: 0, skipped: 0, failed: 0, errors: [] }
  const rows = (await all('int_events')).filter((e) => e.status === 'received')
  for (const app of new Set(rows.map((r) => r.app))) {
    const o = await applyEvents(app, rows.filter((r) => r.app === app))
    total.applied += o.applied; total.skipped += o.skipped; total.failed += o.failed; total.errors.push(...o.errors)
  }
  return total
}

// ---------- pratinjau ----------
export interface Preview { fresh: Incoming[]; /** sudah pernah diimpor dengan isi yang sama */ seen: number; /** pernah diimpor, isinya kini beda */ changed: Incoming[]; /** uang baru yang mirip dengan catatan lama */ doubles: { ev: Incoming; like: Transaction[] }[] }
/** Bandingkan dengan isi basis data tanpa mengubah apa pun. */
export async function previewPlan(plan: Plan): Promise<Preview> {
  const r: Preview = { fresh: [], seen: 0, changed: [], doubles: [] }
  for (const ev of plan.events) {
    const old = await findEvent(plan.app, ev.event_id)
    if (old && old.status !== 'failed' && old.status !== 'received') { r.seen++; continue }
    if (await mapped(plan.app, ev.entity, ev.entity_id)) { r.changed.push(ev); continue }
    const p = ev.entity === 'transaction' ? txPayload.safeParse(ev.payload) : null
    const like = p?.success ? await findDuplicates(p.data) : []
    if (like.length) r.doubles.push({ ev, like }); else r.fresh.push(ev)
  }
  return r
}
/** Perbarui catatan aplikasi. Statusnya tetap 'disconnected': impor berkas bukan sambungan langsung. */
export async function markImport(app: AppId, file: string, o: Outcome) {
  const row = (await all('apps')).find((a) => a.app === app), at = new Date().toISOString()
  const config = { ...row?.config, mode: 'file', last_file: file, last_result: { applied: o.applied, skipped: o.skipped, failed: o.failed } }
  if (row) await patch('apps', row.id, { last_sync_at: at, config }); else await add('apps', { app, status: 'disconnected', last_sync_at: at, config })
}
