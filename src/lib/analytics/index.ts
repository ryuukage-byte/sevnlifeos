/**
 * Hitungan progres. Murni: data masuk, angka keluar.
 * Aturan: hanya 'verified' yang dihitung; `null` berarti "belum cukup data", bukan nol.
 */
import { addDays, diffDays, fullDate, iso, monthEnd, monthName, monthOf, parse, range, shortDate, weekday, weekStart } from '../dates'
import { hasEnded } from '../blocks'
import { DOMAIN_IDS } from '../domains'
import type { DailyEntry, DailyJournal, DomainId, Habit, HabitLog, HealthLog, IntegrationEvent, JournalInsight, LearningSession, LifeGoal, Milestone, ScheduleBlock, Transaction } from '../types'

// ---------- periode ----------
export type PeriodKind = 'week' | 'month' | 'quarter'
export interface Period { kind: PeriodKind; from: string; to: string; label: string; prev: string; next: string }
export function periodOf(kind: PeriodKind, date: string): Period {
  if (kind === 'week') {
    const from = weekStart(date), to = addDays(from, 6)
    return { kind, from, to, label: `${shortDate(from)} sampai ${fullDate(to)}`, prev: addDays(from, -7), next: addDays(from, 7) }
  }
  if (kind === 'month') {
    const m = monthOf(date), from = m + '-01', to = monthEnd(m)
    return { kind, from, to, label: monthName(m), prev: addDays(from, -1), next: addDays(to, 1) }
  }
  const d = parse(date), q = Math.floor(d.getMonth() / 3), from = iso(new Date(d.getFullYear(), q * 3, 1)), to = iso(new Date(d.getFullYear(), q * 3 + 3, 0))
  return { kind, from, to, label: `${monthName(monthOf(from)).split(' ')[0]} sampai ${monthName(monthOf(to))}`, prev: addDays(from, -1), next: addDays(to, 1) }
}
/** Hari yang sudah terjadi dalam periode. Hari esok, dan hari sebelum catatan pertama, tidak pernah dihitung sebagai bolong. */
export const elapsedDays = (p: { from: string; to: string }, today: string, firstRecord = '') => range(p.from > firstRecord ? p.from : firstRecord, p.to < today ? p.to : today)

export const ok = (r: { verification: string }) => r.verification === 'verified'
const within = <R extends { date: string }>(rows: R[], days: string[]) => rows.filter((r) => days.length > 0 && r.date >= days[0] && r.date <= days[days.length - 1])
const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)
const avg = (a: number[]) => (a.length ? sum(a) / a.length : 0)

// ---------- rencana dan kenyataan ----------
export interface DomainUse { domain: DomainId; /** menit direncanakan */ planned: number; /** menit rencana yang dijalani */ lived: number; /** menit di luar rencana */ extra: number; missed: number }
export interface PlanUse { domains: DomainUse[]; done: number; missed: number; moved: number; unplanned: number; /** rencana lewat yang belum dijawab */ unanswered: number; /** salat yang tercatat dijalani */ prayers: number; /** menit shift yang dijalani; dipisah karena panjangnya menenggelamkan ranah lain */ shift: number; completion: number | null }
/** Tidur dan perjalanan tidak masuk; tidur punya hitungannya sendiri. Salat dicatat saat dijalani tanpa direncanakan dulu, jadi dihitung terpisah supaya tidak menaikkan persentase. Blok yang dipindah dihitung sekali, di tempat barunya. */
export function plannedVsLived(blocks: ScheduleBlock[], days: string[], today: string, nowMin: number): PlanUse {
  const mine = within(blocks, days)
  const past = mine.filter((b) => b.kind !== 'sleep' && b.kind !== 'prayer' && b.kind !== 'commute' && (b.status !== 'planned' || hasEnded(b, today, nowMin)))
  const by = (s: ScheduleBlock['status']) => past.filter((b) => b.status === s)
  const mins = (rows: ScheduleBlock[], d: DomainId) => sum(rows.filter((b) => b.domain === d && b.kind !== 'shift').map((b) => b.end_min - b.start_min))
  const done = by('done'), missed = by('missed'), open = by('planned'), extra = by('unplanned'), answered = done.length + missed.length
  return {
    domains: DOMAIN_IDS.map((domain) => ({ domain, planned: mins([...done, ...missed, ...open], domain), lived: mins(done, domain), extra: mins(extra, domain), missed: mins(missed, domain) }))
      .filter((d) => d.planned + d.extra > 0).sort((a, b) => b.lived + b.extra - a.lived - a.extra),
    done: done.length, missed: missed.length, moved: by('moved').length, unplanned: extra.length, unanswered: open.length,
    prayers: mine.filter((b) => b.kind === 'prayer' && b.status === 'done').length,
    shift: sum(done.filter((b) => b.kind === 'shift').map((b) => b.end_min - b.start_min)),
    completion: answered >= 5 ? done.length / answered : null,
  }
}

