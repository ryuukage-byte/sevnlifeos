import { dur } from '../dates'
import { money } from '../domains'
import type { Report } from '../finance'
import type { goalProgress, habitUse, learning, plannedVsLived, sleep, workouts, writing } from './index'
/** Ringkasan fakta untuk mengisi awal tinjauan. Hanya menyebut yang ada datanya; pengguna bebas mengubahnya. */
export function factSummary(f: {
  plan: ReturnType<typeof plannedVsLived>; learn: ReturnType<typeof learning>; move: ReturnType<typeof workouts>; rest: ReturnType<typeof sleep>
  habits: ReturnType<typeof habitUse>; write: ReturnType<typeof writing>; money: Report; goals: ReturnType<typeof goalProgress>
}): string {
  const out: string[] = [], { plan: p, learn: l } = f
  if (p.done + p.missed) out.push(`Dari ${p.done + p.missed} rencana yang dijawab, ${p.done} dijalani dan ${p.missed} terlewat.${p.unplanned ? ` Ada ${p.unplanned} kejadian di luar rencana.` : ''}`)
  if (l.active) out.push(`Belajar ${l.active} dari ${l.total} hari${l.minutes ? `, total ${dur(l.minutes)}` : ''}.`)
  if (f.move.count) out.push(`Latihan badan ${f.move.count} kali${f.move.minutes ? `, ${dur(f.move.minutes)}` : ''}.`)
  if (f.rest.average !== null) out.push(`Tidur rata-rata ${dur(Math.round(f.rest.average))} dari ${f.rest.nights} catatan.`)
  for (const h of f.habits) if (h.ratio !== null) out.push(`${h.habit.title}: ${h.kept} dari ${h.due} hari.`)
  for (const c of f.money.currencies) out.push(`Uang keluar ${money(c.expense, c.currency)}${c.income ? `, masuk ${money(c.income, c.currency)}` : ''}.`)
  if (f.write.entries) out.push(`Menulis ${f.write.entries} cerita di ${f.write.active} hari.`)
  if (f.goals.reached.length) out.push(`Tonggak tercapai: ${f.goals.reached.map((m) => m.title).join(', ')}.`)
  return out.join('\n')
}
