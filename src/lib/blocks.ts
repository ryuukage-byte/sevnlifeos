import type { BlockStatus, ScheduleBlock } from './types'
import { add, patch, table } from './db'
import { DAY, diffDays } from './dates'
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
/** Jam yang diketik → menit blok. Tidur pukul 00.30 tersimpan sebagai 1470: jam yang sama harus tetap jatuh di malam itu, bukan malam sebelumnya. */
export const keepDay = (b: Pick<ScheduleBlock, 'kind' | 'start_min'>, typed: number) =>
  (b.start_min >= DAY || (b.kind === 'sleep' && b.start_min >= 1080)) && typed < 720 ? typed + DAY : typed
/** Sudah selesai? Shift malam kemarin yang berakhir pukul 09.00 belum selesai pada pukul 02.00. */
export const hasEnded = (b: Pick<ScheduleBlock, 'date' | 'end_min'>, today: string, now: number) => b.end_min <= now + diffDays(b.date, today) * DAY
/** Rencana yang waktunya sudah lewat dan belum dijawab. Aplikasi bertanya, tidak pernah menebak. */
export const unanswered = (blocks: ScheduleBlock[], today: string, now: number) =>
  blocks.filter((b) => b.status === 'planned' && hasEnded(b, today, now))
