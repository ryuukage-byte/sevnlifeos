import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { all, between, db, getSettings, table } from '@/lib/db'
import { addDays, longDate, nowMin, today } from '@/lib/dates'
import type { DomainId } from '@/lib/types'
import { elapsedDays, goalProgress, habitUse, learning, periodOf, plannedVsLived, shiftAndLearning, sleep, sleepAndLearning, social, sources, workouts, writing, type PeriodKind } from '@/lib/analytics'
import { factSummary } from '@/lib/analytics/summary'
import { report } from '@/lib/finance'
import { ofEntries } from '@/lib/journal/store'
import { Choice, Stepper } from '../money/bits'

const KINDS: [string, PeriodKind, string][] = [['minggu', 'week', 'Minggu'], ['bulan', 'month', 'Bulan'], ['triwulan', 'quarter', 'Triwulan']]
/** Periode yang dilihat, disimpan di alamat. */
export function usePeriod() {
  const [sp, setSp] = useSearchParams(), now = useToday()
  const kind = KINDS.find(([k]) => k === sp.get('periode'))?.[1] ?? 'week', q = sp.get('tanggal') ?? '', date = /^\d{4}-\d{2}-\d{2}$/.test(q) && !Number.isNaN(Date.parse(q)) ? q : now
  const period = useMemo(() => periodOf(kind, date), [kind, date])
  const go = (k: PeriodKind, d: string) => setSp({ periode: KINDS.find((x) => x[1] === k)![0], tanggal: d }, { replace: true })
  const nav = <><Choice label="Panjang periode" value={kind} options={KINDS.map(([, k, l]) => [k, l])} onChange={(k) => go(k, date)} />
    <Stepper label={period.label} onPrev={() => go(kind, period.prev)} onNext={() => go(kind, period.next)} nextDisabled={period.next > now} /></>
  return { period, nav, go, today: now }
}
function useToday() {
  const [d, set] = useState(today)
  useEffect(() => { const t = setInterval(() => set(today()), 60_000); return () => clearInterval(t) }, [])
  return d
}
/** Semua yang dibutuhkan halaman progres untuk satu periode, sudah dihitung. */
export function useFacts(p: { from: string; to: string }, now: string) {
  return useLiveQuery(async () => {
    const [blocks, learn, health, txs, entries, journals, read, habits, logs, goals, milestones, reviews, settings] = await Promise.all([
      between('blocks', addDays(p.from, -1), p.to), between('learning', p.from, p.to), between('health', p.from, p.to), between('transactions', p.from, p.to), between('entries', p.from, p.to), between('journals', p.from, p.to), between('insights', p.from, p.to),
      all('habits'), all('habit_logs'), all('goals'), all('milestones'), all('reviews'), getSettings()])
    const first = (await Promise.all((['blocks', 'learning', 'health', 'transactions', 'entries', 'habit_logs'] as const).map((k) => table(k).orderBy('date').filter((r) => !r.deleted_at).first()))).flatMap((r) => (r ? [r.date] : [])).sort()[0] ?? ''
    const insights = ofEntries(read, entries)
    const days = elapsedDays(p, now, first), target = settings.sleep_target_min
    const f = {
      days, first, blocks, settings, entries, journals, insights, txs, milestones, reviews, learnRows: learn,
      plan: plannedVsLived(blocks, days, now, nowMin()), learn: learning(learn, days), move: workouts(health, days), rest: sleep(health, days, target), habits: habitUse(habits, logs, days),
      write: writing(entries, journals, days), social: social(blocks, insights, days), money: report(txs, p.from, p.to), goals: goalProgress(goals, milestones, p, now),
      together: { sleep: sleepAndLearning(health, learn, days, target), shift: shiftAndLearning(blocks, learn, days) },
      sources: { learning: sources(learn, days), health: sources(health, days), money: sources(txs, days), journal: sources(insights, days) },
    }
    return { ...f, summary: factSummary(f) }
  }, [p.from, p.to, now])
}
export type Facts = NonNullable<ReturnType<typeof useFacts>>
export const useOutbox = () => useLiveQuery(() => db.outbox.toArray())

/** Deretan hari: tercelup bila terjadi, polos bila tidak. */
export const DayRow = ({ days, d, label }: { days: { date: string; on: boolean }[]; d: DomainId; label: string }) => (
  <div className={`flex h-8 ${days.length > 45 ? '' : 'gap-px'}`} role="img" aria-label={label}>{days.map((x) => <i key={x.date} title={`${longDate(x.date)}: ${x.on ? 'ya' : 'tidak'}`} className={`min-w-0 flex-1 ${x.on ? 'cl cl-sm' : 'bolt'}`} data-domain={d} data-status={x.on ? 'done' : undefined} />)}</div>
)
export const Short = ({ children }: { children?: ReactNode }) => <span className="text-ink2">{children ?? 'belum cukup data'}</span>
export const pct = (n: number) => `${Math.round(n * 100)}%`