// ---------- belajar, badan, kebiasaan ----------
export interface Consistency { /** tiap hari: terjadi atau tidak */ days: { date: string; on: boolean }[]; active: number; total: number; ratio: number | null }
const MIN_DAYS = 4
export function consistency(dates: Iterable<string>, days: string[]): Consistency {
  const set = new Set(dates), d = days.map((date) => ({ date, on: set.has(date) })), active = d.filter((x) => x.on).length
  return { days: d, active, total: d.length, ratio: d.length >= MIN_DAYS ? active / d.length : null }
}
export function learning(rows: LearningSession[], days: string[]) {
  const mine = within(rows, days).filter(ok), subjects = new Map<string, number>()
  for (const l of mine) subjects.set(l.subject, (subjects.get(l.subject) ?? 0) + l.duration_min)
  return { ...consistency(mine.map((l) => l.date), days), minutes: sum(mine.map((l) => l.duration_min)), items: sum(mine.map((l) => l.items ?? 0)), subjects: [...subjects].sort((a, b) => b[1] - a[1]), untimed: mine.filter((l) => !l.duration_min).length }
}
/** Konsistensi belajar per minggu: hari belajar dari tujuh. Minggu yang belum selesai dibagi hari yang sudah lewat. */
export function weeklyLearning(rows: LearningSession[], days: string[]) {
  const weeks = new Map<string, string[]>()
  for (const d of days) weeks.set(weekStart(d), [...(weeks.get(weekStart(d)) ?? []), d])
  return [...weeks].map(([week, ds]) => { const c = learning(rows, ds); return { week, active: c.active, total: c.total } })
}
export function workouts(rows: HealthLog[], days: string[]) {
  const mine = within(rows, days).filter((h) => ok(h) && h.kind === 'workout')
  return { ...consistency(mine.map((h) => h.date), days), count: mine.length, minutes: sum(mine.map((h) => h.duration_min ?? 0)) }
}
export function sleep(rows: HealthLog[], days: string[], targetMin: number) {
  const perDay = sleepByDay(rows, days), v = [...perDay.values()]
  return { nights: v.length, average: v.length >= 3 ? avg(v) : null, shortest: v.length >= 3 ? Math.min(...v) : null, longest: v.length >= 3 ? Math.max(...v) : null, onTarget: v.filter((m) => m >= targetMin).length, perDay }
}
/** Dua tidur di hari yang sama (setelah shift malam) dijumlahkan. */
function sleepByDay(rows: HealthLog[], days: string[]) {
  const m = new Map<string, number>()
  for (const h of within(rows, days)) if (ok(h) && h.kind === 'sleep' && h.duration_min) m.set(h.date, (m.get(h.date) ?? 0) + h.duration_min)
  return m
}
export interface HabitUse extends Consistency { habit: Habit; /** hari yang memang dijadwalkan */ due: number; kept: number }
/** Penyebut dimulai dari hari kebiasaan itu ada (dibuat atau pertama dicatat), bukan dari awal periode. */
export function habitUse(habits: Habit[], logs: HabitLog[], days: string[]): HabitUse[] {
  return habits.map((habit) => {
    const mine = logs.filter((l) => l.habit_id === habit.id).map((l) => l.date)
    const born = [...mine, iso(new Date(habit.created_at))].sort()[0]
    const due = days.filter((d) => d >= born && (!habit.weekdays.length || habit.weekdays.includes(weekday(d))))
    const c = consistency(mine, due), all = consistency(mine, days)
    return { ...c, days: all.days, habit, due: due.length, kept: c.active }
  }).filter((h) => h.due > 0 && (h.habit.active || h.kept > 0))
}
export function writing(entries: DailyEntry[], journals: DailyJournal[], days: string[]) {
  const mine = within(entries, days)
  return { ...consistency(mine.map((e) => e.date), days), entries: mine.length, approved: within(journals, days).filter((j) => j.approved_at).length }
}
export function social(blocks: ScheduleBlock[], insights: JournalInsight[], days: string[]) {
  const lived = within(blocks, days).filter((b) => b.domain === 'social' && (b.status === 'done' || b.status === 'unplanned'))
  const told = within(insights, days).filter((i) => ok(i) && i.kind === 'social')
  return { ...consistency([...lived, ...told].map((x) => x.date), days), minutes: sum(lived.map((b) => b.end_min - b.start_min)), told: told.length }
}
export function goalProgress(goals: LifeGoal[], milestones: Milestone[], p: { from: string; to: string }, today: string) {
  const due = milestones.filter((m) => m.target_date >= p.from && m.target_date <= p.to)
  const reached = milestones.filter((m) => m.done_at && iso(new Date(m.done_at)) >= p.from && iso(new Date(m.done_at)) <= p.to)
  return {
    due: due.length, dueDone: due.filter((m) => m.done_at).length, reached, late: due.filter((m) => !m.done_at && m.target_date < today),
    goals: goals.filter((g) => g.status === 'active' || (g.status === 'done' && g.updated_at.slice(0, 10) >= p.from)).map((g) => {
      const mine = milestones.filter((m) => m.goal_id === g.id), measured = g.target_value != null && g.target_value !== 0 && g.current_value != null
      const time = Math.min(1, Math.max(0, diffDays(g.start_date, today) / Math.max(1, diffDays(g.start_date, g.target_date))))
      return { goal: g, milestones: mine.length, reached: mine.filter((m) => m.done_at).length, value: measured ? Math.max(0, Math.min(1, g.current_value! / g.target_value!)) : null, time }
    }),
  }
}

