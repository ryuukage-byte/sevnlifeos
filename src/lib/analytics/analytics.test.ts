import { describe, expect, it } from 'vitest'
import type { Habit, HealthLog, JournalInsight, LearningSession, Milestone, ScheduleBlock } from '../types'
import { report } from '../finance'
import { consistency, elapsedDays, goalProgress, habitUse, learning, periodOf, plannedVsLived, productMetrics, sleep, shiftAndLearning, sleepAndLearning, sources, together, weeklyLearning, workouts, writing } from './index'
import { factSummary } from './summary'
import { range } from '../dates'

const B = { created_at: '2026-05-01T03:00:00Z', updated_at: '', deleted_at: null, is_demo: false }
let n = 0
const blk = (p: Partial<ScheduleBlock>): ScheduleBlock => ({ ...B, id: `b${n++}`, date: '2026-05-04', start_min: 600, end_min: 660, title: '', domain: 'knowledge', kind: 'task', status: 'done', source_id: null, locked: false, moved_to_date: null, note: '', ...p })
const learn = (date: string, duration_min = 30, p: Partial<LearningSession> = {}): LearningSession => ({ ...B, id: `l${n++}`, date, subject: 'N2', duration_min, items: null, source_app: 'lifeos', origin: 'user', verification: 'verified', ...p })
const health = (date: string, kind: HealthLog['kind'], duration_min: number | null, p: Partial<HealthLog> = {}): HealthLog => ({ ...B, id: `h${n++}`, date, kind, title: '', duration_min, value: null, unit: '', origin: 'user', verification: 'verified', ...p })
const week = range('2026-05-04', '2026-05-10')

