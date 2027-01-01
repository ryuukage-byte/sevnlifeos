import { describe, expect, it } from 'vitest'
import type { LifeGoal, Milestone, ShiftType, Task, WorkShift } from './types'
import { backwardPlan, dayCapacity, goalProgress, matchCode, parseRoster } from './planning'
import { addDays, range } from './dates'

const base = { created_at: '2027-01-01T00:00:00Z', updated_at: '', deleted_at: null, is_demo: false }
const task = (id: string, o: Partial<Task> = {}): Task => ({ ...base, id, title: id, domain: 'knowledge', duration_min: 60, priority: 2, energy: 'medium', earliest_date: null, due_date: null, status: 'open', done_at: null, project_id: null, milestone_id: null, goal_id: 'g', ...o })
const ms = (id: string, target_date: string): Milestone => ({ ...base, id, goal_id: 'g', title: id, target_date, done_at: null, sort: 0 })
const types: ShiftType[] = [
  { ...base, id: 'a', code: 'A', label: 'Pagi', start_min: 420, end_min: 960, commute_min: 20, is_off: false },
  { ...base, id: 'n', code: 'N', label: 'Malam', start_min: 1020, end_min: 1980, commute_min: 20, is_off: false },
  { ...base, id: 'o', code: 'O', label: 'Libur', start_min: 0, end_min: 0, commute_min: 0, is_off: true },
]
const flat = (from: string, to: string, n: number) => Object.fromEntries(range(from, to).map((d) => [d, n]))

describe('kapasitas', () => {
  const roster = ['a', 'o', 'n', 'o', 'o'].map((t, k): WorkShift => ({ ...base, id: String(k), date: addDays('2027-01-04', k), shift_type_id: t, note: '' }))
  const c = dayCapacity({ from: '2027-01-04', to: '2027-01-09', roster, shiftTypes: types, routines: [], events: [], settings: { sleep_target_min: 420 } })
  it('hari libur lebih lapang dari hari kerja dan hari pulang shift malam', () => {
    expect(c.minutes['2027-01-05']).toBeGreaterThan(c.minutes['2027-01-04']); expect(c.minutes['2027-01-08']).toBeGreaterThan(c.minutes['2027-01-07'])
  })
  it('hari tanpa roster ditandai', () => expect(c.unknown).toEqual(['2027-01-09']))
})

describe('rencana mundur', () => {
  const from = '2027-01-01', target_date = '2027-01-30', capacity = flat(from, target_date, 60)
  it('muat: setiap tugas selesai sebelum tonggaknya, tersebar, tidak melampaui kapasitas', () => {
    const tasks = [task('a', { milestone_id: 'm1', duration_min: 180 }), task('b', { milestone_id: 'm1' }), task('c', { duration_min: 240 })]
    const p = backwardPlan({ from, target_date, milestones: [ms('m1', '2027-01-15')], projects: [], tasks, capacity })
    expect(p.verdict).toBe('fits'); expect(p.shortfall).toBe(0)
    const [a, b, c] = p.ranges
    expect(b.due_date <= '2027-01-15' && a.due_date <= b.due_date).toBe(true); expect(c.due_date <= target_date).toBe(true)
    for (const r of p.ranges) { expect(r.earliest_date >= from && r.earliest_date <= r.due_date).toBe(true); expect(range(r.earliest_date, r.due_date).length * 60).toBeGreaterThanOrEqual(r.minutes) }
    expect(range(c.earliest_date, c.due_date).length).toBeGreaterThan(5)
  })
  it('tidak muat: menyebut kurangnya dan target yang lebih masuk akal', () => {
    const p = backwardPlan({ from, target_date, milestones: [], projects: [], tasks: [task('a', { duration_min: 2400 })], capacity })
    expect(p).toMatchObject({ verdict: 'over', needed: 2400, available: 1800, shortfall: 600 }); expect(p.suggested_target! > target_date).toBe(true)
  })
  it('tonggak yang terlalu dekat ketahuan walau total waktunya cukup', () => {
    const p = backwardPlan({ from, target_date, milestones: [ms('m', '2027-01-02')], projects: [], tasks: [task('a', { milestone_id: 'm', duration_min: 300 })], capacity })
    expect(p.verdict).toBe('over'); expect(p.shortfall).toBe(180)
  })
  it('tidak muat: tugas dengan batas terdekat tetap kebagian waktu dulu', () => {
    const p = backwardPlan({ from, target_date, milestones: [ms('m', '2027-01-10')], projects: [], tasks: [task('a', { milestone_id: 'm', duration_min: 300 }), task('b', { duration_min: 3000 })], capacity })
    expect(p.ranges.map((r) => [r.task.id, r.lacking])).toEqual([['a', 0], ['b', 1500]]); expect(p.ranges[0].due_date).toBe('2027-01-05')
  })
  it('menghitung sisa saja, dan menolak target yang sudah lewat', () => {
    expect(backwardPlan({ from, target_date, milestones: [], projects: [], tasks: [task('a', { duration_min: 300 })], done: { a: 240 }, capacity }).needed).toBe(60)
    expect(backwardPlan({ from, target_date: '2026-12-01', milestones: [], projects: [], tasks: [task('a')], capacity }).verdict).toBe('past')
    expect(backwardPlan({ from, target_date, milestones: [], projects: [], tasks: [], capacity }).verdict).toBe('empty')
  })
})

it('kemajuan tidak dikarang', () => {
  const g = { ...base, target_value: null, current_value: null, unit: '' } as LifeGoal
  expect(goalProgress(g, [], [])).toBeNull()
  expect(goalProgress(g, [ms('m', '2027-01-02')], [task('a', { status: 'done' })])!.ratio).toBe(0.5)
  expect(goalProgress({ ...g, target_value: 180, current_value: 90 }, [], [])!.ratio).toBe(0.5)
})

describe('impor roster', () => {
  const ok = [{ date: '2027-01-01', code: 'A' }, { date: '2027-01-02', code: 'B' }, { date: '2027-01-03', code: '休' }]
  it.each([
    '1 A\n2 B\n3 休', '{"2027-01-01":"A","2027-01-02":"B","2027-01-03":"休"}', 'tanggal,kode\n2027-01-01,A\n2027-01-02,B\n2027-01-03,休',
    '1/1(金) A\n1/2(土) B\n1/3(日) 休', '1日A\n2日B\n3日休', '[{"date":"2027-01-01","code":"A"},{"date":"2027-01-02","code":"B"},{"date":"2027-01-03","code":"休"}]', '1:A\n2:B\n３：休',
  ])('%s', (t) => expect(parseRoster(t, '2027-01')).toEqual({ rows: ok, errors: [] }))
  it('satu baris sebulan penuh', () => expect(parseRoster(Array(28).fill('A').join(' '), '2027-02').rows).toHaveLength(28))
  it('baris rusak dilaporkan', () => expect(parseRoster('1 A\n31 B\nhalo', '2027-02').errors).toEqual(['31 B', 'halo']))
  it('kode libur dikenali, kode asing tidak ditebak', () => { expect(matchCode('休', types)?.id).toBe('o'); expect(matchCode('a', types)?.id).toBe('a'); expect(matchCode('Z', types)).toBeUndefined() })
})
