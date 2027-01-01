import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, Routine, ScheduleBlock, Task } from './types'
import { acceptProposal, CAP_DAY_OFF, CAP_SHIFT_DAY, DAY_SLEEP, planDay, proposeReschedule, reconcile, stitchDay, stitchWeek, type DayPlan, type DayShift, type Draft, type PlanInput } from './scheduler'
import { add, all, between, db, DEFAULT_SETTINGS, remove } from './db'
import { addDays } from './dates'
import { prayersFor } from './prayer'
import { keepDay, moveBlock, setStatus, unanswered } from './blocks'

const base = { created_at: '2027-01-01T00:00:00Z', updated_at: '', deleted_at: null, is_demo: false }
const A: DayShift = { id: 'wa', label: 'Shift pagi', start_min: 420, end_min: 960, commute_min: 20, is_demo: false }
const N: DayShift = { id: 'wn', label: 'Shift malam', start_min: 1020, end_min: 1980, commute_min: 20, is_demo: false }
const task = (id: string, o: Partial<Task> = {}): Task => ({ ...base, id, title: `T${id}`, domain: 'knowledge', duration_min: 60, priority: 2, energy: 'medium', earliest_date: null, due_date: null, status: 'open', done_at: null, project_id: null, milestone_id: null, goal_id: null, ...o })
const routine = (id: string, o: Partial<Routine> = {}): Routine => ({ ...base, id, title: `R${id}`, domain: 'health', duration_min: 30, weekdays: [], preferred_start_min: null, energy: 'medium', only_days_off: false, active: true, ...o })
const event = (id: string, s: number, e: number): CalendarEvent => ({ ...base, id, title: `E${id}`, domain: 'social', date: '', start_min: s, end_min: e, location: '', note: '' })
const block = (o: Partial<ScheduleBlock>): ScheduleBlock => ({ ...base, id: 'b', date: '2027-01-05', start_min: 600, end_min: 660, title: 'x', domain: 'social', kind: 'event', status: 'planned', source_id: null, locked: true, moved_to_date: null, note: '', ...o })
const input = (o: Partial<PlanInput> = {}): PlanInput => {
  const date = o.date ?? '2027-01-05' // Selasa
  return { date, now: null, shift: null, prevShift: null, nextShift: null, settings: DEFAULT_SETTINGS, events: [], nextEvents: [], prayers: prayersFor(date, DEFAULT_SETTINGS), nextPrayers: prayersFor(addDays(date, 1), DEFAULT_SETTINGS), routines: [], tasks: [], existing: [], prevBlocks: [], nextBlocks: [], deleted: [], taskMinutes: {}, ...o }
}
const get = (p: DayPlan, title: string) => p.drafts.find((d) => d.title === title)!
/** Tidak ada tumpang tindih, kecuali salat di dalam shift atau tidur. */
const noOverlap = (ds: Draft[]) => { for (const a of ds) for (const b of ds) if (a !== b && a.start_min < b.end_min && a.end_min > b.start_min) { const k = [a.kind, b.kind]; expect(k.includes('prayer') && (k.includes('shift') || k.includes('sleep')), `${a.title} x ${b.title}`).toBe(true) } }

