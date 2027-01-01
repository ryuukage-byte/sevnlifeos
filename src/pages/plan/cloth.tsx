import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LifeGoal, Milestone } from '@/lib/types'
import { addDays, diffDays, monthEnd, monthOf, parse, range, shortDate, weekday } from '@/lib/dates'
import { positionOf } from '@/lib/planning'

const pc = (n: number) => `${n * 100}%`
/** Jarum tegak: hari ini, menembus gulungan dari atas ke bawah. */
const UprightNeedle = ({ at, label }: { at: number; label: string }) => (
  <svg className="pointer-events-none absolute -bottom-3 -top-3 z-[3] w-4 -translate-x-1/2 overflow-visible" style={{ left: pc(at), height: 'calc(100% + 24px)' }} role="img" aria-label={label}>
    <line x1="8" x2="8" y1="0" y2="100%" stroke="var(--ground)" strokeWidth="5" /><line x1="8" x2="8" y1="0" y2="100%" stroke="var(--ink)" strokeWidth="2.5" />
    <path d="M8 0L5.2 20Q5 28 8 36Q11 28 10.8 20z" fill="var(--ink)" stroke="var(--ground)" />
  </svg>
)
/**
 * Satu tujuan = satu gulungan kain dari tanggal mulai sampai target. Panjang yang tercelup = kemajuan nyata,
 * jahitan tegak = tonggak, jarum = hari ini. Jarum di depan celupan berarti waktu berjalan lebih cepat dari kemajuan.
 */
export function GoalBolt({ goal: g, ratio, milestones = [], today, numbered, className = 'h-12' }: { goal: LifeGoal; ratio: number | null; milestones?: Milestone[]; today: string; numbered?: boolean; className?: string }) {
  const r = ratio ?? 0, tags: { at: number; text: string }[] = []
  if (numbered) milestones.forEach((m, k) => { const at = positionOf(m.target_date, g.start_date, g.target_date), l = tags[tags.length - 1]; if (l && at - l.at < 0.07) l.text += `, ${k + 1}`; else tags.push({ at, text: String(k + 1) }) })
  return (
    <div className={`relative ${numbered ? 'mt-9' : 'mt-3'} mb-3`}>
      {tags.map((t) => <span key={t.text} aria-hidden className="absolute -top-8 -translate-x-1/2 text-[13px] font-bold" style={{ left: pc(Math.min(0.98, t.at)) }}>{t.text}</span>)}
      <div className={`cl relative overflow-hidden ${className}`} data-domain={g.domain} data-status={g.status === 'dropped' ? 'missed' : 'planned'} role="img" aria-label={`${g.title}: ${ratio === null ? 'kemajuan belum bisa dihitung' : `tercelup ${Math.round(r * 100)} persen`}`}>
        {r > 0 && <i className="cl absolute inset-y-0 left-0 block" data-domain={g.domain} data-status="done" style={{ width: pc(r) }} />}
        {milestones.map((m) => { const at = positionOf(m.target_date, g.start_date, g.target_date); return <i key={m.id} className={`absolute inset-y-0 block border-l-[3px] ${m.done_at ? 'border-solid' : 'border-dashed'}`} style={{ left: `min(calc(100% - 3px), ${pc(at)})`, borderColor: at < r ? 'var(--thread)' : 'var(--ink)' }} /> })}
      </div>
      {today >= g.start_date && today <= g.target_date && <UprightNeedle at={positionOf(today, g.start_date, g.target_date)} label={`Hari ini, ${shortDate(today)}`} />}
    </div>
  )
}