describe('periode', () => {
  it('minggu mulai Senin', () => expect(periodOf('week', '2026-05-10')).toMatchObject({ from: '2026-05-04', to: '2026-05-10', prev: '2026-04-27', next: '2026-05-11' }))
  it('bulan dan triwulan', () => {
    expect(periodOf('month', '2026-02-11')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', prev: '2026-01-31', next: '2026-03-01' })
    expect(periodOf('quarter', '2026-12-31')).toMatchObject({ from: '2026-10-01', to: '2026-12-31', prev: '2026-09-30', next: '2027-01-01' })
  })
  it('hari esok tidak dihitung', () => { expect(elapsedDays(periodOf('week', '2026-05-06'), '2026-05-06')).toHaveLength(3); expect(elapsedDays(periodOf('week', '2026-05-20'), '2026-05-06')).toHaveLength(0) })
  it('hari sebelum catatan pertama tidak dihitung', () => expect(elapsedDays(periodOf('month', '2026-05-06'), '2026-05-10', '2026-05-08')).toEqual(['2026-05-08', '2026-05-09', '2026-05-10']))
})
describe('rencana dan kenyataan', () => {
  it('memisahkan dijalani, terlewat, tambalan; tidur, perjalanan dan yang belum tiba tidak ikut', () => {
    const r = plannedVsLived([blk({}), blk({ status: 'missed' }), blk({ status: 'moved' }), blk({ status: 'unplanned', domain: 'social' }), blk({ kind: 'sleep' }), blk({ kind: 'commute' }), blk({ kind: 'prayer', domain: 'deen' }), blk({ kind: 'shift', domain: 'career' }), blk({ date: '2026-05-06', status: 'planned', end_min: 700 }), blk({ date: '2026-05-06', status: 'planned', end_min: 1000 })], week, '2026-05-06', 800)
    expect(r).toMatchObject({ done: 2, shift: 60, missed: 1, moved: 1, unplanned: 1, prayers: 1, unanswered: 1, completion: null })
    expect(r.domains.find((d) => d.domain === 'knowledge')).toMatchObject({ planned: 220, lived: 60, missed: 60 })
    expect(r.domains.find((d) => d.domain === 'social')).toMatchObject({ planned: 0, extra: 60 })
  })
  it('persentase muncul setelah lima jawaban', () => expect(plannedVsLived([1, 2, 3, 4].map(() => blk({})).concat(blk({ status: 'missed' })), week, '2026-06-01', 0).completion).toBe(0.8))
})
describe('belajar dan badan', () => {
  it('hanya yang sah dihitung', () => {
    const r = learning([learn('2026-05-04'), learn('2026-05-04', 10), learn('2026-05-05', 99, { verification: 'pending' }), learn('2026-05-06', 0)], week)
    expect(r).toMatchObject({ active: 2, total: 7, minutes: 40, untimed: 1 }); expect(r.ratio).toBeCloseTo(2 / 7)
  })
  it('sampel kecil = null', () => { expect(consistency(['2026-05-04'], range('2026-05-04', '2026-05-06')).ratio).toBeNull(); expect(sleep([health('2026-05-04', 'sleep', 400)], week, 420).average).toBeNull() })
  it('tidur terbagi dijumlahkan', () => {
    const s = sleep([health('2026-05-04', 'sleep', 200), health('2026-05-04', 'sleep', 220), health('2026-05-05', 'sleep', 420), health('2026-05-06', 'sleep', 300)], week, 420)
    expect(s).toMatchObject({ nights: 3, average: 380, onTarget: 2, shortest: 300 })
  })
  it('latihan', () => expect(workouts([health('2026-05-04', 'workout', 30), health('2026-05-04', 'meal', null), health('2026-05-05', 'workout', 20, { verification: 'pending' })], week)).toMatchObject({ count: 1, minutes: 30 }))
  it('per minggu', () => expect(weeklyLearning([learn('2026-05-04'), learn('2026-05-12')], range('2026-05-04', '2026-05-13'))).toEqual([{ week: '2026-05-04', active: 1, total: 7 }, { week: '2026-05-11', active: 1, total: 3 }]))
})
it('kebiasaan: penyebut mengikuti jadwal dan hari lahirnya', () => {
  const h: Habit = { ...B, created_at: '2026-05-06T03:00:00Z', id: 'x', title: 'Baca', domain: 'deen', weekdays: [], active: true }
  const log = (date: string) => ({ ...B, id: date, habit_id: 'x', date })
  expect(habitUse([h], [log('2026-05-07')], week)[0]).toMatchObject({ due: 5, kept: 1 })
  expect(habitUse([h], [log('2026-05-04')], week)[0]).toMatchObject({ due: 7, kept: 1 })
  expect(habitUse([{ ...h, weekdays: [1] }], [log('2026-05-04')], week)[0]).toMatchObject({ due: 1, kept: 1, ratio: null })
})
describe('terjadi bersamaan', () => {
  const days = range('2026-05-01', '2026-05-12')
  it('butuh lima hari di tiap kelompok', () => {
    expect(together(days, (d) => d <= '2026-05-04', () => 1)).toBeNull()
    expect(together(days, (d) => d <= '2026-05-05', (d) => (d <= '2026-05-05' ? 10 : 20))).toEqual({ a: 10, b: 20, nA: 5, nB: 7 })
  })
  it('hari tanpa jadwal sama sekali tidak dianggap libur', () => expect(shiftAndLearning(days.slice(0, 6).map((date) => blk({ date, kind: 'shift' })), [], days)).toBeNull())
  it('hari tanpa catatan tidur tidak dianggap kurang tidur', () => expect(sleepAndLearning(days.slice(0, 9).map((d) => health(d, 'sleep', 450)), [], days, 420)).toBeNull())
})
it('asal data dihitung terpisah', () => {
  const p = (origin: string, verification: string) => ({ date: '2026-05-05', origin, verification })
  expect(sources([p('user', 'verified'), p('ai', 'verified'), p('imported', 'verified'), p('imported', 'pending'), p('estimate', 'pending'), p('estimate', 'verified'), p('ai', 'rejected'), { ...p('user', 'verified'), date: '2026-06-01' }], week))
    .toEqual({ verified: 2, imported: 1, pending: 2, estimated: 1, estimatedPending: 1, rejected: 1 })
})
it('tonggak dalam periode', () => {
  const m = (target_date: string, done_at: string | null): Milestone => ({ ...B, id: target_date, goal_id: 'g', title: target_date, target_date, done_at, sort: 0 })
  const r = goalProgress([], [m('2026-05-05', null), m('2026-05-09', '2026-05-05T03:00:00Z'), m('2026-07-01', null)], { from: week[0], to: week[6] }, '2026-05-06')
  expect(r).toMatchObject({ due: 2, dueDone: 1 }); expect(r.late.map((x) => x.title)).toEqual(['2026-05-05']); expect(r.reached).toHaveLength(1)
})
it('ukuran produk: null sebelum cukup data, koreksi AI dari yang sudah diperiksa', () => {
  const ins = (verification: JournalInsight['verification']): JournalInsight => ({ ...B, id: `i${n++}`, entry_id: '', date: '2026-05-05', kind: 'work', title: '', evidence: '', amount: null, currency: null, duration_min: null, quantity: null, linked_id: null, origin: 'ai', verification })
  const f = { blocks: [], learning: [], entries: [], journals: [], transactions: [], milestones: [], events: [], outbox: [], syncOn: false, doubles: 0, insights: [] as JournalInsight[] }
  expect(productMetrics(f, week, '2026-06-01', 0).filter((m) => m.id !== 'writing' && m.id !== 'learning').every((m) => m.value === null)).toBe(true)
  const r = productMetrics({ ...f, insights: [ins('verified'), ins('verified'), ins('verified'), ins('rejected'), ins('verified'), ins('pending')] }, week, '2026-06-01', 0)
  expect(r.find((m) => m.id === 'ai')!.value).toBe(0.2)
})
it('ringkasan hanya menyebut yang ada', () => {
  const empty = { plan: plannedVsLived([], week, '2026-06-01', 0), learn: learning([], week), move: workouts([], week), rest: sleep([], week, 420), habits: [], write: writing([], [], week), money: report([], week[0], week[6]), goals: goalProgress([], [], { from: week[0], to: week[6] }, '2026-06-01') }
  expect(factSummary(empty)).toBe('')
  expect(factSummary({ ...empty, learn: learning([learn('2026-05-04', 90)], week) })).toBe('Belajar 1 dari 7 hari, total 1 jam 30 mnt.')
})

describe('lewat tengah malam', () => {
  it('shift malam yang masih berjalan belum dianggap belum dijawab', () => {
    const b = [blk({ date: '2026-05-04', start_min: 1020, end_min: 1980, kind: 'shift', status: 'planned' })]
    expect(plannedVsLived(b, ['2026-05-04', '2026-05-05'], '2026-05-05', 120).unanswered).toBe(0)
    expect(plannedVsLived(b, ['2026-05-04', '2026-05-05'], '2026-05-05', 541).unanswered).toBe(1)
  })
})