describe('planDay', () => {
  it('hari libur: tidur penuh, lima salat di dalam waktunya, tanpa tumpang tindih', () => {
    const i = input({ routines: [routine('1'), routine('2', { preferred_start_min: 1200 })], tasks: [task('1'), task('2', { energy: 'high' })] }), p = planDay(i)
    noOverlap(p.drafts)
    expect(get(p, 'Tidur')).toMatchObject({ start_min: 1380, end_min: 1800 })
    for (const w of i.prayers) { const d = get(p, w.name); expect(d.start_min).toBeGreaterThanOrEqual(w.at_min); expect(d.end_min).toBeLessThanOrEqual(w.end_min) }
    expect(get(p, 'R2').start_min).toBe(1200)
    expect(p.unplaced).toEqual([])
  })
  it('shift malam: tidak tidur malam itu, tidur pindah ke pagi setelah pulang', () => {
    const d1 = planDay(input({ shift: N })); noOverlap(d1.drafts)
    expect(d1.drafts.some((d) => d.kind === 'sleep')).toBe(false)
    expect(d1.drafts.some((d) => d.title === 'Pulang kerja')).toBe(false)
    const d2 = planDay(input({ date: '2027-01-06', prevShift: N, tasks: [task('1', { energy: 'high' })] })); noOverlap(d2.drafts)
    expect(get(d2, 'Pulang dari shift malam')).toMatchObject({ start_min: 540, end_min: 560 })
    const s = get(d2, DAY_SLEEP)
    expect(s.start_min).toBeGreaterThanOrEqual(560)
    // Zuhur dan Asar memotong tidur, jadi tidurnya diperpanjang supaya bersihnya tetap penuh
    const cut = d2.drafts.filter((d) => d.kind === 'prayer' && d.start_min < s.end_min && d.end_min > s.start_min).length * 15
    expect(s.end_min - s.start_min - cut).toBeGreaterThanOrEqual(420)
    expect(get(d2, 'T1').start_min).toBeGreaterThan(s.end_min)
    expect(get(d2, 'Tidur').start_min).toBe(1380)
  })
  it('dua shift malam beruntun: tidur dipendekkan dan diberi tahu', () => {
    const p = planDay(input({ prevShift: N, shift: N })); noOverlap(p.drafts)
    expect(get(p, DAY_SLEEP).end_min).toBeLessThanOrEqual(1020 - 20 - 45)
    expect(p.warnings.some((w) => w.includes('kurang'))).toBe(true)
  })
  it('sebelum shift pagi, tidur maju dan tetap penuh', () => {
    const p = planDay(input({ nextShift: { ...A, start_min: 360 } })), s = get(p, 'Tidur')
    expect(s.end_min).toBeLessThanOrEqual(1440 + 360 - 20 - 45); expect(s.end_min - s.start_min).toBe(420); expect(s.start_min).toBeLessThan(1380)
  })
  it('Jumat: 45 menit saat libur, peringatan saat kena shift', () => {
    const free = planDay(input({ date: '2027-01-08' })), j = get(free, 'Jumat')
    expect(j.end_min - j.start_min).toBe(45); expect(free.warnings).toEqual([]); expect(get(free, 'Zuhur')).toBeUndefined()
    const work = planDay(input({ date: '2027-01-08', shift: A })); noOverlap(work.drafts)
    expect(get(work, 'Jumat')).toBeTruthy(); expect(work.warnings.some((w) => w.startsWith('Jumat') && w.includes('Shift pagi'))).toBe(true)
  })
  it('musim panas: Subuh di tengah tidur tetap di dalam waktunya', () => {
    const i = input({ date: '2027-06-15' }), p = planDay(i), s = get(p, 'Subuh')
    expect(s.start_min).toBeGreaterThanOrEqual(i.prayers[0].at_min); expect(s.end_min).toBeLessThanOrEqual(i.prayers[0].end_min)
  })
  it('kerja berat tidak ditaruh 90 menit setelah shift atau tepat sebelum tidur', () => {
    const p = planDay(input({ shift: A, tasks: [task('1', { energy: 'high' })] })), t = get(p, 'T1')
    expect(t.start_min).toBeGreaterThanOrEqual(960 + 90); expect(t.end_min).toBeLessThanOrEqual(1380 - 60)
  })
  it('kelebihan tugas: dibatasi, sisanya dilaporkan satu per satu', () => {
    const tasks = Array.from({ length: 12 }, (_, k) => task(String(k), { priority: k < 3 ? 1 : 3 }))
    for (const [shift, cap] of [[A, CAP_SHIFT_DAY], [null, CAP_DAY_OFF]] as const) {
      const p = planDay(input({ shift, tasks })); noOverlap(p.drafts)
      const placed = p.drafts.filter((d) => d.kind === 'task')
      expect(placed.reduce((n, d) => n + d.end_min - d.start_min, 0)).toBeLessThanOrEqual(cap)
      expect(placed.length + p.unplaced.length).toBe(12); expect(p.unplaced.every((u) => u.reason)).toBe(true)
      expect(placed.map((d) => d.title)).toContain('T0')
    }
  })
  it('batas waktu didahulukan dari tugas tanpa batas', () => {
    const p = planDay(input({ shift: A, tasks: [task('a', { duration_min: 55, priority: 1 }), task('b', { duration_min: 100, priority: 3, due_date: '2027-01-05' })] }))
    expect(get(p, 'Tb')).toBeTruthy(); expect(p.unplaced.map((u) => u.source_id)).toEqual(['a'])
  })
  it('blok terkunci dan agenda tidak disentuh dan tidak ditindih', () => {
    const lock = block({ id: 'L', start_min: 480, end_min: 700 }), p = planDay(input({ existing: [lock], events: [event('1', 800, 900)], tasks: [task('1'), task('2'), task('3')], routines: [routine('1', { preferred_start_min: 500 })] }))
    expect(p.replaceable).toEqual([]); noOverlap(p.drafts)
    for (const d of p.drafts) expect(d.start_min >= 700 || d.end_min <= 480, d.title).toBe(true)
  })
  it('agenda malam menggeser jam tidur', () => {
    const p = planDay(input({ events: [event('1', 1320, 1430)] })); noOverlap(p.drafts)
    expect(get(p, 'Tidur').start_min).toBeGreaterThanOrEqual(1430); expect(get(p, 'Tidur').end_min - get(p, 'Tidur').start_min).toBeGreaterThanOrEqual(420)
  })
  it('hari ini: tidak menjadwalkan yang sudah lewat, yang sudah mulai dibiarkan', () => {
    const begun = block({ id: 'x', kind: 'task', source_id: '1', locked: false, start_min: 850, end_min: 910 })
    const p = planDay(input({ now: 870, existing: [begun], tasks: [task('1'), task('2')] }))
    expect(p.replaceable).toEqual([]); for (const d of p.drafts) expect(d.start_min, d.title).toBeGreaterThanOrEqual(870)
    expect(get(p, 'T1')).toBeUndefined(); expect(get(p, 'T2').start_min).toBeGreaterThanOrEqual(920)
  })
  it('yang sudah selesai, terlewat, dipindah, atau dihapus pengguna tidak muncul lagi', () => {
    const b = (id: string, status: ScheduleBlock['status']) => block({ id, kind: 'task', source_id: id, status, locked: false })
    const p = planDay(input({ tasks: ['1', '2', '3', '4', '5'].map((x) => task(x)), existing: [b('1', 'done'), b('2', 'missed'), b('3', 'moved')], deleted: [b('4', 'planned')] }))
    expect(p.drafts.filter((d) => d.kind === 'task').map((d) => d.source_id)).toEqual(['5'])
  })
  it('shift yang tidak jadi dijalani membebaskan harinya', () => {
    const p = planDay(input({ shift: A, existing: [block({ kind: 'shift', title: A.label, status: 'missed', locked: false })] }))
    expect(p.drafts.some((d) => d.kind === 'shift' || d.kind === 'commute')).toBe(false)
  })
  it('tugas panjang dicicil, dan yang mendesak tapi tidak cukup dilaporkan kurangnya', () => {
    const p = planDay(input({ tasks: [task('1', { duration_min: 300 })] })); expect(get(p, 'T1').end_min - get(p, 'T1').start_min).toBe(120)
    const u = planDay(input({ shift: A, tasks: [task('1', { duration_min: 300, due_date: '2027-01-05' })] })); expect(u.unplaced[0].reason).toContain('kurang')
  })
  it('disusun ulang dengan hasilnya sendiri: tidak ada perubahan', () => {
    const i = input({ shift: A, prevShift: N, tasks: [task('1', { energy: 'low' }), task('2')], routines: [routine('1')], events: [event('1', 1200, 1230)] }), p = planDay(i)
    const rows = p.drafts.map((d, k) => block({ ...d, id: String(k), locked: false })), again = planDay({ ...i, existing: rows })
    expect(reconcile(again.replaceable, again.drafts)).toEqual({ create: [], update: [], drop: [] })
  })
})