export interface BoltMark { id: string; goal: LifeGoal; title: string; date: string; done: boolean }
/** Gulungan panjang berdiri: satu lajur per tujuan, bulan dari atas ke bawah, tonggak ditarik keluar dengan benang. */
export function LongBolt({ from, to, goals, marks, today, px }: { from: string; to: string; goals: { goal: LifeGoal; ratio: number | null }[]; marks: BoltMark[]; today: string; /** piksel per hari */ px: number }) {
  const days = diffDays(from, to) + 1, h = days * px, w = Math.min(34, Math.floor(132 / Math.max(1, goals.length)) - 3), band = goals.length * (w + 3) - 3
  const y = (d: string) => Math.min(h, Math.max(0, (diffDays(from, d) + 0.5) * px))
  let last = -Infinity
  const labels = [...marks].filter((m) => m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date)).map((m) => { const at = y(m.date); last = Math.max(at - 11, last + 50); return { ...m, at, top: last } })
  const months = [...new Set(range(from, to).map(monthOf))]
  return (
    <div className="relative" style={{ height: Math.max(h, last + 50) + 12 }}>
      {months.map((m) => <div key={m} className="absolute left-0 border-t border-line" style={{ top: diffDays(from, `${m}-01`) * px, width: 44 + band }}><span className="text-[13px] text-ink2">{new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(parse(`${m}-01`))}</span></div>)}
      <div className="bolt absolute" style={{ left: 44, width: band, height: h }}>
        {goals.map(({ goal: g, ratio }, k) => {
          const a = y(g.start_date < from ? from : g.start_date), z = g.target_date > to ? h : y(g.target_date)
          // Ujung celupan berada pada posisi kemajuan di sepanjang umur tujuan, lalu dipotong ke rentang yang tampak.
          const dye = y(addDays(g.start_date, Math.round(diffDays(g.start_date, g.target_date) * (ratio ?? 0))))
          return <Link key={g.id} to={`/rencana/tujuan/${g.id}`} aria-label={`${k + 1}. ${g.title}`} className="cl absolute block overflow-hidden" data-domain={g.domain} data-status="planned" style={{ left: k * (w + 3), width: w, top: a, height: Math.max(6, z - a) }}>
            {ratio !== null && dye > a && <i className="cl absolute inset-x-0 top-0 block" data-domain={g.domain} data-status="done" style={{ height: dye - a }} />}
          </Link>
        })}
        <div className="fringe absolute inset-x-0 top-full" />
      </div>
      <svg className="pointer-events-none absolute left-0 top-0 h-full w-full overflow-visible" aria-hidden>
        {labels.map((m) => { const k = goals.findIndex((g) => g.goal.id === m.goal.id), x = 44 + k * (w + 3); return <g key={m.id} stroke="var(--ink)" fill="none"><line x1={x} x2={x + w} y1={m.at} y2={m.at} strokeWidth="5" stroke="var(--ground)" /><line x1={x} x2={x + w} y1={m.at} y2={m.at} strokeWidth="2.5" strokeDasharray={m.done ? undefined : '5 3'} /><path d={`M${x + w} ${m.at}H${44 + band + 4}L${44 + band + 16} ${m.top + 11}`} strokeWidth="1" /></g> })}
        {today >= from && today <= to && <g><line x1="40" x2={44 + band + 4} y1={y(today)} y2={y(today)} stroke="var(--ink)" strokeWidth="2.5" /><line x1="40" x2={44 + band + 4} y1={y(today)} y2={y(today)} stroke="var(--raw)" strokeDasharray="6 5" /><path d={`M${44 + band + 14} ${y(today)}l-22 -3v6z`} fill="var(--ink)" stroke="var(--ground)" /></g>}
      </svg>
      <ul>{labels.map((m) => <li key={m.id} className="absolute right-0" style={{ top: m.top, left: 44 + band + 20 }}><Link to={`/rencana/tujuan/${m.goal.id}`} className="block"><span className="block truncate text-[14px] leading-[22px] font-bold">{m.title}</span><span className="block truncate text-[13px] leading-tight text-ink2">{shortDate(m.date)}{m.done ? ', tercapai' : ''}</span></Link></li>)}</ul>
    </div>
  )
}

/** Bulan: tujuh lajur, Senin lebih dulu. */
export function MonthGrid({ month, children }: { month: string; children: (date: string) => ReactNode }) {
  const first = `${month}-01`
  return <div className="grid grid-cols-7 gap-1">
    {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => <span key={d} className="pb-1 text-center text-[13px] text-ink2">{d}</span>)}
    {Array.from({ length: (weekday(first) + 6) % 7 }, (_, k) => <span key={k} />)}
    {range(first, monthEnd(month)).map(children)}
  </div>
}
export function Stepper({ label, onPrev, onNext, unit }: { label: string; onPrev: () => void; onNext: () => void; unit: string }) {
  const b = 'grid h-11 w-11 place-items-center text-2xl text-ink2'
  return <div className="mb-3 flex items-center justify-between"><button className={`${b} -ml-3`} aria-label={`${unit} sebelumnya`} onClick={onPrev}>‹</button><h2 aria-live="polite">{label}</h2><button className={`${b} -mr-3`} aria-label={`${unit} berikutnya`} onClick={onNext}>›</button></div>
}