// ---------- terjadi bersamaan (BUKAN sebab-akibat) ----------
export interface Together { a: number; b: number; nA: number; nB: number }
export const MIN_GROUP = 5
/** Rata-rata `value` di hari dengan dan tanpa syarat. null bila salah satu kelompok kurang dari lima hari. */
export function together(days: string[], has: (d: string) => boolean | null, value: (d: string) => number): Together | null {
  const A = days.filter((d) => has(d) === true), B = days.filter((d) => has(d) === false)
  return A.length < MIN_GROUP || B.length < MIN_GROUP ? null : { a: avg(A.map(value)), b: avg(B.map(value)), nA: A.length, nB: B.length }
}
export function sleepAndLearning(health: HealthLog[], learn: LearningSession[], days: string[], targetMin: number) {
  const s = sleepByDay(health, days), l = new Map<string, number>()
  for (const r of learn) if (ok(r)) l.set(r.date, (l.get(r.date) ?? 0) + r.duration_min)
  return together(days, (d) => (s.has(d) ? s.get(d)! >= targetMin : null), (d) => l.get(d) ?? 0)
}
export function shiftAndLearning(blocks: ScheduleBlock[], learn: LearningSession[], days: string[]) {
  const work = new Set(blocks.filter((b) => b.kind === 'shift').map((b) => b.date)), known = new Set(blocks.map((b) => b.date)), l = new Map<string, number>()
  for (const r of learn) if (ok(r)) l.set(r.date, (l.get(r.date) ?? 0) + r.duration_min)
  return work.size ? together(days, (d) => (known.has(d) ? work.has(d) : null), (d) => l.get(d) ?? 0) : null
}

// ---------- dari mana angkanya ----------
export interface Sources { verified: number; imported: number; /** menunggu: TIDAK dihitung */ pending: number; /** perkiraan yang sudah disahkan: dihitung */ estimated: number; /** perkiraan yang masih menunggu */ estimatedPending: number; rejected: number }
type Prov = { date: string; origin: string; verification: string }
export function sources(rows: Prov[], days: string[]): Sources {
  const mine = within(rows, days), v = mine.filter(ok), p = mine.filter((r) => r.verification === 'pending')
  return {
    verified: v.filter((r) => r.origin !== 'imported' && r.origin !== 'estimate').length, imported: v.filter((r) => r.origin === 'imported').length,
    estimated: v.filter((r) => r.origin === 'estimate').length, pending: p.length, estimatedPending: p.filter((r) => r.origin === 'estimate').length,
    rejected: mine.filter((r) => r.verification === 'rejected').length,
  }
}

