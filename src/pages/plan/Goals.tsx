import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { all, patch } from '@/lib/db'
import { DOMAINS } from '@/lib/domains'
import { diffDays, dur, fullDate, shortDate, today } from '@/lib/dates'
import { goalProgress, goalTasks, positionOf } from '@/lib/planning'
import type { LifeGoal, Milestone, Project, Task } from '@/lib/types'
import { Btn, DomainTag, Empty, Section, useToast } from '@/ui'
import { GoalBolt } from './cloth'
import { GoalSheet, MilestoneSheet, ProjectSheet, TaskSheet } from './forms'
import { GOAL_STATUS } from './data'
import { TaskRow } from './TaskRow'
import Backward from './Backward'

const load = async () => { const [goals, milestones, projects, tasks] = await Promise.all([all('goals'), all('milestones'), all('projects'), all('tasks')]); return { goals, projects, tasks, milestones: milestones.sort((a, b) => a.target_date.localeCompare(b.target_date) || a.sort - b.sort) } }
const pct = (n: number) => `${Math.round(n * 100)}%`
function timeText(g: LifeGoal, t0: string) {
  if (g.status !== 'active') return GOAL_STATUS[g.status]
  if (t0 < g.start_date) return `Mulai ${fullDate(g.start_date)}`
  const left = diffDays(t0, g.target_date)
  return left < 0 ? `Target ${shortDate(g.target_date)} sudah lewat` : left === 0 ? 'Target hari ini' : `${left} hari lagi`
}

export function Goals() {
  const d = useLiveQuery(load), nav = useNavigate(), t0 = today()
  const [seed, setSeed] = useState<Partial<LifeGoal> | null>(null)
  if (!d) return null
  const without = DOMAINS.filter((x) => !d.goals.some((g) => g.domain === x.id))
  const order = { active: 0, paused: 1, done: 2, dropped: 3 }
  return <>
    {d.goals.length > 0 ? <div className="mb-8"><Btn tone="line" onClick={() => setSeed({})}>Tambah tujuan</Btn></div>
      : <div className="mb-10"><Empty action={<Btn onClick={() => setSeed({})}>Buat tujuan pertama</Btn>}>Satu tujuan adalah satu gulungan kain, dari hari ini sampai tanggal target. Kain itu hanya tercelup oleh yang benar-benar kamu kerjakan.</Empty></div>}
    {DOMAINS.filter((x) => !without.includes(x)).map((x) => <Section key={x.id} title={x.label} aside={<Btn tone="text" className="-my-2 text-[14px]" aria-label={`Tambah tujuan ${x.label}`} onClick={() => setSeed({ domain: x.id })}>Tambah</Btn>}>
      <ul className="space-y-7">{d.goals.filter((g) => g.domain === x.id).sort((a, b) => order[a.status] - order[b.status] || a.target_date.localeCompare(b.target_date)).map((g) => {
        const ms = d.milestones.filter((m) => m.goal_id === g.id), p = goalProgress(g, ms, goalTasks(g.id, d.milestones, d.projects, d.tasks)), next = ms.find((m) => !m.done_at)
        return <li key={g.id}><Link to={`/rencana/tujuan/${g.id}`} className="block">
          <span className="flex items-baseline justify-between gap-4"><span className="text-[17px] font-bold leading-snug">{g.title}</span><span className="shrink-0 text-[14px] text-ink2">{timeText(g, t0)}</span></span>
          <GoalBolt goal={g} ratio={p?.ratio ?? null} milestones={ms} today={t0} />
          <span className="block text-[14px] text-ink2">{p ? `Tercelup ${pct(p.ratio)}, ${p.text}.` : 'Belum ada tonggak atau tugas.'}{next ? ` Berikutnya ${next.title}, ${shortDate(next.target_date)}.` : ''}</span>
        </Link></li>
      })}</ul></Section>)}
    {without.length > 0 && <Section title={d.goals.length ? 'Ranah yang belum punya tujuan' : 'Mulai dari ranah mana?'}><div className="grid grid-cols-3 gap-1.5 md:grid-cols-4">{without.map((x) => <button key={x.id} className="cl min-h-14 px-2 text-[15px] font-bold" data-domain={x.id} data-status="planned" aria-label={`Tambah tujuan ${x.label}`} onClick={() => setSeed({ domain: x.id })}>{x.label}</button>)}</div></Section>}
    {seed && <GoalSheet seed={seed} onClose={() => setSeed(null)} onSaved={(id) => nav(`/rencana/tujuan/${id}`)} />}
  </>
}

