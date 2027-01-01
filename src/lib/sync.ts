import { db, table, TABLES, type TableName } from './db'
import { supabase } from './supabase'

/** Urutan kirim/tarik: induk dulu. `receipts` maju karena transaksi menunjuk struk. */
const ORDER: TableName[] = ['receipts', ...(Object.keys(TABLES) as TableName[]).filter((k) => k !== 'receipts')]
/** Foreign key yang boleh kosong → tabel induknya. */
const OPTIONAL_REFS: Partial<Record<TableName, Record<string, TableName>>> = {
  projects: { goal_id: 'goals', milestone_id: 'milestones' },
  tasks: { project_id: 'projects', milestone_id: 'milestones', goal_id: 'goals' },
  transactions: { account_id: 'accounts', to_account_id: 'accounts', receipt_id: 'receipts' },
  savings: { goal_id: 'goals' },
}
const split = (k: TableName) => TABLES[k].split('.') as [string, string]
/** Lampiran: unggah blob ke bucket privat `private/<user_id>/…`, kirim path-nya saja. */
async function prepare(k: TableName, row: Record<string, unknown>, userId: string) {
  const { blob, ...rest } = row
  // Path milik akun lain (cadangan dipulihkan ke akun baru) tidak bisa dibuka, jadi diunggah ulang.
  if (blob instanceof Blob && !String(rest.storage_path ?? '').startsWith(`${userId}/`) && supabase) {
    const path = `${userId}/${k}/${row.id}`
    const { error } = await supabase.storage.from('private').upload(path, blob, { upsert: true, contentType: blob.type })
    if (error) throw error
    rest.storage_path = path
    await db.table(k).update(row.id as string, { storage_path: path })
  }
  // settings lokal ber-id 'me'; di server kuncinya user_id.
  if (k === 'settings') delete rest.id
  return { ...rest, user_id: userId }
}
type Row = Record<string, unknown>
/** Simpan baris dari server ke lokal. Blob lokal dipertahankan. */
async function store(k: TableName, remote: Row, local: Row | undefined) {
  const { user_id: _u, synced_at: _s, ...row } = remote
  if (k === 'settings') row.id = 'me'
  await db.table(k).put({ ...row, ...(local?.blob ? { blob: local.blob } : {}) })
}
async function push(k: TableName, row: Row, userId: string) {
  const [schema, name] = split(k), key = k === 'settings' ? 'user_id' : 'id'
  const at = supabase!.schema(schema).from(name)
  const body: Row = await prepare(k, row, userId)
  let { data, error } = await at.upsert(body, { onConflict: key }).select(key)
  if (error?.code === '23503') {
    // Induknya tidak ada di server. Bila induk itu data contoh (tak pernah dikirim) atau sudah hilang, lepaskan kaitannya.
    let loosened = false
    for (const [col, parent] of Object.entries(OPTIONAL_REFS[k] ?? {})) {
      if (!body[col]) continue
      const p = await table(parent).get(body[col] as string)
      if (!p || p.is_demo) { body[col] = null; loosened = true }
    }
    if (loosened) ({ data, error } = await at.upsert(body, { onConflict: key }).select(key))
    if (error?.code === '23503') throw new Error('Menempel pada data contoh atau data yang belum terkirim')
  }
  if (error?.code === '23505' && (k === 'int_events' || k === 'id_maps')) {
    // Perangkat lain sudah mencatat kejadian/pemetaan yang sama. Versi server yang berlaku dan datang lewat penarikan.
    await db.table(k).delete(row.id as string)
    return
  }
  if (error) throw error
  if (!data?.length && k !== 'audit') {
    // Server menyimpan versi yang lebih baru (misalnya jam perangkat ini tertinggal). Ambil supaya isi tidak berbeda diam-diam.
    const { data: remote, error: e2 } = await at.select('*').eq(key, body[key] as string).maybeSingle()
    if (e2) throw e2
    const cur = (await table(k).get(row.id as string)) as unknown as Row | undefined
    if (remote && cur?.updated_at === row.updated_at) await store(k, remote, cur)
  }
}
export interface SyncResult { pushed: number; pulled: number; failed: number; error: string }

let running: Promise<SyncResult> | null = null
/** Kirim antrean, lalu tarik perubahan. Yang terbaru (updated_at) menang. Aman dipanggil berulang. */
export const syncNow = () => (running ??= run().finally(() => { running = null }))

async function run(): Promise<SyncResult> {
  const r: SyncResult = { pushed: 0, pulled: 0, failed: 0, error: '' }
  if (!supabase) return { ...r, error: 'Supabase belum disetel' }
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ...r, error: 'Belum masuk' }
  // Jangan campur data dua akun di satu perangkat.
  const owner = (await db.meta.get('owner'))?.value
  if (owner && owner !== user.id) return { ...r, error: 'Perangkat ini menyimpan data akun lain. Ekspor lalu hapus data lokal dulu.' }
  await db.meta.put({ key: 'owner', value: user.id })

  // Perangkat baru: pengaturan yang sudah ada di server menang atas bawaan pabrik di perangkat ini.
  if (!(await db.meta.get('cursor:settings'))) {
    const { data } = await supabase.schema('core').from('user_settings').select('*').eq('user_id', user.id).maybeSingle()
    if (data) { await store('settings', data, undefined); await db.outbox.delete('settings:me') }
  }

  const queue = await db.outbox.toArray()
  for (const k of ORDER) {
    for (const item of queue.filter((q) => q.table === k)) {
      const row = (await table(k).get(item.row_id)) as unknown as Record<string, unknown> | undefined
      if (!row || row.is_demo) { await db.outbox.delete(item.key); continue }
      try {
        await push(k, row, user.id)
        const cur = await db.outbox.get(item.key)
        if (cur?.queued_at === item.queued_at) await db.outbox.delete(item.key) // berubah lagi selama kirim? biarkan antre
        r.pushed++
      } catch (e) {
        r.failed++; r.error = (e as Error).message
        await db.outbox.update(item.key, { tries: item.tries + 1, error: r.error })
      }
    }
  }
  for (const k of ORDER) {
    const [schema, name] = split(k)
    const cursorKey = `cursor:${k}`
    const cursor = (await db.meta.get(cursorKey))?.value as string | undefined
    // Mundur sedikit: tulisan perangkat lain bisa ber-synced_at lebih awal tetapi baru terlihat setelah tarikan terakhir. Tarik ulang tidak berdampak.
    let since = cursor ? new Date(Date.parse(cursor) - 30_000).toISOString() : '1970-01-01T00:00:00Z'
    for (;;) {
      // synced_at diisi server, jadi jam perangkat yang meleset tidak membuat baris terlewat.
      const { data, error } = await supabase.schema(schema).from(name).select('*').gt('synced_at', since).order('synced_at').limit(500)
      if (error) { r.error = error.message; break }
      for (const remote of data) {
        const local = (await table(k).get(k === 'settings' ? 'me' : remote.id)) as unknown as Row | undefined
        if (!local || Date.parse(remote.updated_at) > Date.parse(String(local.updated_at))) { await store(k, remote, local); r.pulled++ }
        since = remote.synced_at
      }
      if (data.length) await db.meta.put({ key: cursorKey, value: since })
      if (data.length < 500) break
    }
  }
  await db.meta.put({ key: 'last_sync', value: new Date().toISOString() })
  return r
}
