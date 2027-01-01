import { StitchReport } from './StitchReport'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { all, between } from '@/lib/db'
import { addDays, hm, longDate, monthEnd, monthName, monthOf, parse, range, shortDate, today, weekStart } from '@/lib/dates'
import { goalProgress, goalTasks } from '@/lib/planning'
import { stitchWeek, type StitchResult } from '@/lib/scheduler'
import { Swatch } from '@/cloth/DayCloth'
import { Btn, Empty, Scrap, Section } from '@/ui'
import { LongBolt, MonthGrid, Stepper } from './cloth'
import { clothOf, nextMonth } from './data'

const SCALES = [['minggu', 'Minggu'], ['bulan', 'Bulan'], ['kuartal', 'Kuartal'], ['tahun', 'Tahun']] as const
type Scale = (typeof SCALES)[number][0]

export default function Horizon() {
  const [sp, setSp] = useSearchParams(), t0 = today()
  const scale: Scale = SCALES.find(([k]) => k === sp.get('skala'))?.[0] ?? 'bulan'
  const at = /^\d{4}-\d{2}-\d{2}$/.test(sp.get('tgl') ?? '') ? sp.get('tgl')! : t0
  const go = (skala: Scale, tgl = at) => setSp({ skala, tgl }, { replace: true })
  return <>
    <div role="group" aria-label="Rentang waktu" className="mb-4 flex gap-6">{SCALES.map(([k, l]) => <button key={k} aria-pressed={scale === k} onClick={() => go(k)} className={`min-h-11 text-[15px] ${scale === k ? 'font-bold underline decoration-2 underline-offset-8' : 'text-ink2'}`}>{l}</button>)}</div>
    {scale === 'minggu' && <Week monday={weekStart(at)} go={(d) => go('minggu', d)} />}
    {scale === 'bulan' && <Month month={monthOf(at)} go={(m) => go('bulan', `${m}-01`)} />}
    {scale === 'kuartal' && <Long key="k" at={at} months={3} go={(d) => go('kuartal', d)} />}
    {scale === 'tahun' && <Long key="t" at={at} months={12} go={(d) => go('tahun', d)} />}
  </>
}
const useDays = (from: string, to: string) => useLiveQuery(async () => {
  const [blocks, roster, types, milestones] = await Promise.all([between('blocks', addDays(from, -1), to), between('work_shifts', addDays(from, -1), to), all('shift_types'), all('milestones')])
  return { blocks, roster, types, milestones, cloth: (d: string) => clothOf(d, blocks, roster, types), shift: (d: string) => types.find((t) => t.id === roster.find((r) => r.date === d)?.shift_type_id) }
}, [from, to])

function Month({ month, go }: { month: string; go: (m: string) => void }) {
  const d = useDays(`${month}-01`, monthEnd(month)), t0 = today()
  if (!d) return null
  const ms = d.milestones.filter((m) => monthOf(m.target_date) === month).sort((a, b) => a.target_date.localeCompare(b.target_date))
  return <>
    <Stepper unit="Bulan" label={monthName(month)} onPrev={() => go(nextMonth(month, -1))} onNext={() => go(nextMonth(month, 1))} />
    <MonthGrid month={month}>{(x) => { const s = d.shift(x), goal = ms.some((m) => m.target_date === x); return (
      <Link key={x} to={`/?hari=${x}`} aria-label={`${longDate(x)}${s ? `, ${s.label}` : ''}${goal ? ', ada tonggak' : ''}`} className="block pb-1">
        <Swatch blocks={d.cloth(x)} yesterday={d.cloth(addDays(x, -1))} className="h-16 md:h-24" label={`Kain ${shortDate(x)}`} />
        <span className={`flex items-baseline justify-between px-1 text-[13px] ${x === t0 ? 'bg-ink font-bold text-ground' : ''}`}><span className={goal ? 'font-bold underline decoration-2 underline-offset-2' : ''}>{Number(x.slice(8))}</span><span className={x === t0 ? '' : 'text-ink2'}>{s?.code.slice(0, 2)}</span></span>
      </Link>) }}</MonthGrid>
    <p className="mt-4 mb-10 text-[14px] text-ink2">Ketuk satu hari untuk membuka kainnya. Huruf di kanan adalah kode shift.</p>
    {ms.length > 0 && <Section title={`Tonggak ${monthName(month)}`}><ul>{ms.map((m) => <li key={m.id}><Link to={`/rencana/tujuan/${m.goal_id}`} className="flex justify-between gap-4 border-b border-line py-3"><span>{m.title}</span><span className="shrink-0 text-ink2">{shortDate(m.target_date)}{m.done_at ? ', tercapai' : ''}</span></Link></li>)}</ul></Section>}
  </>
}

