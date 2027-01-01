import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { all, getSettings, patch, table } from '@/lib/db'
import { addDays, dur, fullDate, shortDate, today } from '@/lib/dates'
import { backwardPlan, dayCapacity, positionOf } from '@/lib/planning'
import { stitchWeek } from '@/lib/scheduler'
import type { LifeGoal, Milestone, Project, Task } from '@/lib/types'
import { Btn, Sheet, useToast } from '@/ui'

/** Pratinjau rencana mundur. Tidak ada yang tersimpan sebelum tombolnya ditekan. */
export default function Backward({ goal: g, milestones, projects, tasks, onClose }: { goal: LifeGoal; milestones: Milestone[]; projects: Project[]; tasks: Task[]; onClose: () => void }) {
  const toast = useToast(), [busy, setBusy] = useState(false)
  const r = useLiveQuery(async () => {
    const from = today() > g.start_date ? today() : g.start_date, ids = new Set(tasks.map((t) => t.id))
    const [settings, roster, shiftTypes, routines, events, allTasks, blocks] = await Promise.all([getSettings(), all('work_shifts'), all('shift_types'), all('routines'), all('events'), all('tasks'), table('blocks').where('source_id').anyOf([...ids]).filter((b) => !b.deleted_at && b.status === 'done').toArray()])
    const done: Record<string, number> = {}; for (const b of blocks) done[b.source_id!] = (done[b.source_id!] ?? 0) + b.end_min - b.start_min
    const cap = dayCapacity({ from, to: g.target_date, roster, shiftTypes, routines, events, settings, otherTasks: allTasks.filter((t) => !ids.has(t.id)) })
    return { from, unknown: cap.unknown, plan: backwardPlan({ from, target_date: g.target_date, milestones, projects, tasks, done, capacity: cap.minutes }) }
  }, [g, milestones, projects, tasks])
  if (!r) return null
  const { plan, from, unknown } = r, can = plan.ranges.length > 0
  const save = async (stitch: boolean) => {
    setBusy(true)
    try {
      const old = plan.ranges.map((x) => x.task)
      for (const x of plan.ranges) await patch('tasks', x.task.id, { earliest_date: x.earliest_date, due_date: x.due_date })
      const undo = () => void (async () => { for (const t of old) await patch('tasks', t.id, { earliest_date: t.earliest_date, due_date: t.due_date }) })()
      if (stitch) { const s = await stitchWeek(today()); toast(`Rentang disimpan, ${s.added} kegiatan dijahit ke tujuh hari ke depan`) }
      else toast(`Rentang ${plan.ranges.length} tugas disimpan`, undo)
      onClose()
    } finally { setBusy(false) }
  }
  const most = Math.max(plan.needed, plan.available, 1)
  const say = {
    empty: 'Belum ada tugas terbuka di tujuan ini. Tambahkan dulu beserta perkiraan lamanya, lalu susun lagi.',
    past: `Tanggal target ${fullDate(g.target_date)} sudah lewat. Ubah targetnya dulu.`,
    fits: `Muat. Tugas-tugas ini memakai sekitar ${Math.round(plan.load * 100)}% waktu longgarmu sampai target.`,
    tight: `Muat, tapi pas-pasan: ${Math.round(plan.load * 100)}% waktu longgarmu terpakai. Satu hari sakit saja bisa menggeser semuanya.`,
    over: `Tidak muat. Kurang ${dur(plan.shortfall)}.${plan.suggested_target ? ` Kalau isinya tetap, target yang lebih masuk akal sekitar ${fullDate(plan.suggested_target)}.` : ''}`,
  }[plan.verdict]
  return (
    <Sheet open onClose={onClose} title="Susun mundur dari target">
      <p className="mb-5 text-[17px] font-bold leading-snug">{say}</p>
      {can && <>
        <dl className="mb-4 space-y-3 text-[14px]">{([['Dibutuhkan', plan.needed, 'done'], ['Waktu longgar', plan.available, 'planned']] as const).map(([k, v, s]) => <div key={k}><div className="flex justify-between"><dt>{k}</dt><dd className="font-bold">{dur(v)}</dd></div><i className="cl mt-1 block h-6 min-w-1.5" data-domain={g.domain} data-status={s} style={{ width: `${(v / most) * 100}%` }} /></div>)}</dl>
        {plan.verdict === 'over' && <p className="mb-4">Pilihannya: mundurkan tanggal, kurangi tugas, atau pendekkan perkiraan lamanya. {plan.available > plan.needed ? 'Total waktunya sebenarnya cukup, tapi ada tonggak yang terlalu dekat.' : ''}</p>}
        {unknown.length > 0 && <p className="mb-4 text-[14px] text-ink2">{unknown.length} hari sampai target belum punya jadwal kerja, jadi dihitung seperti hari kerja biasa. <Link to="/rencana/kerja" className="font-bold underline underline-offset-4">Isi jadwal kerja</Link></p>}
        <ul className="mb-6 border-t-2 border-ink">{plan.ranges.map((x) => {
          const a = positionOf(x.earliest_date, from, g.target_date), z = positionOf(addDays(x.due_date, 1), from, g.target_date)
          return <li key={x.task.id} className="border-b border-line py-3">
            <div className="flex items-baseline justify-between gap-3"><span className="font-bold leading-snug">{x.task.title}</span><span className="shrink-0 text-[14px] text-ink2">{dur(x.minutes)}</span></div>
            <div className="bolt relative my-2 h-5 overflow-hidden" aria-hidden><i className="cl cl-sm absolute inset-y-0 block min-w-1.5" data-domain={x.task.domain} data-status={x.lacking ? 'missed' : 'planned'} style={{ left: `min(calc(100% - 6px), ${a * 100}%)`, width: `${Math.max(0, z - a) * 100}%` }} /></div>
            <p className="text-[14px]">{x.earliest_date === x.due_date ? shortDate(x.due_date) : `${shortDate(x.earliest_date)} sampai ${shortDate(x.due_date)}`}{x.lacking ? <b>, kurang {dur(x.lacking)}</b> : ''}</p>
            <p className="text-[13px] text-ink2">{x.task.due_date && x.task.due_date !== x.due_date ? `Batas sekarang ${shortDate(x.task.due_date)}. ` : ''}{x.deadline_from !== 'tujuan' ? `Mengejar ${x.deadline_from}.` : ''}</p>
          </li>
        })}</ul>
        <div className="flex flex-wrap gap-3"><Btn disabled={busy} onClick={() => void save(false)}>{plan.verdict === 'over' ? 'Simpan walau kurang' : 'Simpan rentang'}</Btn><Btn tone="line" disabled={busy} onClick={() => void save(true)}>Simpan dan susun 7 hari</Btn></div>
      </>}
      {!can && <Btn tone="line" onClick={onClose}>Kembali ke tujuan</Btn>}
    </Sheet>
  )
}
