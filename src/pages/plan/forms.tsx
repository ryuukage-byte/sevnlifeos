import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { add, all, patch } from '@/lib/db'
import { addDays, today, WEEKDAYS } from '@/lib/dates'
import type { DomainId, GoalStatus, LifeGoal, Milestone, Project, Task } from '@/lib/types'
import { Area, Btn, DomainPicker, Field, Select, Sheet, useToast } from '@/ui'
import { ENERGY, GOAL_STATUS, PRIORITY, removeAll } from './data'

const num = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s))
/** Baris bawah formulir: simpan di kiri, hapus di kanan. */
export function FormEnd({ save, disabled, onDelete, note }: { save: string; disabled?: boolean; onDelete?: () => void; note?: string }) {
  return <><div className="mt-2 flex items-center justify-between gap-3"><Btn type="submit" disabled={disabled}>{save}</Btn>{onDelete && <Btn tone="text" className="text-hanko" onClick={onDelete}>Hapus</Btn>}</div>{onDelete && note && <p className="mt-3 text-[13px] text-ink2">{note}</p>}</>
}
export function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return <fieldset className="mb-4"><legend className="mb-2 text-[14px] font-bold text-ink2">Hari</legend><div className="grid grid-cols-7 gap-1">
    {[1, 2, 3, 4, 5, 6, 0].map((d) => { const on = value.includes(d); return <button type="button" key={d} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())} className={`min-h-11 text-[14px] ${on ? 'bg-ink font-bold text-ground' : 'bolt'}`}>{WEEKDAYS[d]}</button> })}
  </div><p className="mt-1 text-[13px] text-ink2">{value.length ? '' : 'Tidak dipilih berarti setiap hari.'}</p></fieldset>
}
export const daysText = (w: number[]) => (!w.length || w.length === 7 ? 'setiap hari' : [1, 2, 3, 4, 5, 6, 0].filter((d) => w.includes(d)).map((d) => WEEKDAYS[d]).join(', '))

type Seed<T> = Partial<T> & { id?: string }
interface FormProps<T> { seed: Seed<T>; onClose: () => void }

