import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { add, all, patch } from '@/lib/db'
import { DOMAINS } from '@/lib/domains'
import { addDays, dur, hm, longDate, today } from '@/lib/dates'
import { acceptProposal, proposeReschedule } from '@/lib/scheduler'
import type { DomainId, Task } from '@/lib/types'
import { Btn, Empty, Field, Scrap, Section, Select, useToast } from '@/ui'
import { TaskSheet } from './forms'
import { TaskRow } from './TaskRow'
import { relDay } from './data'

const VIEWS = [['open', 'Terbuka'], ['week', 'Minggu ini'], ['done', 'Selesai'], ['dropped', 'Dilepas']] as const
export default function Tasks() {
  const toast = useToast(), t0 = today()
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('open'), [dm, setDm] = useState<DomainId | ''>(''), [quick, setQuick] = useState(''), [seed, setSeed] = useState<Partial<Task> | null>(null)
  const d = useLiveQuery(async () => ({ tasks: await all('tasks'), goals: await all('goals'), projects: await all('projects') }))
  const late = useLiveQuery(() => proposeReschedule())
  if (!d) return null
  const parent = (t: Task) => d.projects.find((p) => p.id === t.project_id)?.title ?? d.goals.find((g) => g.id === t.goal_id)?.title
  const list = d.tasks.filter((t) => (!dm || t.domain === dm) && (view === 'week' ? t.status === 'open' && !!t.due_date && t.due_date <= addDays(t0, 7) : t.status === view))
    .sort((a, b) => (view === 'done' ? (b.done_at ?? '').localeCompare(a.done_at ?? '') : (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || a.priority - b.priority))
  const total = list.filter((t) => t.status === 'open').reduce((n, t) => n + t.duration_min, 0)
  return <>
    <form className="mb-8 flex items-end gap-4 [&>div:first-child]:mb-0 [&>div:first-child]:flex-1" onSubmit={async (e) => {
      e.preventDefault(); if (!quick.trim()) return
      const row = await add('tasks', { title: quick.trim(), domain: dm || 'knowledge', duration_min: 45, priority: 2, energy: 'medium', earliest_date: null, due_date: null, status: 'open', done_at: null, project_id: null, milestone_id: null, goal_id: null })
      setQuick(''); setView('open'); setSeed(row)
    }}><Field label="Tugas baru" value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Apa yang perlu dikerjakan?" /><Btn type="submit" disabled={!quick.trim()}>Tambah</Btn></form>

    {!!late?.length && <Section title="Belum kesampaian">
      <ul>{late.map((p) => <li key={p.task.id} className="border-b border-line py-3 last:border-0">
        <div className="flex items-baseline gap-3"><Scrap d={p.task.domain} /><span className="min-w-0 flex-1 font-bold leading-snug">{p.task.title}</span></div>
        <p className="mt-1 text-[14px] text-ink2">{p.why}.</p>
        <p>{p.date ? `Ada celah ${relDay(p.date, t0, longDate)}, ${hm(p.start_min)} sampai ${hm(p.end_min)}.` : 'Tujuh hari ke depan tidak ada celah yang cukup. Coba pendekkan lamanya, atau lepaskan.'}</p>
        <div className="flex flex-wrap gap-x-5">{p.date && <Btn tone="text" onClick={async () => { const undo = await acceptProposal(p); toast(`${p.task.title} dijahit ${relDay(p.date!, t0, longDate)}`, () => void undo()) }}>Pakai waktu ini</Btn>}<Btn tone="text" onClick={() => setSeed(p.task)}>Ubah</Btn><Btn tone="text" onClick={async () => { await patch('tasks', p.task.id, { status: 'dropped' }); toast(`${p.task.title} dilepas`, () => void patch('tasks', p.task.id, { status: 'open' })) }}>Lepaskan</Btn></div>
      </li>)}</ul></Section>}

    <Section title="Daftar tugas" aside={total > 0 && <span className="text-[14px] text-ink2">{list.length} tugas, {dur(total)}</span>}>
      <div role="group" aria-label="Tampilkan" className="flex flex-wrap gap-x-6">{VIEWS.map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)} className={`min-h-11 text-[15px] ${view === k ? 'font-bold underline decoration-2 underline-offset-8' : 'text-ink2'}`}>{l}</button>)}</div>
      <Select label="Ranah" value={dm} onChange={(e) => setDm(e.target.value as DomainId | '')}><option value="">Semua ranah</option>{DOMAINS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select>
      {list.length ? <ul>{list.map((t) => <TaskRow key={t.id} t={t} onEdit={setSeed} context={parent(t)} />)}</ul>
        : d.tasks.length ? <p className="py-3 text-ink2">{view === 'done' ? 'Belum ada yang selesai di sini.' : 'Tidak ada tugas di sini.'}</p>
        : <Empty>Tulis satu hal yang perlu dikerjakan di atas. Kasih perkiraan lamanya, nanti dijahit ke hari yang longgar.</Empty>}
    </Section>
    {seed && <TaskSheet key={seed.id} seed={seed} onClose={() => setSeed(null)} />}
  </>
}
