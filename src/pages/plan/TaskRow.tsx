import type { Task } from '@/lib/types'
import { dur, shortDate, today } from '@/lib/dates'
import { Scrap, useToast } from '@/ui'
import { ENERGY, finishTask } from './data'

/** Satu tugas: centang untuk selesai, ketuk judulnya untuk mengubah. */
export function TaskRow({ t, onEdit, context }: { t: Task; onEdit: (t: Task) => void; context?: string }) {
  const toast = useToast(), late = t.status === 'open' && !!t.due_date && t.due_date < today()
  const when = !t.due_date ? '' : late ? `, lewat batas ${shortDate(t.due_date)}` : t.earliest_date && t.earliest_date !== t.due_date ? `, ${shortDate(t.earliest_date)} sampai ${shortDate(t.due_date)}` : `, batas ${shortDate(t.due_date)}`
  return <li className="flex items-center gap-3 border-b border-line last:border-0">
    <label className="-ml-2 grid h-11 w-10 shrink-0 place-items-center"><input type="checkbox" className="h-6 w-6 accent-[var(--ai)]" aria-label={`Selesaikan ${t.title}`} checked={t.status === 'done'} onChange={async () => toast(t.status === 'open' ? `${t.title} selesai` : `${t.title} dibuka lagi`, await finishTask(t))} /></label>
    <button className="min-w-0 flex-1 py-2.5 text-left" onClick={() => onEdit(t)}>
      <span className={`block leading-snug ${t.priority === 1 && t.status === 'open' ? 'font-bold' : ''} ${t.status !== 'open' ? 'text-ink2 line-through' : ''}`}>{t.title}</span>
      <span className="block text-[13px] text-ink2">{dur(t.duration_min)}, {ENERGY[t.energy].toLowerCase()}<span className={late ? 'font-bold text-ink' : ''}>{when}</span>{context ? `. ${context}` : ''}</span>
    </button>
    <Scrap d={t.domain} className="h-6 w-8" />
  </li>
}
