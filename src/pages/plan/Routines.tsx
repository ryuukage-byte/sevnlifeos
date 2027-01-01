import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { add, all, between, patch, remove, restore } from '@/lib/db'
import { addDays, dur, fromTimeInput, hm, range, toTimeInput, today, weekday } from '@/lib/dates'
import type { DomainId, Habit, Routine } from '@/lib/types'
import { Btn, DomainPicker, Empty, Field, Scrap, Section, Select, Sheet, Toggle, useToast } from '@/ui'
import { daysText, FormEnd, WeekdayPicker } from './forms'
import { ENERGY, removeAll } from './data'

export default function Routines() {
  const toast = useToast(), t0 = today(), from = addDays(t0, -13)
  const [habit, setHabit] = useState<Partial<Habit> | null>(null), [routine, setRoutine] = useState<Partial<Routine> | null>(null)
  const d = useLiveQuery(async () => ({ habits: await all('habits'), logs: await between('habit_logs', from, t0), routines: await all('routines') }), [from, t0])
  if (!d) return null
  const due = (h: Habit, x: string) => !h.weekdays.length || h.weekdays.includes(weekday(x))
  const check = async (h: Habit) => {
    const mine = d.logs.filter((l) => l.habit_id === h.id && l.date === t0)
    if (mine.length) { for (const l of mine) await remove('habit_logs', l.id); toast(`${h.title} dibuka lagi`, () => void restore('habit_logs', mine[0].id)) }
    else { const l = await add('habit_logs', { habit_id: h.id, date: t0, is_demo: h.is_demo }); toast(`${h.title} dijalani hari ini`, () => void remove('habit_logs', l.id)) }
  }
  const rank = (h: Habit) => (h.active ? (due(h, t0) ? 0 : 1) : 2)
  return <>
    <Section title="Kebiasaan" aside={<Btn tone="text" className="-my-2 text-[14px]" onClick={() => setHabit({})}>Tambah kebiasaan</Btn>}>
      {d.habits.length ? <ul>{[...d.habits].sort((a, b) => rank(a) - rank(b)).map((h) => {
        const on = (x: string) => d.logs.some((l) => l.habit_id === h.id && l.date === x), days = range(from, t0), hits = days.filter(on).length
        return <li key={h.id} className="flex items-start gap-3 border-b border-line py-2 last:border-0">
          <label className="-ml-2 grid h-11 w-10 shrink-0 place-items-center"><input type="checkbox" className="h-6 w-6 accent-[var(--ai)]" aria-label={`${h.title} hari ini`} disabled={!h.active} checked={on(t0)} onChange={() => void check(h)} /></label>
          <button className="min-w-0 flex-1 py-2 text-left" onClick={() => setHabit(h)}>
            <span className="block leading-snug">{h.title}</span>
            <span className="mt-2 flex gap-0.5" aria-hidden>{days.map((x) => <i key={x} className={`block h-6 flex-1 ${on(x) ? 'cl cl-sm' : due(h, x) ? 'bolt' : ''}`} data-domain={h.domain} data-status={on(x) ? 'done' : undefined} />)}</span>
            <span className="mt-1 block text-[13px] text-ink2">{h.active ? `${hits} dari ${days.filter((x) => due(h, x)).length} hari dalam dua minggu, ${daysText(h.weekdays)}` : 'Sedang jeda'}</span>
          </button></li>
      })}</ul> : <Empty action={<Btn onClick={() => setHabit({})}>Tambah kebiasaan</Btn>}>Kebiasaan itu hal kecil yang cukup dicentang, tanpa jam. Misalnya baca satu halaman, atau minum air dua liter.</Empty>}
    </Section>
    <Section title="Rutinitas" aside={<Btn tone="text" className="-my-2 text-[14px]" onClick={() => setRoutine({})}>Tambah rutinitas</Btn>}>
      <p className="mb-2 text-[14px] text-ink2">Rutinitas butuh waktu, jadi ikut dijahit saat kamu menyusun hari.</p>
      {d.routines.length ? <ul>{[...d.routines].sort((a, b) => Number(b.active) - Number(a.active) || (a.preferred_start_min ?? 9999) - (b.preferred_start_min ?? 9999)).map((r) => <li key={r.id} className="border-b border-line last:border-0"><button className="flex w-full items-center gap-3 py-3 text-left" onClick={() => setRoutine(r)}>
        <span className="min-w-0 flex-1"><span className={`block leading-snug ${r.active ? '' : 'text-ink2'}`}>{r.title}</span><span className="block text-[13px] text-ink2">{r.active ? `${dur(r.duration_min)}, ${daysText(r.weekdays)}${r.only_days_off ? ', hanya hari libur' : ''}${r.preferred_start_min !== null ? `, sekitar ${hm(r.preferred_start_min)}` : ', jam dicarikan'}` : 'Sedang jeda'}</span></span><Scrap d={r.domain} className="h-6 w-8" /></button></li>)}</ul>
        : <Empty action={<Btn onClick={() => setRoutine({})}>Tambah rutinitas</Btn>}>Apa yang ingin kamu lakukan berulang? Belajar 40 menit tiap hari, atau latihan badan di hari libur.</Empty>}
    </Section>
    {habit && <HabitSheet key={habit.id} seed={habit} onClose={() => setHabit(null)} />}
    {routine && <RoutineSheet key={routine.id} seed={routine} onClose={() => setRoutine(null)} />}
  </>
}

