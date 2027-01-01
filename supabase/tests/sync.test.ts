import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'

// Server tiruan: LWW seperti trigger core.sync_row, plus FK dan kunci unik yang dipakai sync.ts.
const h = vi.hoisted(() => ({ tables: new Map<string, Map<string, Record<string, any>>>(), pushes: [] as string[], clock: 0 }))
vi.mock('../../src/lib/supabase', () => {
  const FK: Record<string, [string, string][]> = {
    'planning.tasks': [['goal_id', 'planning.life_goals']], 'planning.milestones': [['goal_id', 'planning.life_goals']],
    'finance.transactions': [['receipt_id', 'finance.receipts']],
  }
  const from = (schema: string) => (name: string) => {
    const t = `${schema}.${name}`, rows = h.tables.get(t) ?? h.tables.set(t, new Map()).get(t)!
    return {
      upsert: (b: any, { onConflict: key }: any) => ({ select: async () => {
        h.pushes.push(t)
        for (const [col, p] of FK[t] ?? []) if (b[col] && !h.tables.get(p)?.has(b[col])) return { data: null, error: { code: '23503', message: 'fk' } }
        if (b.event_id && [...rows.values()].some((r) => r.event_id === b.event_id && r.id !== b.id)) return { data: null, error: { code: '23505', message: 'unik' } }
        const old = rows.get(b[key])
        if (old && b.updated_at < old.updated_at) return { data: [], error: null }
        rows.set(b[key], { ...b, synced_at: new Date(Date.now() + h.clock++).toISOString() }); return { data: [{}], error: null }
      } }),
      select: () => ({
        eq: (k: string, v: string) => ({ maybeSingle: async () => ({ data: [...rows.values()].find((r) => r[k] === v) ?? null, error: null }) }),
        gt: (_: string, v: string) => ({ order: () => ({ limit: async () => ({ data: [...rows.values()].filter((r) => r.synced_at > v).sort((a, b) => (a.synced_at < b.synced_at ? -1 : 1)), error: null }) }) }),
      }),
    }
  }
  return { supabase: { auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) }, schema: (s: string) => ({ from: from(s) }) } }
})
import { add, db, patch, saveSettings, table, type TableName } from '../../src/lib/db'
import { syncNow } from '../../src/lib/sync'

const server = (t: string) => [...(h.tables.get(t)?.values() ?? [])]
const put = (k: TableName, row: object) => add(k, row as never) as Promise<any>
beforeEach(async () => { h.tables.clear(); h.pushes = []; await Promise.all(db.tables.map((t) => t.clear())) })

test('struk dikirim sebelum transaksi yang menunjuknya; antrean kosong', async () => {
  const r = await put('receipts', { merchant: 'Toko', blob: null }); await put('transactions', { receipt_id: r.id })
  expect(await syncNow()).toMatchObject({ pushed: 2, failed: 0, error: '' })
  expect(h.pushes.filter((p) => p.startsWith('finance'))).toEqual(['finance.receipts', 'finance.transactions'])
  expect(server('finance.receipts')[0]).not.toHaveProperty('blob')
  expect(await db.outbox.count()).toBe(0)
})
test('kaitan ke data contoh dilepas bila opsional, dilaporkan bila wajib', async () => {
  const g = await put('goals', { title: 'contoh', is_demo: true })
  await put('tasks', { title: 'asli', goal_id: g.id }); await put('milestones', { title: 'asli', goal_id: g.id })
  const r = await syncNow()
  expect(r).toMatchObject({ pushed: 1, failed: 1 }); expect(r.error).toContain('data contoh')
  expect(server('planning.life_goals')).toEqual([]); expect(server('planning.tasks')[0].goal_id).toBeNull()
  expect((await table('tasks').toArray())[0].goal_id).toBe(g.id)
})
test('tulisan basi: versi server dipakai, tidak berbeda diam-diam', async () => {
  const e = await put('habits', { title: 'lama' }); await syncNow()
  h.tables.get('tracking.habits')!.set(e.id, { ...server('tracking.habits')[0], title: 'server', updated_at: '2999-01-01T00:00:00Z', synced_at: '2000-01-01T00:00:00Z' })
  await patch('habits', e.id, { title: 'jam tertinggal' })
  expect((await syncNow()).failed).toBe(0)
  expect((await table('habits').get(e.id))!.title).toBe('server')
})
test('kejadian yang sama dari perangkat lain tidak menyumbat antrean', async () => {
  h.tables.set('integration.integration_events', new Map([['r1', { id: 'r1', event_id: 'e1', updated_at: '2027-01-01T00:00:00Z', synced_at: '2027-01-01T00:00:00Z' }]]))
  await put('int_events', { event_id: 'e1' })
  expect((await syncNow()).failed).toBe(0)
  expect((await table('int_events').toArray()).map((r) => r.id)).toEqual(['r1'])
})
test('settings bolak-balik: id me di lokal, user_id di server', async () => {
  await saveSettings({ city: 'Shimada' }); await syncNow()
  expect(server('core.user_settings')[0]).toMatchObject({ user_id: 'u1', city: 'Shimada' }); expect(server('core.user_settings')[0]).not.toHaveProperty('id')
  await table('settings').clear(); await db.meta.delete('cursor:settings'); await syncNow()
  expect((await table('settings').get('me'))!.city).toBe('Shimada')
})