export function GoalSheet({ seed: g, onClose, onSaved, onDeleted, cascade }: FormProps<LifeGoal> & { onSaved?: (id: string) => void; onDeleted?: () => void; cascade?: { rows: Parameters<typeof removeAll>[0]; text: string } }) {
  const toast = useToast()
  const [f, set] = useState({ title: g.title ?? '', description: g.description ?? '', domain: g.domain ?? ('knowledge' as DomainId), start_date: g.start_date ?? today(), target_date: g.target_date ?? addDays(today(), 90), success_criteria: g.success_criteria ?? '', measurement_method: g.measurement_method ?? '', status: g.status ?? ('active' as GoalStatus), target: g.target_value?.toString() ?? '', current: g.current_value?.toString() ?? '', unit: g.unit ?? '' })
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value })
  const bad = f.target_date <= f.start_date
  const save = async () => {
    const { target, current, ...rest } = f, row = { ...rest, title: f.title.trim(), target_value: num(target), current_value: num(target) === null ? null : (num(current) ?? 0) }
    if (g.id) await patch('goals', g.id, row)
    const id = g.id ?? (await add('goals', row)).id
    toast(g.id ? 'Tujuan disimpan' : `${row.title} jadi tujuanmu`); onClose(); onSaved?.(id)
  }
  return <Sheet open onClose={onClose} title={g.id ? 'Ubah tujuan' : 'Tujuan baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Tujuan" required autoFocus={!g.id} value={f.title} onChange={up('title')} placeholder="Misalnya: lulus JLPT N2" />
    <DomainPicker value={f.domain} onChange={(domain) => set({ ...f, domain })} />
    <Area label="Kenapa ini penting" value={f.description} onChange={up('description')} />
    <div className="grid grid-cols-2 gap-4"><Field label="Mulai" type="date" required value={f.start_date} onChange={up('start_date')} /><Field label="Target" type="date" required value={f.target_date} onChange={up('target_date')} hint={bad ? 'Harus setelah tanggal mulai.' : undefined} /></div>
    <Area label="Dianggap berhasil kalau" rows={2} value={f.success_criteria} onChange={up('success_criteria')} placeholder="Misalnya: sertifikat N2 di tangan" />
    <Field label="Cara mengukurnya" value={f.measurement_method} onChange={up('measurement_method')} placeholder="Misalnya: skor try out bulanan" />
    <div className="grid grid-cols-3 gap-4"><Field label="Angka kini" type="number" step="any" inputMode="decimal" value={f.current} onChange={up('current')} /><Field label="Angka target" type="number" step="any" inputMode="decimal" value={f.target} onChange={up('target')} /><Field label="Satuan" value={f.unit} onChange={up('unit')} placeholder="poin" /></div>
    <p className="-mt-2 mb-4 text-[13px] text-ink2">Angka boleh kosong. Kalau kosong, kemajuan dihitung dari tonggak dan tugas yang selesai.</p>
    {g.id && <Select label="Status" value={f.status} onChange={up('status')}>{Object.entries(GOAL_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}
    <FormEnd save={g.id ? 'Simpan tujuan' : 'Buat tujuan'} disabled={!f.title.trim() || bad} note={cascade?.text} onDelete={g.id ? async () => { const undo = await removeAll([['goals', g.id!], ...(cascade?.rows ?? [])]); toast(`${g.title} dihapus`, undo); onClose(); onDeleted?.() } : undefined} />
  </form></Sheet>
}

export function MilestoneSheet({ seed: m, onClose }: FormProps<Milestone>) {
  const toast = useToast()
  const [title, setTitle] = useState(m.title ?? ''), [d, setD] = useState(m.target_date ?? addDays(today(), 30))
  const save = async () => {
    if (m.id) await patch('milestones', m.id, { title: title.trim(), target_date: d })
    else await add('milestones', { goal_id: m.goal_id!, title: title.trim(), target_date: d, done_at: null, sort: m.sort ?? 0 })
    toast('Tonggak disimpan'); onClose()
  }
  return <Sheet open onClose={onClose} title={m.id ? 'Ubah tonggak' : 'Tonggak baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Apa yang sudah tercapai di titik ini" required autoFocus={!m.id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Misalnya: selesai 1.000 kotoba" />
    <Field label="Tanggal" type="date" required value={d} onChange={(e) => setD(e.target.value)} />
    <FormEnd save="Simpan tonggak" disabled={!title.trim()} note="Proyek dan tugas di bawahnya tetap ada, langsung di bawah tujuan." onDelete={m.id ? async () => { toast(`${m.title} dihapus`, await removeAll([['milestones', m.id!]])); onClose() } : undefined} />
  </form></Sheet>
}

export function ProjectSheet({ seed: p, onClose, milestones }: FormProps<Project> & { milestones: Milestone[] }) {
  const toast = useToast()
  const [f, set] = useState({ title: p.title ?? '', start_date: p.start_date ?? today(), target_date: p.target_date ?? addDays(today(), 30), milestone_id: p.milestone_id ?? '', status: p.status ?? ('active' as GoalStatus) })
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value })
  const save = async () => {
    const row = { ...f, title: f.title.trim(), milestone_id: f.milestone_id || null }
    if (p.id) await patch('projects', p.id, row); else await add('projects', { ...row, goal_id: p.goal_id ?? null, domain: p.domain ?? 'knowledge' })
    toast('Proyek disimpan'); onClose()
  }
  return <Sheet open onClose={onClose} title={p.id ? 'Ubah proyek' : 'Proyek baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Nama proyek" required autoFocus={!p.id} value={f.title} onChange={up('title')} />
    <Select label="Untuk tonggak" value={f.milestone_id} onChange={up('milestone_id')}><option value="">Langsung ke tujuan</option>{milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</Select>
    <div className="grid grid-cols-2 gap-4"><Field label="Mulai" type="date" required value={f.start_date} onChange={up('start_date')} /><Field label="Selesai" type="date" required value={f.target_date} onChange={up('target_date')} /></div>
    {p.id && <Select label="Status" value={f.status} onChange={up('status')}>{Object.entries(GOAL_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}
    <FormEnd save="Simpan proyek" disabled={!f.title.trim()} note="Tugas di dalamnya tetap ada." onDelete={p.id ? async () => { toast(`${p.title} dihapus`, await removeAll([['projects', p.id!]])); onClose() } : undefined} />
  </form></Sheet>
}

export function TaskSheet({ seed: t, onClose }: FormProps<Task>) {
  const toast = useToast()
  const lists = useLiveQuery(async () => ({ goals: await all('goals'), milestones: await all('milestones'), projects: await all('projects') }))
  const [f, set] = useState({ title: t.title ?? '', domain: t.domain ?? ('knowledge' as DomainId), duration: String(t.duration_min ?? 45), priority: String(t.priority ?? 2), energy: t.energy ?? 'medium', earliest: t.earliest_date ?? '', due: t.due_date ?? '', parent: t.project_id ? `project:${t.project_id}` : t.milestone_id ? `milestone:${t.milestone_id}` : t.goal_id ? `goal:${t.goal_id}` : '' })
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value })
  const mins = Number(f.duration), bad = !!f.earliest && !!f.due && f.earliest > f.due
  const save = async () => {
    const [kind, id] = f.parent.split(':'), project = lists?.projects.find((p) => p.id === id), ms = lists?.milestones.find((m) => m.id === id)
    const row = { title: f.title.trim(), domain: f.domain, duration_min: mins, priority: Number(f.priority) as Task['priority'], energy: f.energy as Task['energy'], earliest_date: f.earliest || null, due_date: f.due || null,
      project_id: kind === 'project' ? id : null, milestone_id: kind === 'milestone' ? id : null, goal_id: kind === 'goal' ? id : project || ms ? (project?.goal_id ?? ms?.goal_id ?? null) : kind ? (t.goal_id ?? null) : null }
    if (t.id) await patch('tasks', t.id, row); else await add('tasks', { ...row, status: 'open', done_at: null })
    toast(t.id ? 'Tugas disimpan' : `${row.title} masuk daftar tugas`); onClose()
  }
  const drop = async () => { await patch('tasks', t.id!, { status: t.status === 'dropped' ? 'open' : 'dropped' }); toast(t.status === 'dropped' ? `${t.title} dibuka lagi` : `${t.title} dilepas`, () => void patch('tasks', t.id!, { status: t.status })); onClose() }
  return <Sheet open onClose={onClose} title={t.id ? 'Ubah tugas' : 'Tugas baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Tugas" required autoFocus={!t.id} value={f.title} onChange={up('title')} placeholder="Misalnya: ulangi kotoba bab 14" />
    <div className="grid grid-cols-3 gap-4"><Field label="Lama (menit)" type="number" min={5} max={6000} step={5} inputMode="numeric" required value={f.duration} onChange={up('duration')} />
      <Select label="Prioritas" value={f.priority} onChange={up('priority')}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      <Select label="Tenaga" value={f.energy} onChange={up('energy')}>{Object.entries(ENERGY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
    <div className="grid grid-cols-2 gap-4"><Field label="Paling cepat" type="date" value={f.earliest} onChange={up('earliest')} /><Field label="Batas" type="date" value={f.due} onChange={up('due')} hint={bad ? 'Batas mendahului tanggal mulai.' : undefined} /></div>
    <DomainPicker value={f.domain} onChange={(domain) => set({ ...f, domain })} />
    {lists && <Select label="Bagian dari" value={f.parent} onChange={up('parent')}><option value="">Berdiri sendiri</option>
      {lists.goals.map((g) => <optgroup key={g.id} label={g.title}><option value={`goal:${g.id}`}>{g.title}</option>
        {lists.milestones.filter((m) => m.goal_id === g.id).map((m) => <option key={m.id} value={`milestone:${m.id}`}>Tonggak: {m.title}</option>)}
        {lists.projects.filter((p) => p.goal_id === g.id).map((p) => <option key={p.id} value={`project:${p.id}`}>Proyek: {p.title}</option>)}</optgroup>)}
    </Select>}
    <FormEnd save="Simpan tugas" disabled={!f.title.trim() || !(mins >= 5) || bad} onDelete={t.id ? async () => { toast(`${t.title} dihapus`, await removeAll([['tasks', t.id!]])); onClose() } : undefined} />
    {t.id && t.status !== 'done' && <Btn tone="text" className="mt-3" onClick={drop}>{t.status === 'dropped' ? 'Buka lagi' : 'Lepas tugas ini'}</Btn>}
  </form></Sheet>
}