/** Hasil penyusunan ditulis lengkap: yang tidak muat selalu disebut beserta alasannya. */
function Week({ monday, go }: { monday: string; go: (d: string) => void }) {
  const sunday = addDays(monday, 6), d = useDays(monday, sunday), t0 = today()
  const [busy, setBusy] = useState(false), [report, setReport] = useState<{ week: string; r: StitchResult } | null>(null)
  if (!d) return null
  return <>
    <Stepper unit="Minggu" label={`${shortDate(monday)} sampai ${shortDate(sunday)}`} onPrev={() => go(addDays(monday, -7))} onNext={() => go(addDays(monday, 7))} />
    {sunday >= t0 && <div className="mb-6"><Btn tone="line" disabled={busy} onClick={async () => { setBusy(true); try { setReport({ week: monday, r: await stitchWeek(monday) }) } finally { setBusy(false) } }}>{busy ? 'Menyusun' : 'Susun minggu ini'}</Btn></div>}
    {report?.week === monday && <StitchReport r={report.r} />}
    <ul>{range(monday, sunday).map((x) => {
      const bs = d.cloth(x), s = d.shift(x), main = bs.filter((b) => ['task', 'routine', 'event', 'unplanned'].includes(b.kind) && b.status !== 'moved').sort((a, b) => a.start_min - b.start_min)
      return <li key={x}><Link to={`/?hari=${x}`} className="block border-b border-line py-3">
        <span className="flex items-baseline justify-between gap-3"><span className={x === t0 ? 'font-bold underline decoration-2 underline-offset-4' : 'font-bold'}>{longDate(x)}</span><span className="text-[14px] text-ink2">{s ? (s.is_off ? s.label : `${s.label} ${hm(s.start_min)}`) : ''}</span></span>
        <Swatch vertical={false} blocks={bs} yesterday={d.cloth(addDays(x, -1))} className="my-2 h-9" label={`Kain ${longDate(x)}`} />
        <span className="block text-[14px] text-ink2">{main.length ? main.map((b) => `${hm(b.start_min)} ${b.title}`).join(', ') : 'Belum ada kegiatan.'}</span>
      </Link></li>
    })}</ul>
  </>
}

function Long({ at, months, go }: { at: string; months: 3 | 12; go: (d: string) => void }) {
  const t0 = today(), y = at.slice(0, 4), q = Math.floor((Number(at.slice(5, 7)) - 1) / 3), first = months === 12 ? `${y}-01` : `${y}-${String(q * 3 + 1).padStart(2, '0')}`
  const from = `${first}-01`, to = monthEnd(nextMonth(first, months - 1))
  const d = useLiveQuery(async () => ({ goals: await all('goals'), milestones: await all('milestones'), projects: await all('projects'), tasks: await all('tasks') }))
  if (!d) return null
  const goals = d.goals.filter((g) => g.status !== 'dropped' && g.start_date <= to && g.target_date >= from).sort((a, b) => a.target_date.localeCompare(b.target_date))
    .map((goal) => ({ goal, p: goalProgress(goal, d.milestones.filter((m) => m.goal_id === goal.id), goalTasks(goal.id, d.milestones, d.projects, d.tasks)) })).map((x) => ({ ...x, ratio: x.p?.ratio ?? null }))
  const marks = goals.flatMap(({ goal }) => [...d.milestones.filter((m) => m.goal_id === goal.id).map((m) => ({ id: m.id, goal, title: m.title, date: m.target_date, done: !!m.done_at })), { id: `t-${goal.id}`, goal, title: `Target ${goal.title}`, date: goal.target_date, done: goal.status === 'done' }])
  const month = (m: string) => new Intl.DateTimeFormat('id-ID', { month: 'long' }).format(parse(`${m}-01`))
  return <>
    <Stepper unit={months === 12 ? 'Tahun' : 'Kuartal'} label={months === 12 ? y : `${month(first)} sampai ${monthName(nextMonth(first, 2))}`} onPrev={() => go(`${nextMonth(first, -months)}-01`)} onNext={() => go(`${nextMonth(first, months)}-01`)} />
    {goals.length ? <>
      <ol className="mb-6">{goals.map(({ goal: g, p }) => <li key={g.id}><Link to={`/rencana/tujuan/${g.id}`} className="flex min-h-11 items-center gap-3 border-b border-line py-2"><Scrap d={g.domain} className="h-5 w-7" /><span className="min-w-0 flex-1 leading-snug">{g.title}</span><span className="text-[14px] text-ink2">{p ? `${Math.round(p.ratio * 100)}%` : 'belum dihitung'}</span></Link></li>)}</ol>
      <p className="mb-5 text-[14px] text-ink2">Lajur kain berurutan dari kiri, sama dengan daftar di atas. Bagian yang tercelup adalah kemajuan nyata.</p>
      <LongBolt from={from} to={to} goals={goals} marks={marks} today={t0} px={months === 12 ? 2.3 : 7} />
    </> : <Empty action={<Link to="/rencana" className="inline-grid min-h-11 place-items-center bg-ink px-5 font-bold text-ground">Buat tujuan</Link>}>Belum ada tujuan di rentang ini.</Empty>}
  </>
}
