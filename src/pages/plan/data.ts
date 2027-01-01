import { add, between, patch, remove, restore, table, type TableName } from '@/lib/db'
import { dropPlanned } from '@/lib/scheduler'
import type { GoalStatus, ScheduleBlock, ShiftType, Task, WorkShift } from '@/lib/types'
import { addDays } from '@/lib/dates'

export const GOAL_STATUS: Record<GoalStatus, string> = { active: 'Berjalan', paused: 'Jeda', done: 'Selesai', dropped: 'Dilepas' }
export const PRIORITY: Record<Task['priority'], string> = { 1: 'Penting', 2: 'Biasa', 3: 'Kalau sempat' }
export const ENERGY: Record<Task['energy'], string> = { low: 'Ringan', medium: 'Sedang', high: 'Berat' }

/** Hapus beberapa baris beserta jahitan yang belum dijalani. Mengembalikan fungsi untuk mengurungkan. */
export async function removeAll(items: [TableName, string][]) {
  for (const [k, id] of items) await remove(k, id)
  const back = await dropPlanned(items.map(([, id]) => id))
  return () => void (async () => { for (const [k, id] of items) await restore(k, id); await back() })()
}
export async function finishTask(t: Task) {
  const open = t.status === 'open'
  await patch('tasks', t.id, { status: open ? 'done' : 'open', done_at: open ? new Date().toISOString() : null })
  return () => void patch('tasks', t.id, { status: t.status, done_at: t.done_at })
}
/** Satu tanggal, satu shift. null = kosongkan. Mengembalikan fungsi untuk mengurungkan. */
export async function setShift(date: string, type: string | null) {
  const rows = await between('work_shifts', date, date)
  if (type && rows.length === 1) { const r = rows[0]; await patch('work_shifts', r.id, { shift_type_id: type }); return () => patch('work_shifts', r.id, { shift_type_id: r.shift_type_id }) }
  for (const r of rows) await remove('work_shifts', r.id)
  const demo = type ? !!(await table('shift_types').get(type))?.is_demo : false
  const made = type ? await add('work_shifts', { date, shift_type_id: type, note: '', is_demo: demo }) : null
  return async () => { if (made) await remove('work_shifts', made.id); for (const r of rows) await restore('work_shifts', r.id) }
}
/** Kain satu hari; bila belum disusun, shift dari jadwal kerja tetap terlihat sebagai jahitan. */
export function clothOf(date: string, blocks: ScheduleBlock[], roster: WorkShift[], types: ShiftType[]): ScheduleBlock[] {
  const mine = blocks.filter((b) => b.date === date), w = roster.find((r) => r.date === date), t = types.find((x) => x.id === w?.shift_type_id)
  return !w || !t || t.is_off || mine.some((b) => b.kind === 'shift') ? mine : [...mine, shiftBlock(date, t)]
}
export const shiftBlock = (date: string, t: ShiftType): ScheduleBlock => ({ id: `roster-${date}`, created_at: '', updated_at: '', deleted_at: null, is_demo: false, date, start_min: t.start_min, end_min: t.end_min, title: t.label, domain: 'career', kind: 'shift', status: 'planned', source_id: null, locked: false, moved_to_date: null, note: '' })
export const nextMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number), d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
/** Nama hari relatif untuk kalimat. */
export const relDay = (d: string, t0: string, f: (s: string) => string) => (d === t0 ? 'hari ini' : d === addDays(t0, 1) ? 'besok' : f(d))