function HabitSheet({ seed: h, onClose }: { seed: Partial<Habit>; onClose: () => void }) {
  const toast = useToast()
  const [f, set] = useState({ title: h.title ?? '', domain: h.domain ?? ('deen' as DomainId), weekdays: h.weekdays ?? [], active: h.active ?? true })
  const save = async () => { const row = { ...f, title: f.title.trim() }; if (h.id) await patch('habits', h.id, row); else await add('habits', row); toast('Kebiasaan disimpan'); onClose() }
  return <Sheet open onClose={onClose} title={h.id ? 'Ubah kebiasaan' : 'Kebiasaan baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Kebiasaan" required autoFocus={!h.id} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} placeholder="Misalnya: baca satu halaman" />
    <DomainPicker value={f.domain} onChange={(domain) => set({ ...f, domain })} /><WeekdayPicker value={f.weekdays} onChange={(weekdays) => set({ ...f, weekdays })} />
    {h.id && <Toggle label="Aktif" checked={f.active} onChange={(active) => set({ ...f, active })} />}
    <FormEnd save="Simpan kebiasaan" disabled={!f.title.trim()} onDelete={h.id ? async () => { toast(`${h.title} dihapus`, await removeAll([['habits', h.id!]])); onClose() } : undefined} />
  </form></Sheet>
}
function RoutineSheet({ seed: r, onClose }: { seed: Partial<Routine>; onClose: () => void }) {
  const toast = useToast()
  const [f, set] = useState({ title: r.title ?? '', domain: r.domain ?? ('health' as DomainId), duration: String(r.duration_min ?? 30), weekdays: r.weekdays ?? [], at: r.preferred_start_min == null ? '' : toTimeInput(r.preferred_start_min), energy: r.energy ?? 'medium', only_days_off: r.only_days_off ?? false, active: r.active ?? true })
  const mins = Number(f.duration)
  const save = async () => {
    const row = { title: f.title.trim(), domain: f.domain, duration_min: mins, weekdays: f.weekdays, preferred_start_min: f.at ? fromTimeInput(f.at) : null, energy: f.energy as Routine['energy'], only_days_off: f.only_days_off, active: f.active }
    if (r.id) await patch('routines', r.id, row); else await add('routines', row)
    toast('Rutinitas disimpan'); onClose()
  }
  return <Sheet open onClose={onClose} title={r.id ? 'Ubah rutinitas' : 'Rutinitas baru'}><form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <Field label="Rutinitas" required autoFocus={!r.id} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} placeholder="Misalnya: latihan badan" />
    <div className="grid grid-cols-3 gap-4"><Field label="Lama (menit)" type="number" min={5} max={600} step={5} inputMode="numeric" required value={f.duration} onChange={(e) => set({ ...f, duration: e.target.value })} /><Field label="Sekitar jam" type="time" value={f.at} onChange={(e) => set({ ...f, at: e.target.value })} /><Select label="Tenaga" value={f.energy} onChange={(e) => set({ ...f, energy: e.target.value as Routine['energy'] })}>{Object.entries(ENERGY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
    <p className="-mt-2 mb-4 text-[13px] text-ink2">Kosongkan jamnya kalau mau dicarikan celah.</p>
    <WeekdayPicker value={f.weekdays} onChange={(weekdays) => set({ ...f, weekdays })} />
    <Toggle label="Hanya di hari libur" hint="Hari pulang dari shift malam tidak dihitung libur." checked={f.only_days_off} onChange={(only_days_off) => set({ ...f, only_days_off })} />
    <DomainPicker value={f.domain} onChange={(domain) => set({ ...f, domain })} />
    {r.id && <Toggle label="Aktif" checked={f.active} onChange={(active) => set({ ...f, active })} />}
    <FormEnd save="Simpan rutinitas" disabled={!f.title.trim() || !(mins >= 5)} onDelete={r.id ? async () => { toast(`${r.title} dihapus`, await removeAll([['routines', r.id!]])); onClose() } : undefined} />
  </form></Sheet>
}