// ---------- ukuran produk (PRD bagian 11) ----------
export interface Metric { id: string; label: string; value: number | null; unit: 'percent' | 'count' | 'perWeek'; detail: string }
export function productMetrics(f: {
  blocks: ScheduleBlock[]; learning: LearningSession[]; insights: JournalInsight[]; entries: DailyEntry[]; journals: DailyJournal[]; transactions: Transaction[]
  milestones: Milestone[]; events: IntegrationEvent[]; outbox: { tries: number }[]; syncOn: boolean; /** jumlah transaksi berlebih menurut possibleDoubles */ doubles: number
}, days: string[], today: string, nowMin: number): Metric[] {
  const plan = plannedVsLived(f.blocks, days, today, nowMin), answered = plan.done + plan.missed
  const weeks = weeklyLearning(f.learning, days), full = weeks.filter((w) => w.total === 7)
  const ins = within(f.insights, days), w = writing(f.entries, f.journals, days), tx = within(f.transactions, days).filter((t) => t.verification !== 'rejected')
  const ev = f.events.filter((e) => { const d = iso(new Date(e.created_at)); return d >= (days[0] ?? '9') && d <= (days[days.length - 1] ?? '') }), good = ev.filter((e) => e.status === 'applied' || e.status === 'skipped').length, bad = ev.filter((e) => e.status === 'failed').length
  const ai = ins.filter((i) => i.origin === 'ai' && i.verification !== 'pending'), no = ai.filter((i) => i.verification === 'rejected').length
  const aiJ = within(f.journals, days).filter((j) => j.engine === 'ai' && j.approved_at), edited = aiJ.filter((j) => j.edited).length
  const ms = f.milestones.filter((m) => m.target_date >= (days[0] ?? '9') && m.target_date <= (days[days.length - 1] ?? '')), stuck = f.outbox.filter((o) => o.tries > 0).length
  const aiN = ai.length + aiJ.length
  return [
    { id: 'plan', label: 'Rencana yang dijalani', value: plan.completion, unit: 'percent', detail: `${plan.done} dijalani dari ${answered} yang sudah dijawab. ${plan.unanswered} belum dijawab.` },
    { id: 'learning', label: 'Hari belajar per minggu', value: full.length ? avg(full.map((x) => x.active)) : null, unit: 'perWeek', detail: full.length ? `Rata-rata dari ${full.length} minggu penuh.` : 'Perlu satu minggu penuh.' },
    { id: 'verified', label: 'Catatan jurnal yang disahkan', value: ins.length >= 5 ? ins.filter(ok).length / ins.length : null, unit: 'percent', detail: `${ins.filter(ok).length} dari ${ins.length} catatan hasil baca cerita. ${w.approved} jurnal harian disetujui.` },
    { id: 'writing', label: 'Hari menulis', value: w.ratio, unit: 'percent', detail: `${w.active} dari ${w.total} hari, ${w.entries} cerita.` },
    { id: 'doubles', label: 'Transaksi yang mungkin dobel', value: tx.length >= 5 ? f.doubles / tx.length : null, unit: 'percent', detail: `${f.doubles} dari ${tx.length} transaksi.` },
    { id: 'sync', label: 'Pengiriman yang berhasil', value: good + bad >= 5 ? good / (good + bad) : null, unit: 'percent', detail: `${good} kejadian dari aplikasi lain masuk, ${bad} gagal. ${f.syncOn ? `${f.outbox.length} perubahan menunggu dikirim ke Supabase${stuck ? `, ${stuck} pernah gagal` : ''}.` : 'Sinkronisasi Supabase belum terhubung.'}` },
    { id: 'milestones', label: 'Tonggak tercapai', value: ms.length ? ms.filter((m) => m.done_at).length / ms.length : null, unit: 'percent', detail: ms.length ? `${ms.filter((m) => m.done_at).length} dari ${ms.length} tonggak bertenggat di periode ini.` : 'Tidak ada tonggak bertenggat di periode ini.' },
    { id: 'ai', label: 'Hasil AI yang dikoreksi', value: aiN >= 5 ? (no + edited) / aiN : null, unit: 'percent', detail: aiN ? `${no} catatan ditolak dan ${edited} jurnal disunting, dari ${aiN} hasil yang sudah kamu periksa.` : 'Belum ada hasil AI yang kamu periksa.' },
  ]
}
