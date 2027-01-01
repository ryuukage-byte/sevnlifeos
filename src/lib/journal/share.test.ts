import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
const net = vi.hoisted(() => ({ online: true }))
vi.mock('../supabase', () => ({ supabase: {} }))
vi.mock('../sync', async () => { const { db } = await import('../db'); return { syncNow: async () => { if (!net.online) throw new Error('offline'); await db.outbox.clear() } } })
import { add, all } from '../db'
import { createShare, revokeShare, sharesOf } from './share'
it('tautan: hanya yang disahkan, tercatat di audit, dan pencabutan jujur saat luring', async () => {
  const j = await add('journals', { date: '2027-01-01', narrative: 'Cerah.', key_events: [], reflections: [], open_questions: [], engine: 'local', edited: false, approved_at: null })
  await expect(createShare(j, 'Cerah.', 7)).rejects.toThrow('Sahkan'); await expect(createShare({ ...j, approved_at: 'x', is_demo: true }, 'Cerah.', 7)).rejects.toThrow('contoh')
  const { share, live } = await createShare({ ...j, approved_at: 'x' }, 'Cerah.', 7)
  expect(live).toBe(true); expect(share.token.length).toBeGreaterThanOrEqual(32); expect(Date.parse(share.expires_at!) - Date.now()).toBeGreaterThan(6.9 * 864e5)
  net.online = false; expect(await revokeShare(share)).toBe(false); expect((await sharesOf(j.id))[0].revoked_at).toBeTruthy()
  net.online = true; expect(await revokeShare(share)).toBe(true); expect((await all('audit')).map((a) => a.action)).toEqual(expect.arrayContaining(['share', 'revoke']))
})
