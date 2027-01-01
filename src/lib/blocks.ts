import type { BlockStatus, ScheduleBlock } from './types'
import { add, patch, table } from './db'
/** Ubah status satu blok. Mengembalikan fungsi untuk mengurungkan. */
export async function setStatus(b: ScheduleBlock, status: BlockStatus) {
  const before = { status: b.status, moved_to_date: b.moved_to_date }
  await patch('blocks', b.id, { status })
  return () => patch('blocks', b.id, before)
}
/** Pindahkan: blok asal tetap tercatat sebagai 'moved', salinannya direncanakan di waktu baru. */
export async function moveBlock(b: ScheduleBlock, date: string, start_min: number) {
  await patch('blocks', b.id, { status: 'moved', moved_to_date: date })
  const { id: _i, created_at: _c, updated_at: _u, ...rest } = b
  const copy = await add('blocks', { ...rest, date, start_min, end_min: start_min + (b.end_min - b.start_min), status: 'planned', locked: true, moved_to_date: null })
  return async () => { await patch('blocks', b.id, { status: b.status, moved_to_date: null }); await patch('blocks', copy.id, { deleted_at: new Date().toISOString() }) }
}
export const taskOf = async (b: ScheduleBlock) => (b.kind === 'task' && b.source_id ? table('tasks').get(b.source_id) : undefined)
/** Rencana yang waktunya sudah lewat dan belum dijawab. Aplikasi bertanya, tidak pernah menebak. */
export const unanswered = (blocks: ScheduleBlock[], today: string, now: number) =>
  blocks.filter((b) => b.status === 'planned' && (b.date < today || (b.date === today && b.end_min <= now)))
