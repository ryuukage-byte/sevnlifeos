import { db, table, TABLES, type TableName } from './db'
import { supabase } from './supabase'

const split = (k: TableName) => TABLES[k].split('.') as [string, string]
/** Lampiran: unggah blob ke bucket privat `private/<user_id>/…`, kirim path-nya saja. */
async function prepare(k: TableName, row: Record<string, unknown>, userId: string) {
  const { blob, ...rest } = row
  if (blob instanceof Blob && !rest.storage_path && supabase) {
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

  // Urutan TABLES mengikuti ketergantungan foreign key.
  const queue = await db.outbox.toArray()
  for (const k of Object.keys(TABLES) as TableName[]) {
    for (const item of queue.filter((q) => q.table === k)) {
      const row = (await table(k).get(item.row_id)) as unknown as Record<string, unknown> | undefined
      if (!row || row.is_demo) { await db.outbox.delete(item.key); continue }
      try {
        const [schema, name] = split(k)
        const { error } = await supabase.schema(schema).from(name)
          .upsert(await prepare(k, row, user.id), { onConflict: k === 'settings' ? 'user_id' : 'id' })
        if (error) throw error
        const cur = await db.outbox.get(item.key)
        if (cur?.queued_at === item.queued_at) await db.outbox.delete(item.key) // berubah lagi selama kirim? biarkan antre
        r.pushed++
      } catch (e) {
        r.failed++; r.error = (e as Error).message
        await db.outbox.update(item.key, { tries: item.tries + 1, error: r.error })
      }
    }
  }
  for (const k of Object.keys(TABLES) as TableName[]) {
    const [schema, name] = split(k)
    const cursorKey = `cursor:${k}`
    let since = ((await db.meta.get(cursorKey))?.value as string) ?? '1970-01-01T00:00:00Z'
    for (;;) {
      // synced_at diisi server, jadi jam perangkat yang meleset tidak membuat baris terlewat.
      const { data, error } = await supabase.schema(schema).from(name).select('*').gt('synced_at', since).order('synced_at').limit(500)
      if (error) { r.error = error.message; break }
      for (const remote of data) {
        const { user_id: _u, synced_at, ...row } = remote
        if (k === 'settings') row.id = 'me'
        const local = (await table(k).get(row.id)) as unknown as Record<string, unknown> | undefined
        if (!local || Date.parse(String(row.updated_at)) > Date.parse(String(local.updated_at))) {
          await db.table(k).put({ ...row, ...(local?.blob ? { blob: local.blob } : {}) }); r.pulled++
        }
        since = synced_at
      }
      await db.meta.put({ key: cursorKey, value: since })
      if (data.length < 500) break
    }
  }
  await db.meta.put({ key: 'last_sync', value: new Date().toISOString() })
  return r
}