type Open = { kind: 'goal' } | { kind: 'back' } | { kind: 'milestone'; seed: Partial<Milestone> } | { kind: 'project'; seed: Partial<Project> } | { kind: 'task'; seed: Partial<Task> }
export function GoalDetail() {
  const { id } = useParams(), d = useLiveQuery(load), nav = useNavigate(), toast = useToast(), t0 = today()
  const [open, setOpen] = useState<Open | null>(null)
  if (!d) return null
  const g = d.goals.find((x) => x.id === id)
  if (!g) return <Empty action={<Link to="/rencana" className="font-bold underline underline-offset-4">Lihat semua tujuan</Link>}>Tujuan ini tidak ada, mungkin sudah dihapus.</Empty>
  const ms = d.milestones.filter((m) => m.goal_id === g.id), msIds = new Set(ms.map((m) => m.id))
  const projects = d.projects.filter((p) => p.goal_id === g.id || (p.milestone_id && msIds.has(p.milestone_id))), prIds = new Set(projects.map((p) => p.id))
  const tasks = goalTasks(g.id, d.milestones, d.projects, d.tasks).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || a.priority - b.priority)
  const p = goalProgress(g, ms, tasks), time = positionOf(t0, g.start_date, g.target_date)
  const close = () => setOpen(null), edit = (t: Task) => setOpen({ kind: 'task', seed: t })
  const newTask = (o: Partial<Task>) => setOpen({ kind: 'task', seed: { goal_id: g.id, domain: g.domain, ...o } })
  const list = (ts: Task[]) => ts.length > 0 && <ul>{ts.map((t) => <TaskRow key={t.id} t={t} onEdit={edit} />)}</ul>
  const small = 'text-[14px]'
  const project = (x: Project) => <div key={x.id} className="mt-3 border-l-4 border-line pl-4">
    <button className="flex min-h-11 w-full items-baseline justify-between gap-3 py-2 text-left" onClick={() => setOpen({ kind: 'project', seed: x })}><h3>{x.title}</h3><span className="shrink-0 text-[13px] text-ink2">{x.status === 'active' ? `sampai ${shortDate(x.target_date)}` : GOAL_STATUS[x.status]}</span></button>
    {list(tasks.filter((t) => t.project_id === x.id))}
    <Btn tone="text" className={small} onClick={() => newTask({ project_id: x.id })}>Tambah tugas</Btn>
  </div>
  const loose = { projects: projects.filter((x) => !x.milestone_id || !msIds.has(x.milestone_id)), tasks: tasks.filter((t) => !(t.project_id && prIds.has(t.project_id)) && !(t.milestone_id && msIds.has(t.milestone_id))) }
  const info = [['Kenapa ini penting', g.description], ['Dianggap berhasil kalau', g.success_criteria], ['Cara mengukurnya', g.measurement_method]].filter(([, v]) => v)
  const openMin = tasks.filter((t) => t.status === 'open').reduce((n, t) => n + t.duration_min, 0)
  return <>
    <div className="flex items-start justify-between gap-4"><h2 className="text-[1.5rem]">{g.title}</h2><Btn tone="text" className="-mt-1.5 shrink-0" onClick={() => setOpen({ kind: 'goal' })}>Ubah</Btn></div>
    <p className="mt-1 flex flex-wrap gap-x-4 text-ink2"><DomainTag d={g.domain} /><span>{timeText(g, t0)}</span></p>
    <GoalBolt goal={g} ratio={p?.ratio ?? null} milestones={ms} today={t0} numbered className="h-20" />
    <div className="flex justify-between text-[13px] text-ink2"><span>{fullDate(g.start_date)}</span><span>{fullDate(g.target_date)}</span></div>
    <p className="mt-3 mb-6">{p ? <>Tercelup {pct(p.ratio)}, {p.text}. </> : 'Belum ada yang bisa dihitung. Tambahkan tonggak atau tugas. '}{g.status === 'active' && t0 >= g.start_date && t0 <= g.target_date && <>Waktunya sudah jalan {pct(time)}.</>}</p>
    <div className="mb-10"><Btn onClick={() => setOpen({ kind: 'back' })}>Susun mundur dari target</Btn><p className="mt-2 text-[14px] text-ink2">{openMin ? `${dur(openMin)} pekerjaan dibagi ke hari-hari yang longgar di jadwal kerjamu.` : 'Setelah ada tugas, aku bagi ke hari yang longgar di jadwal kerjamu.'}</p></div>
    {info.length > 0 && <dl className="mb-10 space-y-3">{info.map(([k, v]) => <div key={k}><dt className="text-[14px] font-bold text-ink2">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}</dl>}

    <Section title="Tonggak" aside={<Btn tone="text" className="-my-2 text-[14px]" onClick={() => setOpen({ kind: 'milestone', seed: { goal_id: g.id, sort: ms.length, target_date: g.target_date } })}>Tambah tonggak</Btn>}>
      {!ms.length && <p className="text-ink2">Pecah jalannya jadi beberapa titik yang bisa dirayakan.</p>}
      <ol className="space-y-8">{ms.map((m, k) => <li key={m.id}>
        <div className="flex items-start gap-3">
          <label className="-ml-2 grid h-11 w-10 shrink-0 place-items-center"><input type="checkbox" className="h-6 w-6 accent-[var(--ai)]" aria-label={`Tonggak ${m.title} tercapai`} checked={!!m.done_at} onChange={async () => { await patch('milestones', m.id, { done_at: m.done_at ? null : new Date().toISOString() }); toast(m.done_at ? `${m.title} dibuka lagi` : `${m.title} tercapai`, () => void patch('milestones', m.id, { done_at: m.done_at })) }} /></label>
          <button className="min-w-0 flex-1 py-2 text-left" onClick={() => setOpen({ kind: 'milestone', seed: m })}><span className="block text-[17px] font-bold leading-snug">{k + 1}. {m.title}</span><span className="text-[14px] text-ink2">{m.done_at ? 'Tercapai' : m.target_date < t0 ? `Target ${shortDate(m.target_date)} sudah lewat` : fullDate(m.target_date)}</span></button>
        </div>
        <div className="ml-10">{projects.filter((x) => x.milestone_id === m.id).map(project)}{list(tasks.filter((t) => t.milestone_id === m.id && !(t.project_id && prIds.has(t.project_id))))}
          <div className="mt-1 flex gap-5"><Btn tone="text" className={small} onClick={() => newTask({ milestone_id: m.id })}>Tambah tugas</Btn><Btn tone="text" className={small} onClick={() => setOpen({ kind: 'project', seed: { goal_id: g.id, milestone_id: m.id, domain: g.domain, target_date: m.target_date } })}>Tambah proyek</Btn></div></div>
      </li>)}</ol>
    </Section>
    <Section title="Langsung di bawah tujuan">
      {list(loose.tasks)}{loose.projects.map(project)}
      <div className="mt-1 flex gap-5"><Btn tone="text" className={small} onClick={() => newTask({})}>Tambah tugas</Btn><Btn tone="text" className={small} onClick={() => setOpen({ kind: 'project', seed: { goal_id: g.id, domain: g.domain, target_date: g.target_date } })}>Tambah proyek</Btn></div>
    </Section>

    {open?.kind === 'goal' && <GoalSheet seed={g} onClose={close} onDeleted={() => nav('/rencana')} cascade={{ rows: [...ms.map((m) => ['milestones', m.id] as ['milestones', string]), ...projects.map((x) => ['projects', x.id] as ['projects', string]), ...tasks.map((t) => ['tasks', t.id] as ['tasks', string])], text: `Menghapus tujuan ikut menghapus ${ms.length} tonggak, ${projects.length} proyek, dan ${tasks.length} tugas. Bisa diurungkan.` }} />}
    {open?.kind === 'milestone' && <MilestoneSheet seed={open.seed} onClose={close} />}
    {open?.kind === 'project' && <ProjectSheet seed={open.seed} milestones={ms} onClose={close} />}
    {open?.kind === 'task' && <TaskSheet seed={open.seed} onClose={close} />}
    {open?.kind === 'back' && <Backward goal={g} milestones={ms} projects={projects} tasks={tasks} onClose={close} />}
  </>
}