describe('stitchDay', () => {
  beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 4, 12, 0) }); await db.delete(); await db.open() })
  afterEach(() => vi.useRealTimers())
  const D = '2027-01-05'
  const seed = async () => {
    const n = await add('shift_types', { code: 'N', label: 'Shift malam', start_min: 1020, end_min: 1980, commute_min: 20, is_off: false })
    await add('work_shifts', { date: '2027-01-06', shift_type_id: n.id, note: '' })
    const { id: _a, ...t } = task('1'), { id: _b, ...r } = routine('1')
    await add('tasks', t); await add('routines', r)
  }
  it('idempoten, termasuk dua panggilan bersamaan', async () => {
    await seed(); const [x, y] = await Promise.all([stitchDay(D), stitchDay(D)])
    expect(x.added).toBeGreaterThan(6); expect(y.added).toBe(0)
    const before = await between('blocks', D, D); await stitchDay(D); expect(await between('blocks', D, D)).toEqual(before)
  })
  it('yang dihapus atau dipindah pengguna tidak kembali', async () => {
    await seed(); await stitchDay(D)
    const bs = await between('blocks', D, D), r = bs.find((b) => b.kind === 'routine')!, t = bs.find((b) => b.kind === 'task')!
    await remove('blocks', r.id); await moveBlock(t, '2027-01-07', 600)
    expect((await stitchDay(D)).added).toBe(0)
    expect((await between('blocks', D, D)).some((b) => b.kind === 'routine')).toBe(false)
    await stitchDay('2027-01-07'); expect((await between('blocks', '2027-01-07', '2027-01-07')).filter((b) => b.kind === 'task')).toHaveLength(1)
  })
  it('roster berubah: blok lama diganti, bukan ditumpuk, dan bisa kembali lagi', async () => {
    await seed(); await stitchDay('2027-01-06')
    const w = (await all('work_shifts'))[0]; await remove('work_shifts', w.id); await stitchDay('2027-01-06')
    expect((await between('blocks', '2027-01-06', '2027-01-06')).some((b) => b.kind === 'shift')).toBe(false)
    await db.table('work_shifts').update(w.id, { deleted_at: null }); await stitchDay('2027-01-06')
    expect((await between('blocks', '2027-01-06', '2027-01-06')).filter((b) => b.kind === 'shift')).toHaveLength(1)
  })
  it('hari lampau tidak disusun', async () => { await seed(); expect((await stitchDay('2027-01-03')).added).toBe(0) })
  it('seminggu: tugas panjang tersebar, tanpa duplikat saat diulang', async () => {
    await seed(); const { id: _, ...t } = task('p', { duration_min: 360, title: 'Panjang' }); await add('tasks', t)
    await stitchWeek('2027-01-04'); const bs = (await all('blocks')).filter((b) => b.title === 'Panjang')
    expect(bs.reduce((n, b) => n + b.end_min - b.start_min, 0)).toBe(360); expect(new Set(bs.map((b) => b.date)).size).toBe(bs.length)
    expect((await stitchWeek('2027-01-04')).added).toBe(0)
  })
  it('tugas terlewat diusulkan lagi, baru dijahit setelah diterima', async () => {
    const { id: _, ...t } = task('1', { due_date: '2027-01-03' }), row = await add('tasks', t)
    const b = await add('blocks', { ...block({ date: '2027-01-03', kind: 'task', source_id: row.id, title: row.title }), id: 'm' }); await setStatus(b, 'missed')
    const n = (await all('blocks')).length, [p] = await proposeReschedule()
    expect(p.date).toBe('2027-01-04'); expect(p.start_min).toBeGreaterThanOrEqual(720); expect((await all('blocks')).length).toBe(n)
    const undo = await acceptProposal(p); expect(await proposeReschedule()).toEqual([])
    await undo(); expect(await proposeReschedule()).toHaveLength(1)
  })
})

describe('blok yang melewati tengah malam', () => {
  it('ditanyakan setelah benar-benar selesai', () => {
    const b = block({ date: '2027-01-04', start_min: 1020, end_min: 1980, kind: 'shift' })
    expect(unanswered([b], '2027-01-05', 539)).toEqual([]); expect(unanswered([b], '2027-01-05', 540)).toEqual([b]); expect(unanswered([b], '2027-01-07', 0)).toEqual([b])
  })
  it('tidur pukul 00.30 tetap di malam yang sama saat jamnya disimpan', () => {
    expect(keepDay({ kind: 'sleep', start_min: 1470 }, 30)).toBe(1470); expect(keepDay({ kind: 'sleep', start_min: 1380 }, 45)).toBe(1485); expect(keepDay({ kind: 'sleep', start_min: 1470 }, 1400)).toBe(1400)
    expect(keepDay({ kind: 'sleep', start_min: 580 }, 600)).toBe(600); expect(keepDay({ kind: 'event', start_min: 600 }, 30)).toBe(30)
  })
})
